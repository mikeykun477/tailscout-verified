/**
 * Step 1c — submit test attributes to the testnet id-verifier and poll for
 * the issued identity object. Test IP performs no real verification; the
 * attributes below are synthetic test data for testnet only.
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

function parseInputs(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of html.matchAll(/<input[^>]*>/gi)) {
    const tag = m[0];
    const name = tag.match(/name="([^"]+)"/)?.[1];
    if (!name) continue;
    const value = tag.match(/value="([^"]*)"/)?.[1] ?? "";
    out.set(name, value);
  }
  return out;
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
  let res = await fetch(`${ip.metadata.issuanceStart}?${params.toString()}`, { redirect: "manual" });
  let loc = res.headers.get("location");
  if (!loc) throw new Error("no redirect from issuanceStart");
  const verifierUrl = new URL(loc).toString();
  res = await fetch(verifierUrl, { redirect: "manual" });
  const html = await res.text();
  const inputs = parseInputs(html);
  console.log("verifier form fields:", [...inputs.keys()].join(", "));

  const form = new URLSearchParams();
  // carry hidden fields through
  for (const k of ["id_cred_pub", "id_cred_pub_signature", "endpoint_version", "referrer"]) {
    if (inputs.has(k)) form.set(k, inputs.get(k)!);
  }
  const attrs: Record<string, string> = {
    firstName: "TailScout",
    lastName: "Verified",
    sex: "0",
    dob: "19900101",
    countryOfResidence: "ID",
    nationality: "ID",
    idDocType: "0",
    idDocNo: "TESTNET-ONLY-001",
    idDocIssuer: "ID",
    idDocIssuedAt: "20200101",
    idDocExpiresAt: "20300101",
    nationalIdNo: "",
    taxIdNo: "",
    expiry: "2035-01",
    fail_delay: "10",
  };
  for (const [k, v] of Object.entries(attrs)) form.set(k, v);

  const submitUrl = new URL("/api/submit", verifierUrl).toString();
  console.log("POST", submitUrl);
  res = await fetch(submitUrl, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  console.log("submit status:", res.status);
  let codeUri: string | null = null;
  let current = submitUrl;
  for (let hop = 0; hop < 6 && !codeUri; hop++) {
    const loc2 = res.headers.get("location");
    if (!loc2) break;
    const full = new URL(loc2, current);
    console.log(`hop ${hop + 1}:`, full.origin + full.pathname);
    const hash = full.hash || "";
    const m = hash.match(/code_uri=([^&]+)/) || full.search.match(/code_uri=([^&]+)/);
    if (m) codeUri = decodeURIComponent(m[1]);
    if (!codeUri && hash.includes("code_uri=")) codeUri = hash.split("#code_uri=")[1];
    if (codeUri) break;
    if (full.toString().startsWith(REDIRECT_URI)) break;
    current = full.toString();
    res = await fetch(current, { redirect: "manual" });
    console.log("  -> status:", res.status);
  }
  if (!codeUri) {
    const body = await res.text();
    console.log("no code_uri; body head:", body.slice(0, 600));
    throw new Error("identity submission did not return code_uri");
  }
  console.log("code_uri host:", new URL(codeUri).origin + new URL(codeUri).pathname);

  for (let i = 0; i < 40; i++) {
    const r = await fetch(codeUri);
    const j: any = await r.json().catch(() => null);
    console.log(`poll ${i + 1}: status=${j?.status ?? r.status}`);
    if (j?.status === "done" || j?.status === "Done") {
      const identityObject = j.token?.identityObject?.value ?? j.token?.identityObject ?? j.token;
      saveSecret("identity.json", { identityObject, ipIdentity: 0, identityIndex: 0, issuedAt: new Date().toISOString() });
      console.log("IDENTITY ISSUED");
      return;
    }
    if (j?.status === "error" || j?.status === "Error") {
      throw new Error("identity issuance error: " + JSON.stringify(j).slice(0, 400));
    }
    await new Promise((r2) => setTimeout(r2, 5000));
  }
  throw new Error("identity polling timed out");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
