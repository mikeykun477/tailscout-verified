/**
 * Step 6 retry — register minimal (uri + hash only), then attach the CIS-8
 * external reference and metadata via separate update calls.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, loadEvidence } from "./tx.js";

const AGENT_URI = "https://mikeykun477.github.io/tailscout-verified/agent-card.json";

function safe(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
}

async function resolveTokenId(client: any, owner: string): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const agents = await callTool(client, "agents_by_owner", { owner_account: owner, network: "testnet" });
    const tid = String(agents?.agents?.[0]?.token_id ?? "");
    if (tid) return tid;
    console.log(`indexer poll ${i + 1}: count=${agents?.count}`);
    await new Promise((r) => setTimeout(r, 15000));
  }
  throw new Error("token_id unresolved after polling");
}

async function main() {
  const owner = accountByRole("owner");
  const merchant = accountByRole("merchant");
  const ev = loadEvidence();
  const cardHash = createHash("sha256").update(readFileSync(new URL("../agent-card.json", import.meta.url).pathname)).digest("hex");
  const client = await connectMcp();

  const caps = await callTool(client, "agent_registry_capabilities", { network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("capabilities:", safe(caps).slice(0, 1000));

  const built = await callTool(client, "build_register", {
    agent_uri: AGENT_URI,
    metadata_hash_hex: cardHash,
    sender: owner.address,
    network: "testnet",
  });
  console.log("minimal build_register:", safe(built).slice(0, 500));
  const payload = extractPayload(built);
  const { txHash, summary } = await submitContractUpdate({
    senderRole: "owner",
    contractIndex: payload.contractIndex ?? 12802,
    contractSubindex: payload.contractSubindex ?? 0,
    receiveName: payload.receiveName ?? "CIS-8004.register",
    paramHex: payload.hex,
    maxEnergy: BigInt(built.suggested_energy ?? 100000),
  });
  const s: any = summary;
  console.log("tx type:", s?.summary?.transactionType, "reject:", safe(s?.summary?.rejectReason).slice(0, 300));
  if (s?.summary?.transactionType === "failed") throw new Error("minimal register also rejected");
  const tokenId = await resolveTokenId(client, owner.address);
  console.log("token_id:", tokenId);
  saveEvidence({
    cis8004: {
      registerTx: txHash,
      explorer: `https://ccdexplorer.io/testnet/transaction/${txHash}`,
      contract: "<12802,0>",
      agentUri: AGENT_URI,
      metadataHash: cardHash,
      tokenId,
    },
  });

  // Attach CIS-8 external reference
  const ext = await callTool(client, "build_set_external_reference", {
    token_id: tokenId,
    external_reference: {
      contract_address: { index: 12801, subindex: 0 },
      kind: "Cis8",
      key: { namespace: "solana:mainnet", key_type: "ed25519", public_key_hex: ev.cis8.publicKeyHex },
    },
    sender: owner.address,
    network: "testnet",
  }).catch((e: any) => ({ error: String(e) }));
  console.log("build_set_external_reference:", safe(ext).slice(0, 500));
  if (!ext.error) {
    const p = extractPayload(ext);
    const r = await submitContractUpdate({
      senderRole: "owner",
      contractIndex: p.contractIndex ?? 12802,
      contractSubindex: p.contractSubindex ?? 0,
      receiveName: p.receiveName ?? "CIS-8004.setExternalReference",
      paramHex: p.hex,
      maxEnergy: BigInt(ext.suggested_energy ?? 100000),
    });
    console.log("external reference tx:", r.txHash, "type:", (r.summary as any)?.summary?.transactionType);
    saveEvidence({ cis8004: { ...loadEvidence().cis8004, externalReferenceTx: r.txHash } });
  }

  // Set agent wallet (merchant) on-chain
  const walletBuilt = await callTool(client, "build_set_agent_wallet", {
    token_id: tokenId,
    agent_wallet: merchant.address,
    sender: owner.address,
    network: "testnet",
  }).catch((e: any) => ({ error: String(e) }));
  console.log("build_set_agent_wallet:", safe(walletBuilt).slice(0, 600));
  await client.close();
  console.log("REGISTERED token", tokenId);
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
