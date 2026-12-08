/**
 * TailScout Verified — x402 buyer demo (Concordium testnet).
 *
 * Flow: GET /brief/premium -> 402 + payment requirements -> build and
 * sender-sign a V1 sponsored transaction (sponsor = facilitator from
 * `extra.feePayer`) -> retry with PAYMENT-SIGNATURE -> 200 + brief.
 * Prints the settlement tx hash and its CCDExplorer link, and verifies
 * the brief's SHA-256 content hash locally.
 *
 * The buyer account comes from ../.secrets/accounts.json (role
 * "buyer") or CCD_BUYER_ADDRESS / CCD_BUYER_PRIVATE_KEY. The private
 * key is never printed. The buyer must hold testnet CCD (>= 1 CCD;
 * gas is sponsored by the facilitator) and — unless the server runs
 * with REQUIRE_BADGE=0 — a valid Agent Registry badge.
 *
 * Usage:
 *   npx tsx x402/buy-brief.ts [--url http://localhost:4021/brief/premium] [--badge <id>]
 */

import { AccountAddress, buildBasicAccountSigner } from "@concordium/web-sdk";
import {
  CONCORDIUM_TESTNET_CAIP2,
  CONCORDIUM_TESTNET_GRPC,
  getExplorerTxUrl,
} from "@x402/concordium";
import { ExactConcordiumScheme } from "@x402/concordium/exact/client";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { Network } from "@x402/core/types";
import { loadAccounts, defaultAccountsPath } from "./accounts.js";
import { briefContentHash } from "./canonical.js";

const NETWORK: Network = CONCORDIUM_TESTNET_CAIP2;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const url = arg("--url", process.env.BRIEF_URL ?? "http://localhost:4021/brief/premium");

  const accounts = loadAccounts();
  const buyer = accounts.buyer;
  if (!buyer?.address || !buyer.signKeyHex) {
    console.error(
      `[buy] Buyer account not configured. Expected role "buyer" with address + signKeyHex in ${defaultAccountsPath()} ` +
        `(or CCD_BUYER_ADDRESS / CCD_BUYER_PRIVATE_KEY env). Aborting — no payment attempted.`,
    );
    process.exit(1);
  }
  const badgeId = arg("--badge", buyer.address);

  console.log(`[buy] buyer=${buyer.address}`);
  console.log(`[buy] badge id=${badgeId}`);
  console.log(`[buy] GET ${url}`);

  const signer = {
    accountAddress: AccountAddress.fromBase58(buyer.address),
    signer: buildBasicAccountSigner(buyer.signKeyHex),
  };
  const scheme = new ExactConcordiumScheme(signer, {
    grpcUrl: CONCORDIUM_TESTNET_GRPC,
    useTls: true,
  });
  const client = new x402Client().register(NETWORK, scheme);
  // CCD is not a default (USD-pegged) asset, so opt in explicitly with
  // an atomic cap of exactly 1 CCD — the client refuses anything pricier.
  client.setSpendControls({
    allowedAssets: [{ network: NETWORK, asset: "CCD", maxAmountPerPayment: "1000000" }],
  });
  const http = new x402HTTPClient(client);

  const getHeader = (res: Response) => (name: string) => res.headers.get(name);

  // --- Step 1: unpaid request -------------------------------------------
  const first = await fetch(url, {
    headers: { accept: "application/json", "x-agent-badge": badgeId },
  });
  const firstText = await first.text();
  console.log(`[buy] step 1 -> HTTP ${first.status}`);

  if (first.status === 403) {
    console.error(`[buy] Badge gate rejected the buyer (no charge made):\n${firstText}`);
    console.error(
      "[buy] Register the buyer agent in the Concordium Agent Registry on testnet, " +
        "or run the server with REQUIRE_BADGE=0 for a badge-less demo.",
    );
    process.exit(2);
  }
  if (first.status === 200) {
    console.log(`[buy] Resource served without payment:\n${firstText}`);
    return;
  }
  if (first.status !== 402) {
    console.error(`[buy] Unexpected HTTP ${first.status}:\n${firstText}`);
    process.exit(3);
  }

  let firstBody: unknown;
  try {
    firstBody = JSON.parse(firstText);
  } catch {
    firstBody = undefined;
  }
  const paymentRequired = http.getPaymentRequiredResponse(getHeader(first), firstBody);
  const req0 = paymentRequired.accepts[0];
  console.log(
    `[buy] payment required: ${req0.amount} ${req0.asset} (atomic) on ${req0.network}, payTo=${req0.payTo}, feePayer=${String(req0.extra.feePayer ?? "?")}`,
  );

  // --- Step 2: sign sponsored tx + retry --------------------------------
  console.log("[buy] building + sender-signing V1 sponsored transaction (fetching nonce via gRPC)...");
  // First gRPC channel through some egress proxies is slow/flaky; retry
  // payload creation a few times before giving up. Each attempt fetches
  // a fresh nonce, so retries are safe (nothing is broadcast client-side).
  let payload: Awaited<ReturnType<typeof http.createPaymentPayload>> | null = null;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3 && !payload; attempt++) {
    try {
      payload = await http.createPaymentPayload(paymentRequired);
    } catch (err) {
      lastErr = err;
      console.log(
        `[buy] payload attempt ${attempt}/3 failed (${err instanceof Error ? err.message : String(err)})${attempt < 3 ? " — retrying..." : ""}`,
      );
      if (attempt < 3) await new Promise((r) => setTimeout(r, 2_000 * attempt));
    }
  }
  if (!payload) throw lastErr instanceof Error ? lastErr : new Error("payment payload creation failed");
  const payHeaders = http.encodePaymentSignatureHeader(payload);
  console.log(`[buy] retrying with ${Object.keys(payHeaders).join(", ")} header...`);

  const second = await fetch(url, {
    headers: { accept: "application/json", "x-agent-badge": badgeId, ...payHeaders },
  });
  const secondText = await second.text();
  console.log(`[buy] step 2 -> HTTP ${second.status}`);

  if (second.status !== 200) {
    let detail = secondText;
    try {
      const pr = http.getPaymentRequiredResponse(getHeader(second), JSON.parse(secondText));
      if (pr.error) detail = `server error: ${pr.error}\n${secondText}`;
    } catch {
      /* keep raw body */
    }
    console.error(`[buy] Payment did not complete:\n${detail}`);
    process.exit(3);
  }

  // --- Step 3: receipt + brief ------------------------------------------
  let txHash = "";
  try {
    const settle = http.getPaymentSettleResponse(getHeader(second));
    txHash = settle.transaction;
    console.log(
      `[buy] settled: success=${settle.success} payer=${settle.payer ?? buyer.address} network=${settle.network}`,
    );
  } catch {
    console.log("[buy] (no PAYMENT-RESPONSE header found)");
  }
  if (txHash) {
    const explorer =
      getExplorerTxUrl(NETWORK, txHash) ?? `https://ccdexplorer.io/testnet/transaction/${txHash}`;
    console.log(`[buy] tx hash: ${txHash}`);
    console.log(`[buy] explorer: ${explorer}`);
  }

  const served = JSON.parse(secondText) as {
    brief: Record<string, unknown> & {
      briefId: string;
      title: string;
      sha256: string;
      score: { total: number };
      decision: { action: string; sizeUsd?: number };
      evidence: string[];
    };
  };
  const brief = served.brief;
  const recomputed = briefContentHash(brief);
  console.log(`[buy] brief: ${brief.title}`);
  console.log(
    `[buy] decision=${brief.decision.action}${brief.decision.sizeUsd ? ` $${brief.decision.sizeUsd}` : ""} score=${brief.score.total}/100 evidence=${brief.evidence.length} bullets`,
  );
  console.log(
    `[buy] brief sha256=${brief.sha256} recomputed=${recomputed} match=${recomputed === brief.sha256}`,
  );
  console.log("[buy] done — premium brief purchased for 1 CCD (gas sponsored by facilitator).");
}

main().catch((err) => {
  console.error(`[buy] FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
