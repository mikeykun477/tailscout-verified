/**
 * Shared account loading for the TailScout Verified x402 component.
 *
 * Accounts come from `.secrets/accounts.json` at the project root
 * (created by the coordinator's setup scripts) or from environment
 * overrides. Expected file format (array form):
 *
 *   [
 *     { "role": "buyer",    "address": "<base58>", "signKeyHex": "<hex>" },
 *     { "role": "sponsor",  "address": "<base58>", "signKeyHex": "<hex>" },
 *     { "role": "merchant", "address": "<base58>", "signKeyHex": "<hex>" }
 *   ]
 *
 * An object form `{ "buyer": {...}, "sponsor": {...}, "merchant": {...} }`
 * is also accepted. Role aliases: buyer|sender|payer|client,
 * sponsor|facilitator|feePayer, merchant|payTo|seller|recipient.
 *
 * SECURITY: signKeyHex values are never logged or returned in HTTP
 * responses. Only addresses may be printed.
 */

import { readFileSync, existsSync } from "node:fs";
import { CONCORDIUM_ADDRESS_REGEX } from "@x402/concordium";

export interface AccountEntry {
  role: string;
  address: string;
  signKeyHex?: string;
}

export interface LoadedAccounts {
  buyer?: AccountEntry;
  sponsor?: AccountEntry;
  merchant?: AccountEntry;
  /** Path the accounts were loaded from, or "env" / null when none. */
  source: string | null;
}

const ROLE_ALIASES: Record<"buyer" | "sponsor" | "merchant", string[]> = {
  buyer: ["buyer", "sender", "payer", "client"],
  sponsor: ["sponsor", "facilitator", "feepayer", "fee_payer", "fee-payer"],
  merchant: ["merchant", "payto", "pay_to", "pay-to", "seller", "recipient", "payee"],
};

function normalizeRole(role: unknown): "buyer" | "sponsor" | "merchant" | null {
  if (typeof role !== "string") return null;
  const r = role.trim().toLowerCase();
  for (const [canonical, aliases] of Object.entries(ROLE_ALIASES)) {
    if (aliases.includes(r)) return canonical as "buyer" | "sponsor" | "merchant";
  }
  return null;
}

function toEntry(raw: unknown): AccountEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const address = typeof obj.address === "string" ? obj.address.trim() : "";
  if (!address) return null;
  const signKeyHex =
    typeof obj.signKeyHex === "string"
      ? obj.signKeyHex.trim()
      : typeof obj.privateKey === "string"
        ? obj.privateKey.trim()
        : typeof obj.signKey === "string"
          ? obj.signKey.trim()
          : undefined;
  return {
    role: typeof obj.role === "string" ? obj.role : "",
    address,
    signKeyHex: signKeyHex || undefined,
  };
}

/** Default accounts file: <project-root>/.secrets/accounts.json */
export function defaultAccountsPath(): string {
  return new URL("../.secrets/accounts.json", import.meta.url).pathname;
}

function loadFromFile(path: string): LoadedAccounts {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  const out: LoadedAccounts = { source: path };

  const assign = (entry: AccountEntry | null, roleHint?: string) => {
    if (!entry) return;
    const canonical = normalizeRole(entry.role) ?? normalizeRole(roleHint);
    if (!canonical) return;
    if (!CONCORDIUM_ADDRESS_REGEX.test(entry.address)) {
      console.warn(
        `[accounts] ignoring ${canonical} entry: address does not match Concordium base58 format`,
      );
      return;
    }
    out[canonical] = entry;
  };

  if (Array.isArray(parsed)) {
    for (const item of parsed) assign(toEntry(item));
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const list = Array.isArray(obj.accounts) ? obj.accounts : null;
    if (list) {
      for (const item of list) assign(toEntry(item));
    } else {
      for (const [key, value] of Object.entries(obj)) {
        assign(toEntry(value), key);
      }
    }
  }
  return out;
}

function applyEnvOverrides(accounts: LoadedAccounts): LoadedAccounts {
  const env = process.env;
  const merge = (
    canonical: "buyer" | "sponsor" | "merchant",
    address?: string,
    signKeyHex?: string,
  ) => {
    if (!address && !signKeyHex) return;
    const prev = accounts[canonical];
    accounts[canonical] = {
      role: canonical,
      address: address?.trim() || prev?.address || "",
      signKeyHex: signKeyHex?.trim() || prev?.signKeyHex,
    };
    if (!accounts[canonical].address) delete accounts[canonical];
    accounts.source = accounts.source ? `${accounts.source} + env` : "env";
  };
  merge("buyer", env.CCD_BUYER_ADDRESS, env.CCD_BUYER_PRIVATE_KEY ?? env.CCD_BUYER_SIGN_KEY_HEX);
  merge(
    "sponsor",
    env.CCD_SPONSOR_ADDRESS ?? env.CCD_FACILITATOR_ADDRESS,
    env.CCD_SPONSOR_PRIVATE_KEY ?? env.CCD_FACILITATOR_PRIVATE_KEY,
  );
  merge("merchant", env.CCD_MERCHANT_ADDRESS ?? env.PAY_TO, env.CCD_MERCHANT_PRIVATE_KEY);
  return accounts;
}

/**
 * Load accounts from `.secrets/accounts.json` (or $ACCOUNTS_FILE),
 * with environment overrides on top. Returns an empty result with
 * `source: null` when no file exists — callers decide whether that
 * is fatal (client) or a degraded mode (server).
 */
export function loadAccounts(): LoadedAccounts {
  const path = process.env.ACCOUNTS_FILE ?? defaultAccountsPath();
  let accounts: LoadedAccounts = { source: null };
  if (existsSync(path)) {
    accounts = loadFromFile(path);
  }
  return applyEnvOverrides(accounts);
}
