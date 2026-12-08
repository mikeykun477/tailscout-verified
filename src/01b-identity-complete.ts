/**
 * Step 1b — complete testnet identity issuance: follow the id-verifier flow.
 * Reads identity-request.json, GETs issuanceStart, follows to the verifier,
 * submits test attributes (test IP does no real verification), captures the
 * redirect to our redirect_uri (#code_uri=...), polls for the identity object.
 */
import { writeFileSync, readFileSync, chmodSync, existsSync } from "node:fs";

const SECRETS = new URL("../.secrets/", import.meta.url).pathname;
const REDIRECT_URI = "https://tailscout-verified.invalid/confirm-identity";

function saveSecret(name: string, data: unknown) {
  const p = SECRETS + name;
  writeFileSync(p, JSON.stringify(data, null, 2));
  chmodSync(p, 0o600);
  console.log(`saved ${name} (mode 600)`);
}

async function main() {
  if (existsSync(SECRETS + "identity.json")) {
    console.log("identity.json already exists — nothing to do");
    return;
  }
  const { idObjectRequest } = JSON.parse(readFileSync(SECRETS + "identity-request.json", "utf8"));
  const ips = (await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json()) as any[];
  const ip = ips.find((x) => x.ipInfo?.ipIdentity === 0) ?? ips[0];

  const params = new URLSearchParams({
    scope: "identity",
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    state: JSON.stringify({ idObjectRequest }),
  });
  let url = `${ip.metadata.issuanceStart}?${params.toString()}`;
  console.log("GET issuanceStart...");
  let res = await fetch(url, { redirect: "manual" });
  console.log("status:", res.status);
  let loc = res.headers.get("location");
  if (!loc) throw new Error("no redirect from issuanceStart");
  url = new URL(loc, url).toString();
  console.log("verifier url:", new URL(url).origin + new URL(url).pathname);

  res = await fetch(url, { redirect: "manual" });
  console.log("verifier GET status:", res.status, "ct:", res.headers.get("content-type"));
  loc = res.headers.get("location");
  if (loc) console.log("verifier location:", new URL(loc, url).origin + new URL(loc, url).pathname);
  const body = await res.text();
  console.log("body length:", body.length);
  const formMatch = body.match(/<form[^>]*>/i);
  console.log("form:", formMatch ? formMatch[0].slice(0, 400) : "(none)");
  const inputs = [...body.matchAll(/<input[^>]*>/gi)].map((m) => m[0].slice(0, 220));
  for (const i of inputs.slice(0, 30)) console.log("input:", i);
  const selects = [...body.matchAll(/<select[^>]*name="([^"]+)"/gi)].map((m) => m[1]);
  console.log("selects:", selects.join(", "));
  writeFileSync(SECRETS + "verifier-probe.html", body);
  console.log("saved verifier-probe.html");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
