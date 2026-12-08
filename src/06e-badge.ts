/**
 * Step 6e — badge card: write the badge-refreshed card bytes from
 * build_agent_badge, re-host (push), pin the new hash, then verify with
 * check_badge (id = token address) and the public REST endpoint.
 * Run twice: first writes card, push, then --pin.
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
  const ev = loadEvidence();
  const tokenId: string = ev.cis8004.tokenId;
  const tokenAddress: string = ev.cis8004.tokenAddress;

  if (!PIN) {
    const badgeCard: string = ev.badge.build.agent_card_json;
    if (!badgeCard) throw new Error("no badge card in evidence");
    writeFileSync(new URL("../agent-card.json", import.meta.url).pathname, badgeCard);
    writeFileSync(new URL("../agent-card/agent-card.json", import.meta.url).pathname, badgeCard);
    const hash = createHash("sha256").update(badgeCard).digest("hex");
    console.log("badge card sha256:", hash);
    console.log("badge action:", ev.badge.build.action, "badge_before:", ev.badge.build.badge_before);
    saveEvidence({ badge: { ...ev.badge, cardHash: hash } });
    console.log("BADGE CARD WRITTEN — push, wait for Pages, re-run with --pin");
    return;
  }

  const local = readFileSync(new URL("../agent-card.json", import.meta.url).pathname);
  const localHash = createHash("sha256").update(local).digest("hex");
  const live = Buffer.from(await (await fetch(AGENT_URI)).arrayBuffer());
  const liveHash = createHash("sha256").update(live).digest("hex");
  console.log("local:", localHash, "\nlive: ", liveHash);
  if (localHash !== liveHash) throw new Error("live badge card differs — Pages pending");

  const client = await connectMcp();
  if (localHash === loadEvidence().cis8004.metadataHash) {
    console.log("hash already pinned on-chain — skipping re-pin");
  } else {
  const built = await callTool(client, "build_set_agent_uri", {
    token_id: tokenId,
    agent_uri: AGENT_URI,
    metadata_hash_hex: localHash,
    sender: owner.address,
    network: "testnet",
  });
  const p = extractPayload(built);
  const r = await submitContractUpdate({
    senderRole: "owner",
    contractIndex: p.contractIndex ?? 12802,
    contractSubindex: p.contractSubindex ?? 0,
    receiveName: p.receiveName ?? "CIS-8004.setAgentURI",
    paramHex: p.hex,
    maxEnergy: BigInt(built.suggested_energy ?? 100000),
  });
  console.log("badge pin tx type:", (r.summary as any)?.summary?.transactionType);
  saveEvidence({ badge: { ...loadEvidence().badge, pinTx: r.txHash } });
  }

  const verify = await callTool(client, "verify_agent_card", { token_id: tokenId, network: "testnet" });
  console.log("verify_agent_card:", safe(verify).slice(0, 700));
  const check = await callTool(client, "check_badge", { id: tokenAddress, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("check_badge(tokenAddress):", safe(check).slice(0, 900));
  const acct = await callTool(client, "check_account_badges", { owner_account: owner.address, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("check_account_badges:", safe(acct).slice(0, 900));
  const badgeJson = await callTool(client, "get_badge_json", { id: tokenAddress, network: "testnet" }).catch((e: any) => ({ error: String(e) }));
  console.log("get_badge_json:", safe(badgeJson).slice(0, 700));
  await client.close();

  const rest = await fetch(`https://agent-registry-mcp.concordium.com/v1/check-badge/${tokenAddress}?network=testnet`).then((x) => x.text()).catch((e) => String(e));
  console.log("REST check-badge:", String(rest).slice(0, 700));
  saveEvidence({ badge: { ...loadEvidence().badge, verify, check, accountBadges: acct, badgeJson, restCheck: String(rest).slice(0, 2000) } });
  console.log("BADGE PINNED + CHECKED");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
