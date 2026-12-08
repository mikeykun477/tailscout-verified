/**
 * TailScout Verified — x402 seller + self-hosted facilitator (Concordium testnet).
 *
 * Sells one premium TailScout research brief for 1 CCD via the x402
 * `exact` scheme on Concordium. Concordium has no public facilitator,
 * so this process runs its own: the facilitator verifies the buyer's
 * partially-signed V1 sponsored transaction (9 rules), adds the sponsor
 * signature, submits it, and waits for finalization. The buyer never
 * pays gas; the sponsor account does.
 *
 * Verified agent commerce: before serving (and before settling), the
 * seller checks the buyer's Agent Registry badge via the official
 * REST endpoint. Unregistered/inactive buyers get HTTP 403 and are
 * never charged. Set REQUIRE_BADGE=0 to demo without badges.
 *
 * Endpoints:
 *   GET  /healthz               service + facilitator status
 *   GET  /brief/free            free summary (teaser)
 *   GET  /brief/premium         paid brief (x402, 1 CCD) + badge gate
 *   GET  /facilitator/supported self-hosted facilitator: supported kinds
 *   POST /facilitator/verify    self-hosted facilitator: verify payment
 *   POST /facilitator/settle    self-hosted facilitator: settle payment
 *
 * Accounts are read from ../.secrets/accounts.json (see accounts.ts).
 * Without a sponsor key the server still starts and issues valid 402
 * payment requirements, but settlement is unavailable
 * (`facilitator_not_configured`) — placeholder addresses are used for
 * payTo/feePayer until real accounts exist.
 */

import express, { type NextFunction, type Request, type Response } from "express";
import { readFileSync } from "node:fs";
import {
  CONCORDIUM_TESTNET_CAIP2,
  getConcordiumGrpcUrl,
  parseGrpcUrl,
  toConcordiumFacilitatorSigner,
} from "@x402/concordium";
import { ExactConcordiumScheme as ServerScheme } from "@x402/concordium/exact/server";
import { ExactConcordiumScheme as FacilitatorScheme } from "@x402/concordium/exact/facilitator";
import {
  x402ResourceServer,
  type FacilitatorClient,
  type RoutesConfig,
} from "@x402/core/server";
import { x402Facilitator } from "@x402/core/facilitator";
import type {
  Network,
  PaymentPayload,
  PaymentRequirements,
  SettleResponse,
  SupportedResponse,
  VerifyResponse,
} from "@x402/core/types";
import { paymentMiddleware } from "@x402/express";
import { loadAccounts } from "./accounts.js";
import { checkBadge } from "./badge.js";
import { briefContentHash } from "./canonical.js";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const NETWORK: Network = CONCORDIUM_TESTNET_CAIP2; // ccd:4221332d34e1694168c2a0c0b3fd0f27
const PRICE = { amount: "1000000", asset: "CCD" } as const; // 1 CCD (6 decimals)
const PRICE_DISPLAY = "1 CCD";
const PORT = Number(process.env.PORT ?? 4021);
const REQUIRE_BADGE = (process.env.REQUIRE_BADGE ?? "1") !== "0";

// Syntactically valid Concordium addresses used ONLY until real testnet
// accounts exist in .secrets/accounts.json, so that 402 payment
// requirements are well-formed in unconfigured mode. Nobody holds
// keys for these; settlement stays disabled in that mode.
const PLACEHOLDER_PAYTO = "2wkH4kHMn2WPndf8CxmsoFkX93ouZMJUwTBFSZpDCeNeGWa7dj";
const PLACEHOLDER_SPONSOR = "3Btt1f8imFr1ZxDZ12qWY5L8h3HejFcECLeBz8oEJ6aZe8XHxs";

// ---------------------------------------------------------------------------
// Brief
// ---------------------------------------------------------------------------

const brief = JSON.parse(
  readFileSync(new URL("./sample-brief.json", import.meta.url), "utf8"),
) as Record<string, unknown> & {
  briefId: string;
  title: string;
  summary: string;
  sha256: string;
  token: { symbol: string; pair: string };
  score: { total: number; flags: string[] };
  decision: { action: string };
  premiumIncludes: string[];
};
const computedHash = briefContentHash(brief);
const hashValid = computedHash === brief.sha256;
if (!hashValid) {
  console.warn(
    `[x402] WARNING: sample-brief.json sha256 mismatch (file=${brief.sha256} computed=${computedHash})`,
  );
}

// ---------------------------------------------------------------------------
// Accounts + facilitator
// ---------------------------------------------------------------------------

const accounts = loadAccounts();
const payTo = accounts.merchant?.address ?? PLACEHOLDER_PAYTO;
const sponsorAddress = accounts.sponsor?.address ?? PLACEHOLDER_SPONSOR;
const facilitatorConfigured = Boolean(accounts.sponsor?.address && accounts.sponsor?.signKeyHex);

let facilitator: x402Facilitator | null = null;
let facilitatorClient: FacilitatorClient;

if (facilitatorConfigured) {
  const [host, port] = parseGrpcUrl(getConcordiumGrpcUrl(NETWORK));
  const signer = toConcordiumFacilitatorSigner(
    accounts.sponsor!.address,
    accounts.sponsor!.signKeyHex!,
    { host, port, useTls: true, network: NETWORK },
  );
  const scheme = new FacilitatorScheme({
    signer,
    requireFinalization: true,
    finalizationTimeoutMs: 60_000,
    maxExpiryOffsetSeconds: 600,
  });
  facilitator = new x402Facilitator().register([NETWORK], scheme);
  const fac = facilitator;
  facilitatorClient = {
    verify: (payload, requirements) => fac.verify(payload, requirements),
    settle: (payload, requirements) => fac.settle(payload, requirements),
    getSupported: async (): Promise<SupportedResponse> => {
      const s = fac.getSupported();
      return {
        kinds: s.kinds.map((k) => ({ ...k, network: k.network as Network })),
        extensions: s.extensions,
        signers: s.signers,
      };
    },
  };
} else {
  // Unconfigured mode: issue well-formed 402s, refuse verify/settle.
  facilitatorClient = {
    verify: async (): Promise<VerifyResponse> => ({
      isValid: false,
      invalidReason: "facilitator_not_configured",
      invalidMessage:
        "Facilitator sponsor account is not configured yet (.secrets/accounts.json missing sponsor signKeyHex).",
    }),
    settle: async (): Promise<SettleResponse> => ({
      success: false,
      errorReason: "facilitator_not_configured",
      errorMessage:
        "Facilitator sponsor account is not configured yet (.secrets/accounts.json missing sponsor signKeyHex).",
      transaction: "",
      network: NETWORK,
    }),
    getSupported: async (): Promise<SupportedResponse> => ({
      kinds: [
        {
          x402Version: 2,
          scheme: "exact",
          network: NETWORK,
          extra: { feePayer: sponsorAddress },
        },
      ],
      extensions: [],
      signers: { [NETWORK]: [sponsorAddress] },
    }),
  };
}

// ---------------------------------------------------------------------------
// Badge gate helpers
// ---------------------------------------------------------------------------

/** Extract the buyer (sender) address from a decoded x402 payment payload. */
function extractSender(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const inner = (p.payload ?? {}) as Record<string, unknown>;
  const tx = (inner.signedTransaction ?? {}) as Record<string, unknown>;
  const header = (tx.header ?? {}) as Record<string, unknown>;
  if (typeof header.sender === "string" && header.sender) return header.sender;
  if (typeof inner.sender === "string" && inner.sender) return inner.sender;
  return null;
}

function decodePaymentHeader(req: Request): PaymentPayload | null {
  const raw = req.header("payment-signature") ?? req.header("x-payment");
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as PaymentPayload;
  } catch {
    return null;
  }
}

/**
 * Express gate for /brief/premium. Runs before the x402 middleware:
 * - Plain unpaid request (no badge id, no payment) -> pass through so
 *   the x402 middleware issues the 402 payment requirements.
 * - Badge id present (x-agent-badge header, ?badge=, or the sender of
 *   a payment payload) -> verify it; invalid buyers get 403 BEFORE
 *   any settlement, so they are never charged.
 */
async function badgeGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!REQUIRE_BADGE) return next();

  const headerBadge = req.header("x-agent-badge")?.trim();
  const queryBadge = typeof req.query.badge === "string" ? req.query.badge.trim() : undefined;
  const payload = decodePaymentHeader(req);
  const sender = payload ? extractSender(payload) : null;
  const badgeId = headerBadge || sender || queryBadge;

  if (!badgeId) return next(); // unpaid discovery request -> 402 flow

  const result = await checkBadge(badgeId);
  if (result.valid) return next();

  res.status(403).json({
    error: "badge_required",
    reason: result.reason,
    message:
      "Verified agent commerce: this premium brief is sold only to agents with a valid, active badge in the Concordium Agent Registry. " +
      result.message,
    badge: {
      checkedId: badgeId,
      network: result.network ?? "testnet",
      agentCount: result.agentCount ?? 0,
      summary: result.summary ?? { valid: 0, invalid: 0 },
    },
    register:
      "Register your agent in the Concordium Agent Registry (CIS-8004) on testnet, then retry with header 'x-agent-badge: <your account address or badge token address>'.",
    freePreview: "/brief/free",
  });
}

// ---------------------------------------------------------------------------
// Resource server (x402)
// ---------------------------------------------------------------------------

const resourceServer = new x402ResourceServer(facilitatorClient).register(
  NETWORK,
  new ServerScheme(),
);

// Defense in depth: re-check the payer's badge inside verification, so
// no settlement path can skip the gate even if the HTTP layer changes.
if (REQUIRE_BADGE) {
  resourceServer.onBeforeVerify(async (ctx) => {
    const sender = extractSender(ctx.paymentPayload);
    if (!sender) {
      return {
        abort: true,
        reason: "badge_required",
        message: "Payment payload has no identifiable sender to badge-check.",
      };
    }
    const result = await checkBadge(sender);
    if (!result.valid) {
      return {
        abort: true,
        reason: "badge_required",
        message: `Buyer ${sender} has no valid Agent Registry badge (${result.reason}).`,
      };
    }
    return undefined;
  });
}

const routes: RoutesConfig = {
  "GET /brief/premium": {
    accepts: {
      scheme: "exact",
      network: NETWORK,
      payTo,
      price: { amount: PRICE.amount, asset: PRICE.asset },
      maxTimeoutSeconds: 120,
    },
    description: `TailScout Verified premium research brief (${brief.title}) — ${PRICE_DISPLAY} via x402 Concordium sponsored payment. Buyer must hold a valid Agent Registry badge.`,
    mimeType: "application/json",
    serviceName: "TailScout Verified",
    tags: ["research", "solana", "premium-brief"],
    unpaidResponseBody: () => ({
      contentType: "application/json",
      body: {
        error: "payment_required",
        message: `This premium brief costs ${PRICE_DISPLAY}. Pay with x402 (Concordium testnet, exact scheme, sponsored transaction — facilitator covers gas). Buyers must hold a valid Agent Registry badge; send header 'x-agent-badge: <account or badge address>'.`,
        price: { amount: PRICE.amount, asset: PRICE.asset, display: PRICE_DISPLAY },
        brief: { briefId: brief.briefId, title: brief.title, sha256: brief.sha256 },
        freePreview: "/brief/free",
      },
    }),
  },
};

// ---------------------------------------------------------------------------
// HTTP app
// ---------------------------------------------------------------------------

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));

app.get("/", (_req, res) => {
  res.json({
    service: "TailScout Verified — x402 brief seller",
    network: NETWORK,
    price: { amount: PRICE.amount, asset: PRICE.asset, display: PRICE_DISPLAY },
    endpoints: {
      health: "GET /healthz",
      freeBrief: "GET /brief/free",
      premiumBrief: "GET /brief/premium (x402 payment + Agent Registry badge required)",
      facilitatorSupported: "GET /facilitator/supported",
      facilitatorVerify: "POST /facilitator/verify",
      facilitatorSettle: "POST /facilitator/settle",
    },
  });
});

app.get("/healthz", (_req, res) => {
  res.json({
    status: "ok",
    service: "tailscout-verified-x402",
    network: NETWORK,
    networkName: "Concordium testnet",
    price: { amount: PRICE.amount, asset: PRICE.asset, display: PRICE_DISPLAY },
    payTo,
    sponsor: sponsorAddress,
    facilitatorConfigured,
    accountsSource: accounts.source,
    accountsLoaded: {
      merchant: Boolean(accounts.merchant),
      sponsor: Boolean(accounts.sponsor),
      buyer: Boolean(accounts.buyer),
    },
    requireBadge: REQUIRE_BADGE,
    brief: { briefId: brief.briefId, sha256: brief.sha256, hashValid },
  });
});

app.get("/brief/free", (_req, res) => {
  res.json({
    briefId: brief.briefId,
    title: brief.title,
    token: brief.token,
    summary: brief.summary,
    score: { total: brief.score.total, flags: brief.score.flags },
    decision: { action: brief.decision.action },
    sha256: brief.sha256,
    premium: {
      endpoint: "/brief/premium",
      price: { amount: PRICE.amount, asset: PRICE.asset, display: PRICE_DISPLAY },
      payment: "x402 exact on Concordium testnet (sponsored V1 transaction; facilitator pays gas)",
      requirement: REQUIRE_BADGE
        ? "Buyer must hold a valid, active Agent Registry badge (verified agent commerce)."
        : "Badge check disabled for this demo (REQUIRE_BADGE=0).",
      includes: brief.premiumIncludes,
    },
  });
});

// --- Self-hosted facilitator HTTP surface (for external sellers) ---
app.get("/facilitator/supported", async (_req, res) => {
  const supported = await facilitatorClient.getSupported();
  res.setHeader("x-facilitator-configured", String(facilitatorConfigured));
  res.json(supported);
});

function facilitatorBody(req: Request): {
  paymentPayload?: PaymentPayload;
  paymentRequirements?: PaymentRequirements;
} {
  const body = (req.body ?? {}) as Record<string, unknown>;
  return {
    paymentPayload: body.paymentPayload as PaymentPayload | undefined,
    paymentRequirements: body.paymentRequirements as PaymentRequirements | undefined,
  };
}

app.post("/facilitator/verify", async (req, res) => {
  if (!facilitator) {
    return res.status(503).json({
      error: "facilitator_not_configured",
      message: "Sponsor account not configured (.secrets/accounts.json).",
    });
  }
  const { paymentPayload, paymentRequirements } = facilitatorBody(req);
  if (!paymentPayload || !paymentRequirements) {
    return res.status(400).json({
      error: "bad_request",
      message: "Expected JSON body { paymentPayload, paymentRequirements }.",
    });
  }
  const result = await facilitator.verify(paymentPayload, paymentRequirements);
  return res.json(result);
});

app.post("/facilitator/settle", async (req, res) => {
  if (!facilitator) {
    return res.status(503).json({
      error: "facilitator_not_configured",
      message: "Sponsor account not configured (.secrets/accounts.json).",
    });
  }
  const { paymentPayload, paymentRequirements } = facilitatorBody(req);
  if (!paymentPayload || !paymentRequirements) {
    return res.status(400).json({
      error: "bad_request",
      message: "Expected JSON body { paymentPayload, paymentRequirements }.",
    });
  }
  const result = await facilitator.settle(paymentPayload, paymentRequirements);
  return res.json(result);
});

// --- Paid brief: badge gate first, then x402 payment middleware ---
app.use("/brief/premium", badgeGate);
app.use(paymentMiddleware(routes, resourceServer));

app.get("/brief/premium", (_req, res) => {
  res.setHeader("x-brief-sha256", brief.sha256);
  res.json({
    brief,
    payment: {
      price: { amount: PRICE.amount, asset: PRICE.asset, display: PRICE_DISPLAY },
      network: NETWORK,
      payTo,
      note: "Settlement receipt (tx hash) is in the PAYMENT-RESPONSE header.",
    },
    servedAt: new Date().toISOString(),
  });
});

app.use((_req, res) => {
  res.status(404).json({ error: "not_found" });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log(`[x402] TailScout Verified brief seller on http://localhost:${PORT}`);
  console.log(`[x402] network=${NETWORK} price=${PRICE_DISPLAY} (${PRICE.amount} microCCD)`);
  console.log(`[x402] payTo=${payTo}${accounts.merchant ? "" : " (placeholder — no merchant account yet)"}`);
  console.log(
    `[x402] facilitator=${facilitatorConfigured ? `self-hosted, sponsor=${sponsorAddress}` : "NOT configured (402-only mode)"}`,
  );
  console.log(`[x402] badge gate=${REQUIRE_BADGE ? "ON (Agent Registry, testnet)" : "OFF (REQUIRE_BADGE=0)"}`);
  console.log(`[x402] brief=${brief.briefId} sha256=${brief.sha256} hashValid=${hashValid}`);
});
