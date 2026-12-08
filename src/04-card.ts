/**
 * Step 4 — build the ERC-8004 Agent Card via the Agent Registry MCP server
 * and save the exact bytes to agent-card/agent-card.json (SHA-256 of these
 * bytes becomes the on-chain metadata_hash).
 */
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { connectMcp, callTool } from "./mcp.js";

const SECRETS = new URL("../.secrets/", import.meta.url).pathname;
export const AGENT_URI = "https://mikeykun477.github.io/tailscout-verified/agent-card.json";

async function main() {
  const accounts = JSON.parse(readFileSync(SECRETS + "accounts.json", "utf8"));
  const owner = accounts.find((a: any) => a.role === "owner");
  const merchant = accounts.find((a: any) => a.role === "merchant");

  const client = await connectMcp();
  const info = await callTool(client, "contract_info", { network: "testnet" });
  console.log("contract_info:", JSON.stringify(info).slice(0, 1200));
  const status = await callTool(client, "network_status", { network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("network_status:", JSON.stringify(status).slice(0, 600));

  const cardRes = await callTool(client, "build_agent_card", {
    name: "TailScout Verified",
    description:
      "Autonomous Solana long-tail token research agent made accountable on Concordium: registered in the CIS-8004 Agent Registry with a Verified by Concordium badge, sells premium research briefs over x402 (sponsored testnet CCD payments), and anchors a SHA-256 hash chain of every brief on-chain so any output can be verified after the fact. Live agent demo: https://mikeykun477.github.io/tailscout",
    agent_uri: AGENT_URI,
    owner_account: owner.address,
    agent_wallet: merchant.address,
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
  await client.close();
  console.log("build_agent_card keys:", Object.keys(cardRes ?? {}).join(", "));
  const cardJson: string = cardRes.agent_card_json ?? cardRes.card_json ?? cardRes.cardJson ?? cardRes.json;
  if (typeof cardJson !== "string") throw new Error("no card json string in response: " + JSON.stringify(cardRes).slice(0, 300));
  const expectedHash: string | undefined = cardRes.metadata_hash_hex;
  console.log("server metadata_hash_hex:", expectedHash);
  console.log("token_address:", cardRes.token_address);
  console.log("notes:", JSON.stringify(cardRes.notes).slice(0, 400));
  mkdirSync(new URL("../agent-card/", import.meta.url).pathname, { recursive: true });
  const path = new URL("../agent-card/agent-card.json", import.meta.url).pathname;
  writeFileSync(path, cardJson);
  const hash = createHash("sha256").update(cardJson).digest("hex");
  console.log("card bytes:", Buffer.byteLength(cardJson));
  console.log("card sha256:", hash);
  writeFileSync(new URL("../agent-card/card-meta.json", import.meta.url).pathname, JSON.stringify({ agentUri: AGENT_URI, sha256: hash, builtAt: new Date().toISOString(), contractInfo: info }, null, 2));
  console.log("card head:", cardJson.slice(0, 500));
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
