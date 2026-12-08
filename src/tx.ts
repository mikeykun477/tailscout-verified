/**
 * Shared helpers: load accounts, submit contract updates built by the
 * Agent Registry MCP server (hex parameter + schema), wait for finalization.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import {
  ConcordiumGRPCWebClient,
  AccountAddress,
  ContractAddress,
  ReceiveName,
  Parameter,
  CcdAmount,
  Transaction,
  buildBasicAccountSigner,
  TransactionExpiry,
  SequenceNumber,
  Energy,
} from "@concordium/web-sdk";

export const SECRETS = new URL("../.secrets/", import.meta.url).pathname;
export const EVIDENCE_PATH = new URL("../evidence.json", import.meta.url).pathname;

export interface AccountRec {
  role: string;
  address: string;
  signKeyHex: string;
  [k: string]: unknown;
}

export function loadAccounts(): AccountRec[] {
  return JSON.parse(readFileSync(SECRETS + "accounts.json", "utf8"));
}

export function accountByRole(role: string): AccountRec {
  const a = loadAccounts().find((x) => x.role === role);
  if (!a) throw new Error(`account role ${role} not found`);
  return a;
}

export function getClient(): ConcordiumGRPCWebClient {
  return new ConcordiumGRPCWebClient("https://grpc.testnet.concordium.com", 20000);
}

export function loadEvidence(): any {
  return existsSync(EVIDENCE_PATH) ? JSON.parse(readFileSync(EVIDENCE_PATH, "utf8")) : {};
}

export function saveEvidence(patch: any) {
  const ev = { ...loadEvidence(), ...patch };
  writeFileSync(EVIDENCE_PATH, JSON.stringify(ev, null, 2));
  console.log("evidence updated:", Object.keys(patch).join(", "));
}

/** Builder responses from the MCP server carry the sign-ready payload. */
export function extractPayload(res: any): { hex: string; receiveName?: string; contractIndex?: number; contractSubindex?: number } {
  const hex = res?.hex ?? res?.parameter_hex ?? res?.payload_hex ?? res?.message_hex ?? res?.parameter?.hex;
  if (!hex) throw new Error("builder response has no hex payload: " + JSON.stringify(res).slice(0, 600));
  return {
    hex,
    receiveName: res.receive_name ?? res.receiveName ?? res.entrypoint ?? res.function_name,
    contractIndex: res.contract_address?.index ?? res.contract?.index ?? res.contract_index,
    contractSubindex: res.contract_address?.subindex ?? res.contract?.subindex ?? res.contract_subindex ?? 0,
  };
}

export async function submitContractUpdate(opts: {
  senderRole: string;
  contractIndex: number;
  contractSubindex?: number;
  receiveName: string;
  paramHex: string;
  maxEnergy?: bigint;
}): Promise<{ txHash: string; summary: any }> {
  const sender = accountByRole(opts.senderRole);
  const client = getClient();
  const nonce: any = await client.getNextAccountNonce(AccountAddress.fromBase58(sender.address));
  const sequenceNumber = SequenceNumber.instanceOf(nonce.nonce)
    ? nonce.nonce
    : SequenceNumber.create(BigInt(nonce.nonce?.value ?? nonce.nonce ?? nonce));
  const tx = Transaction.updateContract(
    {
      amount: CcdAmount.zero(),
      address: ContractAddress.create(opts.contractIndex, opts.contractSubindex ?? 0),
      receiveName: ReceiveName.fromString(opts.receiveName),
      message: Parameter.fromHexString(opts.paramHex),
    },
    Energy.create(opts.maxEnergy ?? 100000n)
  ).addMetadata({
    sender: AccountAddress.fromBase58(sender.address),
    nonce: sequenceNumber,
    expiry: TransactionExpiry.fromDate(new Date(Date.now() + 360000)),
  }).build();
  const signer = buildBasicAccountSigner(sender.signKeyHex);
  const signed = await Transaction.signAndFinalize(tx as any, signer);
  const txHash = await client.sendTransaction(signed);
  console.log(`tx submitted: ${txHash.toString()}`);
  console.log(`explorer: https://ccdexplorer.io/testnet/transaction/${txHash.toString()}`);
  const summary: any = await client.waitForTransactionFinalization(txHash, 240000);
  return { txHash: txHash.toString(), summary };
}

export function summaryEvents(summary: any): any[] {
  return summary?.summary?.events ?? summary?.events ?? [];
}
