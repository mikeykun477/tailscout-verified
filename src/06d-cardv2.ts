/**
 * Step 6d — card v2 with token_id: rebuild card, write files (push to
 * GitHub Pages), then pin the new hash on-chain via build_set_agent_uri,
 * verify_agent_card, and build/check the Verified by Concordium badge.
 * Run twice: first without --pin (writes card), push, then with --pin.
 */
import { writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { connectMcp, callTool } from "./mcp.js";
import { accountByRole, extractPayload, submitContractUpdate, saveEvidence, loadEvidence } from "./tx.js";

const AGENT_URI = "https://mikeykun477.github.io/tailscout-verified/agent-card.json";
const PIN = process.argv.includes("--pin");

function safe(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "";
}

async function main() {
  const owner = accountByRole("owner");
  const merchant = accountByRole("merchant");
  const ev = loadEvidence();
  const tokenId: string = ev.cis8004.tokenId;
  const client = await connectMcp();

  if (!PIN) {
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
    writeFileSync(new URL("../agent-card.json", import.meta.url).pathname, cardRes.agent_card_json);
    writeFileSync(new URL("../agent-card/agent-card.json", import.meta.url).pathname, cardRes.agent_card_json);
    console.log("card v2 sha256:", cardRes.metadata_hash_hex);
    console.log("token_address:", cardRes.token_address);
    saveEvidence({ cis8004: { ...loadEvidence().cis8004, cardV2Hash: cardRes.metadata_hash_hex, tokenAddress: cardRes.token_address } });
    await client.close();
    console.log("CARD V2 WRITTEN — push, wait for Pages, re-run with --pin");
    return;
  }

  // --pin: ensure live bytes match, then set_agent_uri
  const local = readFileSync(new URL("../agent-card.json", import.meta.url).pathname);
  const localHash = createHash("sha256").update(local).digest("hex");
  const live = Buffer.from(await (await fetch(AGENT_URI)).arrayBuffer());
  const liveHash = createHash("sha256").update(live).digest("hex");
  console.log("local hash:", localHash);
  console.log("live hash: ", liveHash);
  if (localHash !== liveHash) throw new Error("live card bytes differ — Pages not updated yet");

  const built = await callTool(client, "build_set_agent_uri", {
    token_id: tokenId,
    agent_uri: AGENT_URI,
    metadata_hash_hex: localHash,
    sender: owner.address,
    network: "testnet",
  });
  console.log("build_set_agent_uri:", safe(built).slice(0, 400));
  const p = extractPayload(built);
  const r = await submitContractUpdate({
    senderRole: "owner",
    contractIndex: p.contractIndex ?? 12802,
    contractSubindex: p.contractSubindex ?? 0,
    receiveName: p.receiveName ?? "CIS-8004.setAgentUri",
    paramHex: p.hex,
    maxEnergy: BigInt(built.suggested_energy ?? 100000),
  });
  console.log("set_agent_uri tx type:", (r.summary as any)?.summary?.transactionType);
  saveEvidence({ cis8004: { ...loadEvidence().cis8004, setAgentUriTx: r.txHash, metadataHash: localHash } });

  const verify = await callTool(client, "verify_agent_card", { token_id: tokenId, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("verify_agent_card:", safe(verify).slice(0, 1000));

  const badge = await callTool(client, "build_agent_badge", {
    card_url: AGENT_URI,
    owner_account: owner.address,
    token_id: tokenId,
    agent_wallet: merchant.address,
    network: "testnet",
  }).catch((e: any) => ({ error: String(e) }));
  console.log("build_agent_badge:", safe(badge).slice(0, 1500));
  saveEvidence({ badge: { verify, build: badge } });

  const check = await callTool(client, "check_badge", { token_id: tokenId, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("check_badge:", safe(check).slice(0, 1000));
  const acctBadges = await callTool(client, "check_account_badges", { account: owner.address, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("check_account_badges:", safe(acctBadges).slice(0, 1000));
  saveEvidence({ badge: { ...loadEvidence().badge, check, accountBadges: acctBadges } });
  await client.close();
  console.log("PIN + BADGE DONE");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
