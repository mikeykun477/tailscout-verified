/**
 * Step 6 — CIS-8004 Agent Registry registration: build_register with the
 * hosted Agent Card URI + SHA-256 metadata hash + CIS-8 external reference
 * (Solana binding), submit, extract token_id, then rebuild the card with the
 * token_id, re-host it, and pin the new hash via build_set_agent_uri.
 * Ends with verify_agent_card + badge build.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, loadEvidence, summaryEvents } from "./tx.js";

const AGENT_URI = "https://mikeykun477.github.io/tailscout-verified/agent-card.json";
const CIS8 = { index: 12801, subindex: 0 };
const CIS8004 = { index: 12802, subindex: 0 };

function safe(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
}

async function main() {
  const owner = accountByRole("owner");
  const merchant = accountByRole("merchant");
  const ev = loadEvidence();
  const pubHex: string = ev.cis8.publicKeyHex;
  const cardBytes = readFileSync(new URL("../agent-card.json", import.meta.url).pathname);
  const cardHash = createHash("sha256").update(cardBytes).digest("hex");
  console.log("card sha256:", cardHash);

  const client = await connectMcp();

  if (!ev.cis8004?.tokenId && !ev.cis8004?.registerTx) {
    const built = await callTool(client, "build_register", {
      agent_uri: AGENT_URI,
      metadata_hash_hex: cardHash,
      external_reference: {
        contract_address: CIS8,
        kind: "Cis8",
        key: { namespace: "solana:mainnet", key_type: "ed25519", public_key_hex: pubHex },
      },
      initial_metadata: [
        { key: "agentWallet", value_hex: Buffer.from(merchant.address).toString("hex") },
        { key: "solanaWallet", value_hex: Buffer.from(ev.cis8.solanaWallet).toString("hex") },
        { key: "x402Network", value_hex: Buffer.from("ccd:4221332d34e1694168c2a0c0b3fd0f27").toString("hex") },
      ],
      sender: owner.address,
      network: "testnet",
    });
    console.log("build_register keys:", Object.keys(built ?? {}).join(", "));
    console.log(safe(built).slice(0, 700));
    const payload = extractPayload(built);
    const { txHash, summary } = await submitContractUpdate({
      senderRole: "owner",
      contractIndex: payload.contractIndex ?? CIS8004.index,
      contractSubindex: payload.contractSubindex ?? 0,
      receiveName: payload.receiveName ?? "CIS-8004.register",
      paramHex: payload.hex,
      maxEnergy: BigInt(built.suggested_energy ?? 100000),
    });
    console.log("events:", safe(summaryEvents(summary)).slice(0, 1200));
    // token_id: query registry by owner
    const agents = await callTool(client, "agents_by_owner", { owner: owner.address, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
    console.log("agents_by_owner:", safe(agents).slice(0, 1200));
    const tokenId = String(
      agents?.agents?.[0]?.token_id ?? agents?.[0]?.token_id ?? agents?.agents?.[0]?.tokenId ?? ""
    );
    saveEvidence({
      cis8004: {
        registerTx: txHash,
        explorer: `https://ccdexplorer.io/testnet/transaction/${txHash}`,
        contract: `<${CIS8004.index},0>`,
        agentUri: AGENT_URI,
        metadataHash: cardHash,
        tokenId: tokenId || undefined,
        agentsByOwner: agents,
      },
    });
    if (!tokenId) throw new Error("registered but token_id not resolved yet — re-run to continue");
  }

  const tokenId: string =
    loadEvidence().cis8004.tokenId ??
    (await (async () => {
      const agents = await callTool(client, "agents_by_owner", { owner_account: owner.address, network: "testnet" });
      console.log("agents_by_owner:", safe(agents).slice(0, 1500));
      const tid = String(agents?.agents?.[0]?.token_id ?? agents?.[0]?.token_id ?? agents?.agents?.[0]?.tokenId ?? "");
      if (!tid) throw new Error("token_id still unresolved: " + safe(agents).slice(0, 400));
      saveEvidence({ cis8004: { ...loadEvidence().cis8004, tokenId: tid, agentsByOwner: agents } });
      return tid;
    })());
  console.log("token_id:", tokenId);

  // Rebuild card with token_id, re-host, pin new hash
  const cardRes = await callTool(client, "build_agent_card", {
    name: "TailScout Verified",
    description:
      "Autonomous Solana long-tail token research agent made accountable on Concordium: registered in the CIS-8004 Agent Registry with a Verified by Concordium badge, sells premium research briefs over x402 (sponsored testnet CCD payments), and anchors a SHA-256 hash chain of every brief on-chain so any output can be verified after the fact. Live agent demo: https://mikeykun477.github.io/tailscout",
    agent_uri: AGENT_URI,
    owner_account: owner.address,
    agent_wallet: merchant.address,
    token_id: tokenId,
    version: "1.0.0",
    skills: [
      {
        id: "long-tail-research",
        name: "Solana long-tail token research",
        description:
          "Discovers long-tail Solana tokens, scores them 0-100 on liquidity, holder distribution and momentum, and issues PAPER_BUY / WATCH / AVOID briefs with evidence.",
        tags: ["solana", "research", "token-analysis", "risk-scoring"],
      },
      {
        id: "premium-brief-x402",
        name: "Premium research brief (x402)",
        description:
          "Full per-token research brief delivered after an x402 payment in testnet CCD; the brief hash is anchored on Concordium for verifiability.",
        tags: ["x402", "payments", "research-brief"],
      },
    ],
    network: "testnet",
  });
  const newCard: string = cardRes.agent_card_json;
  const newHash: string = cardRes.metadata_hash_hex;
  writeFileSync(new URL("../agent-card.json", import.meta.url).pathname, newCard);
  writeFileSync(new URL("../agent-card/agent-card.json", import.meta.url).pathname, newCard);
  console.log("new card sha256:", newHash, "token_address:", cardRes.token_address);
  saveEvidence({ cis8004: { ...loadEvidence().cis8004, cardV2Hash: newHash, tokenAddress: cardRes.token_address } });
  console.log("CARD V2 WRITTEN — push to GitHub Pages, then run step 6b");
  await client.close();
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
