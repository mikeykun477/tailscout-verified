/**
 * Canonical JSON + SHA-256 helpers for brief content hashing.
 *
 * The brief hash is SHA-256 over the canonical JSON encoding
 * (object keys sorted recursively) of the brief object WITHOUT its
 * `sha256` field. Anyone can recompute it from the served brief —
 * the same hash is anchored on-chain by the audit-trail component.
 */

import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Content hash of a brief object, ignoring its own `sha256` field. */
export function briefContentHash(brief: Record<string, unknown>): string {
  const { sha256: _ignored, ...rest } = brief;
  return sha256Hex(canonicalJson(rest));
}
