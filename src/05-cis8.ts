/**
 * Step 5 — CIS-8 external-key binding: prove control of the TailScout Solana
 * wallet (main SOL #1) with a solana-ed25519 proof over the canonical bytes,
 * then register the binding on the CIS-8 contract <12801,0>.
 * The Solana secret is read from the mode-600 wallets file and never printed.
 */
import { readFileSync } from "node:fs";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, summaryEvents } from "./tx.js";

const WALLETS_FILE = "/home/hatch/workspace/your_files/wallets-mikeykun-2026-11-13.json";
const NAMESPACE = "solana:mainnet";
const KEY_TYPE = "ed25519";
const SCHEME = "solana-ed25519";

function loadSolanaKeypair(): { address: string; secretKey: Uint8Array } {
  const data = JSON.parse(readFileSync(WALLETS_FILE, "utf8"));
  const sol = data.solana.find((s: any) => s.n === 1);
  if (!sol) throw new Error("solana #1 not found in wallets file");
  const raw = bs58.decode(sol.private_key_base58);
  let secretKey: Uint8Array;
  if (raw.length === 64) secretKey = raw;
  else if (raw.length === 32) secretKey = nacl.sign.keyPair.fromSeed(raw).secretKey;
  else throw new Error(`unexpected solana key length ${raw.length}`);
  const derived = bs58.encode(nacl.sign.keyPair.fromSecretKey(secretKey).publicKey);
  if (derived !== sol.address) throw new Error("solana key does not match stored address");
  return { address: sol.address, secretKey };
}

async function main() {
  const owner = accountByRole("owner");
  const { address, secretKey } = loadSolanaKeypair();
  const pubHex = Buffer.from(bs58.decode(address)).toString("hex");
  console.log("solana wallet:", address);
  console.log("concordium owner:", owner.address);

  const client = await connectMcp();
  const canon = await callTool(client, "build_cis8_canonical_bytes", {
    network: "testnet",
    concordium_account: owner.address,
    external_namespace: NAMESPACE,
    external_key_namespace: NAMESPACE,
    external_key_type: KEY_TYPE,
    external_public_key_hex: pubHex,
    proof_scheme: SCHEME,
  });
  console.log("canonical response keys:", Object.keys(canon ?? {}).join(", "));
  const canonHex: string = canon.canonical_bytes_hex ?? canon.canonical_hex ?? canon.hex ?? canon.bytes_hex;
  if (!canonHex) throw new Error("no canonical bytes in response: " + JSON.stringify(canon).slice(0, 500));
  const signature = nacl.sign.detached(Buffer.from(canonHex, "hex"), secretKey);
  const signatureHex = Buffer.from(signature).toString("hex");

  const built = await callTool(client, "build_cis8_register", {
    external_key: { namespace: NAMESPACE, key_type: KEY_TYPE, public_key_hex: pubHex },
    proof: { scheme: SCHEME, signature_hex: signatureHex },
    metadata: [
      { key: "agent", value: "TailScout Verified" },
      { key: "agent_uri", value: "https://mikeykun477.github.io/tailscout-verified/agent-card.json" },
    ],
    sender: owner.address,
    network: "testnet",
  });
  await client.close();
  console.log("build_cis8_register keys:", Object.keys(built ?? {}).join(", "));
  console.log(JSON.stringify(built).slice(0, 800));
  const payload = extractPayload(built);
  const receiveName = payload.receiveName ?? "CIS8.register";
  const contractIndex = payload.contractIndex ?? 12801;
  console.log(`submitting ${receiveName} on <${contractIndex},${payload.contractSubindex ?? 0}>...`);
  const { txHash, summary } = await submitContractUpdate({
    senderRole: "owner",
    contractIndex,
    contractSubindex: payload.contractSubindex ?? 0,
    receiveName,
    paramHex: payload.hex,
  });
  const events = summaryEvents(summary);
  console.log("events:", JSON.stringify(events).slice(0, 800));
  saveEvidence({
    cis8: {
      tx: txHash,
      explorer: `https://ccdexplorer.io/testnet/transaction/${txHash}`,
      contract: `<${contractIndex},${payload.contractSubindex ?? 0}>`,
      solanaWallet: address,
      namespace: NAMESPACE,
      keyType: KEY_TYPE,
      proofScheme: SCHEME,
      publicKeyHex: pubHex,
    },
  });
  console.log("CIS-8 REGISTERED");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
