/**
 * Step 6c — post-registration wiring: resolve token_id, attach CIS-8
 * external reference, set on-chain agentWallet to the merchant account
 * (signed by the merchant key over the canonical bytes).
 */
import nacl from "tweetnacl";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, loadEvidence } from "./tx.js";

function safe(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "";
}

async function main() {
  const owner = accountByRole("owner");
  const merchant = accountByRole("merchant");
  const ev = loadEvidence();
  const client = await connectMcp();

  let tokenId: string = ev.cis8004?.tokenId ?? "";
  if (!tokenId) {
    for (let i = 0; i < 8 && !tokenId; i++) {
      const agents = await callTool(client, "agents_by_owner", { owner_account: owner.address, network: "testnet" });
      console.log("agents_by_owner:", safe(agents).slice(0, 800));
      tokenId = String(agents?.agents?.[0]?.token_id ?? "");
      if (!tokenId) await new Promise((r) => setTimeout(r, 15000));
    }
    if (!tokenId) throw new Error("token_id unresolved");
    saveEvidence({
      cis8004: {
        registerTx: "a4044721c6865335cb26c814cb680c392f7452f0ad3f4945bbb262024adab229",
        explorer: "https://ccdexplorer.io/testnet/transaction/a4044721c6865335cb26c814cb680c392f7452f0ad3f4945bbb262024adab229",
        contract: "<12802,0>",
        agentUri: "https://mikeykun477.github.io/tailscout-verified/agent-card.json",
        tokenId,
      },
    });
  }
  console.log("token_id:", tokenId);

  if (!ev.cis8004?.externalReferenceTx) {
    const ext = await callTool(client, "build_set_external_reference", {
      token_id: tokenId,
      external_reference: {
        contract_address: { index: 12801, subindex: 0 },
        kind: "Cis8",
        key: { namespace: "solana:mainnet", key_type: "ed25519", public_key_hex: ev.cis8.publicKeyHex },
      },
      sender: owner.address,
      network: "testnet",
    });
    console.log("build_set_external_reference:", safe(ext).slice(0, 500));
    const p = extractPayload(ext);
    const r = await submitContractUpdate({
      senderRole: "owner",
      contractIndex: p.contractIndex ?? 12802,
      contractSubindex: p.contractSubindex ?? 0,
      receiveName: p.receiveName ?? "CIS-8004.setExternalReference",
      paramHex: p.hex,
      maxEnergy: BigInt(ext.suggested_energy ?? 100000),
    });
    console.log("external ref tx type:", (r.summary as any)?.summary?.transactionType);
    saveEvidence({ cis8004: { ...loadEvidence().cis8004, externalReferenceTx: r.txHash } });
  }

  if (!loadEvidence().cis8004?.agentWalletTx) {
    const deadline = Date.now() + 3600000;
    const canon = await callTool(client, "set_agent_wallet_canonical_bytes", {
      token_id: tokenId,
      new_wallet: merchant.address,
      deadline_unix_ms: deadline,
      network: "testnet",
    });
    console.log("canonical:", safe(canon).slice(0, 500));
    const canonHex: string = canon.bytes_hex ?? canon.canonical_bytes_hex ?? canon.hex;
    if (!canonHex) throw new Error("no canonical bytes for set_agent_wallet");
    const seed = Buffer.from(merchant.signKeyHex, "hex");
    const kp = seed.length === 32 ? nacl.sign.keyPair.fromSeed(seed) : nacl.sign.keyPair.fromSecretKey(seed);
    const sig = nacl.sign.detached(Buffer.from(canonHex, "hex"), kp.secretKey);
    const built = await callTool(client, "build_set_agent_wallet", {
      token_id: tokenId,
      new_wallet: merchant.address,
      deadline_unix_ms: deadline,
      signature_hex: Buffer.from(sig).toString("hex"),
      sender: owner.address,
      network: "testnet",
    });
    console.log("build_set_agent_wallet:", safe(built).slice(0, 500));
    const p = extractPayload(built);
    const r = await submitContractUpdate({
      senderRole: "owner",
      contractIndex: p.contractIndex ?? 12802,
      contractSubindex: p.contractSubindex ?? 0,
      receiveName: p.receiveName ?? "CIS-8004.setAgentWallet",
      paramHex: p.hex,
      maxEnergy: BigInt(built.suggested_energy ?? 100000),
    });
    console.log("agent wallet tx type:", (r.summary as any)?.summary?.transactionType);
    saveEvidence({ cis8004: { ...loadEvidence().cis8004, agentWalletTx: r.txHash, agentWallet: merchant.address } });
  }

  const walletNow = await callTool(client, "get_agent_wallet", { token_id: tokenId, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("get_agent_wallet:", safe(walletNow).slice(0, 500));
  await client.close();
  console.log("WIRING DONE");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
