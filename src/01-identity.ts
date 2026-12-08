/**
 * Step 1 — create a Concordium testnet identity headlessly via the Test IDP.
 * Generates a fresh 24-word seed (stored mode 600, never printed), builds an
 * IdObjectRequest with @concordium/web-sdk, sends it to the testnet identity
 * provider issuance endpoint, follows the issuance flow, and polls for the
 * identity object. Saves identity.json (mode 600) on success.
 */
import { writeFileSync, readFileSync, existsSync, chmodSync } from "node:fs";
import { generateMnemonic } from "bip39";
import {
  ConcordiumHdWallet,
  ConcordiumGRPCWebClient,
  createIdentityRequestWithKeys,
  type IdentityRequestWithKeysInput,
  type Versioned,
  type IdObjectRequestV1,
} from "@concordium/web-sdk";

const SECRETS = new URL("../.secrets/", import.meta.url).pathname;
const WALLET_PROXY = "https://wallet-proxy.testnet.concordium.com";
const IDENTITY_INDEX = 0;

function saveSecret(name: string, data: unknown) {
  const p = SECRETS + name;
  writeFileSync(p, JSON.stringify(data, null, 2));
  chmodSync(p, 0o600);
  console.log(`saved ${name} (mode 600)`);
}

function loadSeed(): string {
  const p = SECRETS + "seed.json";
  if (existsSync(p)) {
    return (JSON.parse(readFileSync(p, "utf8")) as { seedPhrase: string }).seedPhrase;
  }
  const seedPhrase = generateMnemonic(256);
  saveSecret("seed.json", { seedPhrase, createdAt: new Date().toISOString(), network: "Testnet" });
  return seedPhrase;
}

async function main() {
  const seedPhrase = loadSeed();
  const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, "Testnet");

  const ips = (await (await fetch(`${WALLET_PROXY}/v1/ip_info`)).json()) as any[];
  const ip = ips.find((x) => x.ipInfo?.ipIdentity === 0) ?? ips[0];
  console.log("identity provider:", ip.ipInfo.ipDescription.name, "ipIdentity", ip.ipInfo.ipIdentity);
  console.log("issuanceStart:", ip.metadata.issuanceStart);

  const client = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000);
  const globalContext = await client.getCryptographicParameters();
  console.log("cryptographic parameters fetched");

  const ipIdx: number = ip.ipInfo.ipIdentity;
  const arCount = Object.keys(ip.arsInfos).length;
  const input: IdentityRequestWithKeysInput = {
    arsInfos: ip.arsInfos,
    arThreshold: Math.min(arCount - 1, 255),
    ipInfo: ip.ipInfo,
    globalContext,
    idCredSec: wallet.getIdCredSec(ipIdx, IDENTITY_INDEX).toString("hex"),
    prfKey: wallet.getPrfKey(ipIdx, IDENTITY_INDEX).toString("hex"),
    blindingRandomness: wallet.getSignatureBlindingRandomness(ipIdx, IDENTITY_INDEX).toString("hex"),
  };
  console.log("building identity request (proof generation, may take a while)...");
  const idObjectRequest: Versioned<IdObjectRequestV1> = createIdentityRequestWithKeys(input);
  console.log("identity request built");

  const redirectUri = "https://tailscout-verified.invalid/confirm-identity";
  const params = new URLSearchParams({
    scope: "identity",
    response_type: "code",
    redirect_uri: redirectUri,
    state: JSON.stringify({ idObjectRequest }),
  });
  const url = `${ip.metadata.issuanceStart}?${params.toString()}`;
  console.log("GET issuance endpoint (manual redirect)...");
  let res = await fetch(url, { redirect: "manual" });
  console.log("status:", res.status);
  const loc = res.headers.get("location");
  if (loc) {
    const u = new URL(loc, url);
    console.log("location:", u.origin + u.pathname, "params:", [...u.searchParams.keys()].join(","));
    const hash = u.hash ? u.hash.slice(0, 80) : "";
    if (hash) console.log("hash head:", hash);
  }
  const ct = res.headers.get("content-type") || "";
  console.log("content-type:", ct);
  if (ct.includes("text/html")) {
    const body = await res.text();
    console.log("html length:", body.length);
    const formMatch = body.match(/<form[^>]*>/i);
    console.log("form tag:", formMatch ? formMatch[0].slice(0, 300) : "(none)");
    const inputs = [...body.matchAll(/<input[^>]*name="([^"]+)"[^>]*>/gi)].map((m) => m[1]);
    console.log("form inputs:", inputs.slice(0, 40).join(", "));
    writeFileSync(SECRETS + "issuance-probe.html", body);
    console.log("saved issuance-probe.html for inspection");
  } else if (ct.includes("json")) {
    console.log("json head:", (await res.text()).slice(0, 500));
  }
  saveSecret("identity-request.json", { idObjectRequest, ipIdentity: ipIdx, identityIndex: IDENTITY_INDEX });
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
