/**
 * Step 2 — deploy 4 testnet accounts from the identity (credNumber 0..3):
 * owner (Agent Registry owner), sponsor (x402 facilitator), buyer (x402
 * client), merchant (x402 payTo / agentWallet). Saves accounts.json (600)
 * with addresses + signing keys for later steps. Keys are never printed.
 */
import { writeFileSync, readFileSync, chmodSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ConcordiumHdWallet,
  ConcordiumGRPCWebClient,
  AttributesKeys,
  createCredentialPayloadNoSeed,
  signCredentialTransaction,
  serializeCredentialDeploymentPayload,
  getAccountAddress,
  TransactionExpiry,
  type CredentialInputNoSeed,
} from "@concordium/web-sdk";

const SECRETS = new URL("../.secrets/", import.meta.url).pathname;
const ROLES = ["owner", "sponsor", "buyer", "merchant"] as const;

function saveSecret(name: string, data: unknown) {
  const p = SECRETS + name;
  writeFileSync(p, JSON.stringify(data, null, 2));
  chmodSync(p, 0o600);
  console.log(`saved ${name} (mode 600)`);
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58checkEncode(version: number, payload: Buffer): string {
  const body = Buffer.concat([Buffer.from([version]), payload]);
  const checksum = createHash("sha256").update(createHash("sha256").update(body).digest()).digest().subarray(0, 4);
  const full = Buffer.concat([body, checksum]);
  let zeros = 0;
  while (zeros < full.length && full[zeros] === 0) zeros++;
  let n = BigInt("0x" + full.toString("hex"));
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return "1".repeat(zeros) + out;
}

function accountAddressFromCredId(credIdHex: string): string {
  const hash = createHash("sha256").update(Buffer.from(credIdHex, "hex")).digest();
  return base58checkEncode(1, hash.subarray(0, 29));
}

async function main() {
  if (existsSync(SECRETS + "accounts.json")) {
    console.log("accounts.json already exists — nothing to do");
    return;
  }
  const { seedPhrase } = JSON.parse(readFileSync(SECRETS + "seed.json", "utf8"));
  const { identityObject } = JSON.parse(readFileSync(SECRETS + "identity.json", "utf8"));
  const ips = (await (await fetch("https://wallet-proxy.testnet.concordium.com/v1/ip_info")).json()) as any[];
  const ip = ips.find((x) => x.ipInfo?.ipIdentity === 0) ?? ips[0];
  const ipIdx: number = ip.ipInfo.ipIdentity;
  const identityIndex = 0;

  const wallet = ConcordiumHdWallet.fromSeedPhrase(seedPhrase, "Testnet");
  const client = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000);
  const globalContext = await client.getCryptographicParameters();

  const accounts: any[] = [];
  for (let credNumber = 0; credNumber < ROLES.length; credNumber++) {
    const role = ROLES[credNumber];
    console.log(`deploying account ${role} (credNumber ${credNumber})...`);
    const publicKey = wallet.getAccountPublicKey(ipIdx, identityIndex, credNumber).toString("hex");
    const attributeRandomness: Record<string, string> = {};
    for (const k of Object.keys(AttributesKeys).filter((v) => isNaN(Number(v)))) {
      attributeRandomness[k] = wallet
        .getAttributeCommitmentRandomness(ipIdx, identityIndex, credNumber, (AttributesKeys as any)[k])
        .toString("hex");
    }
    const input: CredentialInputNoSeed = {
      revealedAttributes: [],
      idObject: identityObject,
      globalContext,
      credNumber,
      ipInfo: ip.ipInfo,
      arsInfos: ip.arsInfos,
      attributeRandomness,
      credentialPublicKeys: { keys: { 0: { schemeId: "Ed25519", verifyKey: publicKey } }, threshold: 1 },
      idCredSec: wallet.getIdCredSec(ipIdx, identityIndex).toString("hex"),
      prfKey: wallet.getPrfKey(ipIdx, identityIndex).toString("hex"),
      sigRetrievelRandomness: wallet.getSignatureBlindingRandomness(ipIdx, identityIndex).toString("hex"),
    };
    const expiry = TransactionExpiry.fromDate(new Date(Date.now() + 360000));
    const tx: any = createCredentialPayloadNoSeed(input, expiry);
    const signingKey = wallet.getAccountSigningKey(ipIdx, identityIndex, credNumber);
    const signature = await signCredentialTransaction(tx, signingKey.toString("hex"));
    const payload = serializeCredentialDeploymentPayload([signature], tx);
    const txHash = await client.sendCredentialDeploymentTransaction(payload, expiry);
    console.log(`  tx: ${txHash.toString()}`);
    const summary: any = await client.waitForTransactionFinalization(txHash, 180000);
    const credId = wallet.getCredentialId(ipIdx, identityIndex, credNumber, globalContext).toString("hex");
    const derived = getAccountAddress(credId).toString();
    let onChain = "";
    const events = summary?.summary?.events ?? summary?.events ?? [];
    for (const e of events) {
      const a = e?.address?.toString?.() ?? e?.account?.toString?.() ?? "";
      if (a) onChain = a;
    }
    const address = onChain || derived;
    console.log(`  ${role} address: ${address}${onChain ? "" : " (derived)"}`);
    console.log(`  explorer: https://ccdexplorer.io/testnet/transaction/${txHash.toString()}`);
    accounts.push({
      role,
      credNumber,
      address,
      signKeyHex: signingKey.toString("hex"),
      verifyKeyHex: publicKey,
      credentialId: credId,
      deploymentTx: txHash.toString(),
    });
    saveSecret("accounts.json", accounts);
  }
  console.log("ALL ACCOUNTS DEPLOYED");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
