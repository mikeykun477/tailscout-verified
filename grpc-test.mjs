import { ConcordiumGRPCWebClient } from "@concordium/web-sdk";
const client = new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000);
console.log("calling getCryptographicParameters...");
const t = Date.now();
const cp = await client.getCryptographicParameters();
console.log("ok in", Date.now()-t, "ms; keys:", Object.keys(cp).slice(0,5));
const cs = await client.getConsensusStatus();
console.log("consensus:", JSON.stringify(cs).slice(0,200));
