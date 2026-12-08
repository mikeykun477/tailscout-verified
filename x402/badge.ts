/**
 * Agent Registry badge verification (verified agent commerce gate).
 *
 * Uses the official public REST endpoint (no auth):
 *   GET https://agent-registry-mcp.concordium.com/v1/check-badge/{id}?network=testnet
 *
 * `id` is either a CIS-8004 badge token address (single-badge verdict:
 * `badge_valid`) or a Concordium account address (account verdict:
 * `summary.valid` / `agents[]`). A buyer counts as verified when at
 * least one badge is valid/active.
 *
 * Results are cached briefly (the API is rate-limited per IP) and the
 * check fails closed: an unreachable registry means "not verified".
 */

const BADGE_API_BASE =
  process.env.BADGE_API_BASE ?? "https://agent-registry-mcp.concordium.com";
const CACHE_TTL_MS = Number(process.env.BADGE_CACHE_MS ?? 60_000);
const TIMEOUT_MS = Number(process.env.BADGE_TIMEOUT_MS ?? 8_000);

export interface BadgeCheckResult {
  valid: boolean;
  /** Machine-readable reason, e.g. "badge_valid", "no_valid_badge", "badge_check_unavailable". */
  reason: string;
  /** Human-readable explanation for API responses. */
  message: string;
  httpStatus?: number;
  network?: string;
  agentCount?: number;
  summary?: { valid: number; invalid: number };
}

const cache = new Map<string, { at: number; result: BadgeCheckResult }>();

function interpret(body: Record<string, unknown>): BadgeCheckResult {
  const network = typeof body.network === "string" ? body.network : undefined;

  // Single-badge form: { badge_valid: boolean, ... }
  if (typeof body.badge_valid === "boolean") {
    return body.badge_valid
      ? { valid: true, reason: "badge_valid", message: "Badge is valid and active.", network }
      : {
          valid: false,
          reason: "badge_invalid",
          message: "Badge exists but is not valid/active.",
          network,
        };
  }

  // Account form: { agent_count, summary: {valid, invalid}, agents: [...] }
  const summaryRaw = body.summary as { valid?: unknown; invalid?: unknown } | undefined;
  const summary =
    summaryRaw && typeof summaryRaw.valid === "number"
      ? {
          valid: summaryRaw.valid,
          invalid: typeof summaryRaw.invalid === "number" ? summaryRaw.invalid : 0,
        }
      : undefined;
  const agentCount = typeof body.agent_count === "number" ? body.agent_count : undefined;

  if (summary && summary.valid >= 1) {
    return {
      valid: true,
      reason: "badge_valid",
      message: `Account holds ${summary.valid} valid agent badge(s).`,
      network,
      agentCount,
      summary,
    };
  }

  const agents = Array.isArray(body.agents) ? (body.agents as Record<string, unknown>[]) : [];
  const anyValid = agents.some(
    (a) => a.badge_valid === true || a.valid === true || a.status === "Active",
  );
  if (anyValid) {
    return {
      valid: true,
      reason: "badge_valid",
      message: "Account holds a valid agent badge.",
      network,
      agentCount,
      summary,
    };
  }

  return {
    valid: false,
    reason: "no_valid_badge",
    message:
      "Buyer is not a registered, active agent in the Concordium Agent Registry (no valid badge).",
    network,
    agentCount,
    summary,
  };
}

/** Verify a badge token address or buyer account address on testnet. */
export async function checkBadge(id: string): Promise<BadgeCheckResult> {
  const key = id.trim();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.result;

  const url = `${BADGE_API_BASE}/v1/check-badge/${encodeURIComponent(key)}?network=testnet`;
  let result: BadgeCheckResult;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status === 400) {
      result = {
        valid: false,
        reason: "badge_invalid_id",
        message:
          "Badge/account identifier is neither a CIS-8004 badge token address nor a Concordium account address.",
        httpStatus: 400,
      };
    } else if (!res.ok || !body) {
      result = {
        valid: false,
        reason: "badge_check_unavailable",
        message: `Badge registry check unavailable (HTTP ${res.status}).`,
        httpStatus: res.status,
      };
    } else {
      result = { ...interpret(body), httpStatus: res.status };
    }
  } catch (err) {
    result = {
      valid: false,
      reason: "badge_check_unavailable",
      message: `Badge registry check failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  cache.set(key, { at: Date.now(), result });
  return result;
}
