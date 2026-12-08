/**
 * Step 7 — audit-trail anchoring: hash the premium brief (canonical JSON,
 * SHA-256) and anchor it on Concordium testnet via a RegisterData
 * transaction from the merchant (agentWallet) account. The payload carries
 * the brief hash, the previous anchor hash (hash chain) and the registry
 * token_id, so anyone can recompute the brief hash and compare it with the
 * on-chain record.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  Transaction,
  AccountAddress,
  DataBlob,
  buildBasicAccountSigner,
  TransactionExpiry,
  SequenceNumber,
} from "@concordium/web-sdk";
import { briefContentHash } from "../x402/canonical.js";
import { accountByRole, getClient, saveEvidence, loadEvidence } from "./tx.js";

async function main() {
  const merchant = accountByRole("merchant");
  const ev = loadEvidence();
  const brief = JSON.parse(readFileSync(new URL("../x402/sample-brief.json", import.meta.url).pathname, "utf8"));
  const hash = briefContentHash(brief);
  console.log("brief:", brief.briefId);
  console.log("brief sha256:", hash);
  if (brief.sha256 && brief.sha256 !== hash) console.log("note: embedded sha256 differs, recomputed:", hash);

  const prev: string = ev.audit?.lastHash ?? "0".repeat(64);
  const payloadObj = {
    v: 1,
    agent: "tailscout-verified",
    tokenId: ev.cis8004?.tokenId ?? null,
    briefId: brief.briefId,
    sha256: hash,
    prev,
    ts: new Date().toISOString(),
  };
  const payloadBytes = Buffer.from(JSON.stringify(payloadObj), "utf8");
  console.log("payload bytes:", payloadBytes.length);
  if (payloadBytes.length > 256) throw new Error("payload exceeds 256 bytes");

  const client = getClient();
  const nonce: any = await client.getNextAccountNonce(AccountAddress.fromBase58(merchant.address));
  const sequenceNumber = SequenceNumber.instanceOf(nonce.nonce)
    ? nonce.nonce
    : SequenceNumber.create(BigInt(nonce.nonce?.value ?? nonce.nonce ?? nonce));
  const tx = Transaction.registerData({ data: new DataBlob(payloadBytes) })
    .addMetadata({
      sender: AccountAddress.fromBase58(merchant.address),
      nonce: sequenceNumber,
      expiry: TransactionExpiry.fromDate(new Date(Date.now() + 360000)),
    })
    .build();
  const signer = buildBasicAccountSigner(merchant.signKeyHex);
  const signed = await Transaction.signAndFinalize(tx as any, signer);
  const txHash = await client.sendTransaction(signed);
  console.log("anchor tx:", txHash.toString());
  console.log("explorer:", `https://ccdexplorer.io/testnet/transaction/${txHash.toString()}`);
  const summary: any = await client.waitForTransactionFinalization(txHash, 240000);
  console.log("tx type:", summary?.summary?.transactionType);
  if (summary?.summary?.transactionType === "failed") throw new Error("anchor tx failed");

  const record = {
    briefId: brief.briefId,
    sha256: hash,
    prev,
    tx: txHash.toString(),
    explorer: `https://ccdexplorer.io/testnet/transaction/${txHash.toString()}`,
    sender: merchant.address,
    payload: payloadObj,
    anchoredAt: new Date().toISOString(),
  };
  const anchors = [...(ev.audit?.anchors ?? []), record];
  saveEvidence({ audit: { anchors, lastHash: hash } });
  writeFileSync(new URL("../audit-anchors.json", import.meta.url).pathname, JSON.stringify(anchors, null, 2));
  console.log("ANCHORED");
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
