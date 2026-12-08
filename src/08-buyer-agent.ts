/**
 * Step 8 — register the buyer account as a second agent so the x402 badge
 * gate can be demonstrated end-to-end (badged buyer pays; unbadged is 403).
 * Flow: card v1 -> host -> register -> card v2 -> host -> pin -> badge check.
 * Run in phases: (default) card+register+cardv2 write; --pin after push.
 */
import { writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, loadEvidence } from "./tx.js";

const BUYER_URI = "https://mikeykun477.github.io/tailscout-verified/buyer-card.json";
const PIN = process.argv.includes("--pin");

function safe(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "";
}

const CARD_ARGS = {
  name: "TailScout Brief Consumer",
  description:
    "Demo consumer agent that buys TailScout Verified premium research briefs over x402 on Concordium testnet. Registered in the CIS-8004 Agent Registry so the seller's badge gate can verify it before settlement.",
  agent_uri: BUYER_URI,
  version: "1.0.0",
  skills: [
    {
      id: "brief-consumer",
      name: "Research brief consumer",
      description: "Purchases premium Solana long-tail research briefs via x402 sponsored CCD payments.",
      tags: ["x402", "consumer", "research"],
    },
  ],
  network: "testnet",
};

async function main() {
  const buyer = accountByRole("buyer");
  const client = await connectMcp();
  const ev = loadEvidence();

  if (!PIN) {
    let tokenId: string = ev.buyerAgent?.tokenId ?? "";
    if (!tokenId) {
      const cardRes = await callTool(client, "build_agent_card", {
        ...CARD_ARGS,
        owner_account: buyer.address,
        agent_wallet: buyer.address,
      });
      writeFileSync(new URL("../buyer-card.json", import.meta.url).pathname, cardRes.agent_card_json);
      console.log("buyer card v1 sha256:", cardRes.metadata_hash_hex);
      console.log("NOTE: buyer-card.json must be pushed before register hash pinning matters; registering now with hash, card served after push.");
      const built = await callTool(client, "build_register", {
        agent_uri: BUYER_URI,
        metadata_hash_hex: cardRes.metadata_hash_hex,
        sender: buyer.address,
        network: "testnet",
      });
      const p = extractPayload(built);
      const r = await submitContractUpdate({
        senderRole: "buyer",
        contractIndex: p.contractIndex ?? 12802,
        contractSubindex: p.contractSubindex ?? 0,
        receiveName: p.receiveName ?? "CIS-8004.register",
        paramHex: p.hex,
        maxEnergy: BigInt(built.suggested_energy ?? 100000),
      });
      console.log("buyer register tx type:", (r.summary as any)?.summary?.transactionType);
      for (let i = 0; i < 8 && !tokenId; i++) {
        const agents = await callTool(client, "agents_by_owner", { owner_account: buyer.address, network: "testnet" });
        tokenId = String(agents?.agents?.[0]?.token_id ?? "");
        if (!tokenId) await new Promise((res) => setTimeout(res, 15000));
      }
      if (!tokenId) throw new Error("buyer token_id unresolved");
      saveEvidence({ buyerAgent: { registerTx: r.txHash, tokenId, agentUri: BUYER_URI } });
    }
    console.log("buyer token_id:", tokenId);
    const card2 = await callTool(client, "build_agent_card", {
      ...CARD_ARGS,
      owner_account: buyer.address,
      agent_wallet: buyer.address,
      token_id: tokenId,
    });
    writeFileSync(new URL("../buyer-card.json", import.meta.url).pathname, card2.agent_card_json);
    console.log("buyer card v2 sha256:", card2.metadata_hash_hex, "token_address:", card2.token_address);
    saveEvidence({ buyerAgent: { ...loadEvidence().buyerAgent, cardV2Hash: card2.metadata_hash_hex, tokenAddress: card2.token_address } });
    await client.close();
    console.log("BUYER CARD V2 WRITTEN — push, then --pin");
    return;
  }

  const local = readFileSync(new URL("../buyer-card.json", import.meta.url).pathname);
  const localHash = createHash("sha256").update(local).digest("hex");
  const live = Buffer.from(await (await fetch(BUYER_URI)).arrayBuffer());
  const liveHash = createHash("sha256").update(live).digest("hex");
  console.log("local:", localHash, "\nlive: ", liveHash);
  if (localHash !== liveHash) throw new Error("live buyer card differs — Pages pending");
  const tokenId: string = loadEvidence().buyerAgent.tokenId;
  const built = await callTool(client, "build_set_agent_uri", {
    token_id: tokenId,
    agent_uri: BUYER_URI,
    metadata_hash_hex: localHash,
    sender: buyer.address,
    network: "testnet",
  });
  const p = extractPayload(built);
  const r = await submitContractUpdate({
    senderRole: "buyer",
    contractIndex: p.contractIndex ?? 12802,
    contractSubindex: p.contractSubindex ?? 0,
    receiveName: p.receiveName ?? "CIS-8004.setAgentURI",
    paramHex: p.hex,
    maxEnergy: BigInt(built.suggested_energy ?? 100000),
  });
  console.log("buyer pin tx type:", (r.summary as any)?.summary?.transactionType);
  const check = await callTool(client, "check_badge", { id: loadEvidence().buyerAgent.tokenAddress, network: "testnet" });
  console.log("buyer check_badge:", safe(check).slice(0, 900));
  const acct = await callTool(client, "check_account_badges", { owner_account: buyer.address, network: "testnet" });
  console.log("buyer account badges summary:", safe(acct?.summary));
  saveEvidence({ buyerAgent: { ...loadEvidence().buyerAgent, pinTx: r.txHash, badgeCheck: check, accountBadges: acct } });
  await client.close();
  console.log("BUYER AGENT BADGED");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
