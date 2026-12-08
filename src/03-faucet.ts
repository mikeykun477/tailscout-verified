/**
 * Step 3 — faucet all accounts (20,000 test CCD each, once, only before any
 * incoming transaction) and verify balances.
 */
import { readFileSync } from "node:fs";
import { ConcordiumGRPCWebClient, AccountAddress } from "@concordium/web-sdk";

const SECRETS = new URL("../.secrets/", import.meta.url).pathname;

async function main() {
  const accounts = JSON.parse(readFileSync(SECRETS + "accounts.json", "utf8"));
  const client = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000);
  for (const a of accounts) {
    const res = await fetch(`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/${a.address}`, {
      method: "PUT",
    });
    console.log(`${a.role}: faucet status ${res.status}`);
    const body = await res.text();
    if (body) console.log("  ", body.slice(0, 200));
  }
  console.log("waiting 20s for faucet txs...");
  await new Promise((r) => setTimeout(r, 20000));
  for (const a of accounts) {
    const info: any = await client.getAccountInfo(AccountAddress.fromBase58(a.address));
    const micro = info.accountAmount?.microCcdAmount ?? info.accountAmount;
    console.log(`${a.role}: balance ${micro} microCCD (${Number(micro) / 1e6} CCD)`);
  }
}

main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
