# TailScout Verified — x402 component

Sells the TailScout **premium research brief** for **1 CCD** over the
[x402](https://www.x402.org) protocol on **Concordium testnet**, using the
`exact` scheme with **V1 sponsored transactions**: the buyer signs as sender,
the self-hosted facilitator adds the sponsor signature (paying gas), submits,
and waits for finalization. There is no public facilitator for Concordium, so
this component runs its own.

**Verified agent commerce:** the seller checks the buyer's badge in the
Concordium Agent Registry (CIS-8004) before serving. Buyers without a valid,
active badge get `403 badge_required` and are never charged.

## Files

| File | Purpose |
|---|---|
| `server.ts` | Seller + in-process facilitator (Express + `@x402/express`). |
| `buy-brief.ts` | Buyer demo CLI: 402 → sign sponsored tx → retry → brief + tx hash. |
| `sample-brief.json` | Premium brief being sold (real TailScout output, SHA-256 hashed). |
| `accounts.ts` | Loads `.secrets/accounts.json` / env overrides. Never logs keys. |
| `badge.ts` | Agent Registry badge check (official REST, cached, fail-closed). |
| `canonical.ts` | Canonical-JSON SHA-256 for brief content hashing. |
| `tsconfig.json` | `npm run x402:check` typechecks this folder. |

## How the payment flow works

```
Buyer (buy-brief.ts)          Seller (server.ts)            Facilitator (in-process)      Concordium testnet
  GET /brief/premium    ───▶  badge gate (x-agent-badge?)
                              └─ invalid badge ──▶ 403 (no charge)
                              └─ no payment ─────▶ 402 + PaymentRequirements
                                                     {exact, ccd:4221…, 1000000 CCD,
                                                      payTo=merchant, extra.feePayer=sponsor}
  ◀────────────────────────── 402
  fetch nonce (gRPC), build V1 sponsored tx
  (sender=buyer, sponsor=feePayer), sign as sender
  GET /brief/premium    ───▶  badge gate (sender from payload)
    + PAYMENT-SIGNATURE       verify ──────────▶ 9 rules (version, sender, sponsor,
                                                     recipient, exact amount, asset,
                                                     expiry, sender signature, safety)
                              settle ──────────▶ add sponsor signature, submit,
                                                     wait for finalization (~10 s)
  ◀────────────────────────── 200 + brief, PAYMENT-RESPONSE header (tx hash)
```

Price: `1000000` microCCD = **1 CCD** (CCD has 6 decimals), asset `"CCD"`.
Network CAIP-2: `ccd:4221332d34e1694168c2a0c0b3fd0f27`,
node `grpc.testnet.concordium.com:20000` (TLS).
Explorer: `https://ccdexplorer.io/testnet/transaction/<hash>`.

## Endpoints

| Endpoint | Description |
|---|---|
| `GET /healthz` | Status: network, price, payTo, sponsor, facilitator configured?, badge gate on/off, brief hash. |
| `GET /brief/free` | Free teaser: title, score total, decision action, summary, brief SHA-256. |
| `GET /brief/premium` | Paid brief. Unpaid → `402` + `PAYMENT-REQUIRED` header. Invalid badge → `403`. Paid → `200` + brief + `PAYMENT-RESPONSE` header with tx hash. |
| `GET /facilitator/supported` | Self-hosted facilitator: supported kinds (incl. `extra.feePayer`). |
| `POST /facilitator/verify` | Body `{paymentPayload, paymentRequirements}` → `VerifyResponse`. |
| `POST /facilitator/settle` | Body `{paymentPayload, paymentRequirements}` → `SettleResponse`. |

## Badge gate details

- Official REST (no auth): `GET https://agent-registry-mcp.concordium.com/v1/check-badge/{id}?network=testnet`
  where `{id}` is a badge token address or a Concordium account address.
  Valid = `badge_valid: true` (single-badge form) or `summary.valid ≥ 1`
  (account form). Results cached 60 s; registry errors fail closed (403).
- The buyer is identified by, in order: `x-agent-badge` header, the sender
  inside the payment payload, or `?badge=`. A plain unpaid request with none
  of these still receives the `402` (discovery), and the badge is enforced
  before settlement — an unbadged buyer is never charged.
- Defense in depth: the resource server also re-checks the payer's badge in
  its `onBeforeVerify` hook.
- `REQUIRE_BADGE=0` disables the gate for demos before buyer registration.

## Accounts

Three distinct testnet accounts (sponsor must differ from sender and
recipient — facilitator rule 9):

| Role | Needs |
|---|---|
| `buyer` (sender) | ≥ 1 CCD testnet balance (gas is sponsored). Agent Registry badge for the gate. |
| `sponsor` (facilitator) | Testnet CCD for gas. |
| `merchant` (`payTo`) | Receives the 1 CCD. |

Accounts are read from `../.secrets/accounts.json` (project root, gitignored):

```json
[
  { "role": "buyer",    "address": "<base58>", "signKeyHex": "<hex>" },
  { "role": "sponsor",  "address": "<base58>", "signKeyHex": "<hex>" },
  { "role": "merchant", "address": "<base58>", "signKeyHex": "<hex>" }
]
```

Role aliases (`sender`, `facilitator`, `payTo`, …) and an object form are
accepted. Environment overrides: `CCD_BUYER_ADDRESS` / `CCD_BUYER_PRIVATE_KEY`,
`CCD_SPONSOR_ADDRESS` / `CCD_SPONSOR_PRIVATE_KEY` (or `CCD_FACILITATOR_*`),
`CCD_MERCHANT_ADDRESS` / `PAY_TO`, `ACCOUNTS_FILE` for a custom path.

**Without a sponsor key** the server still starts in 402-only mode: payment
requirements are well-formed (placeholder payTo/feePayer addresses), but
verify/settle return `facilitator_not_configured`. Restart the server after
`accounts.json` is created so the real facilitator activates.

## Run

```bash
npm install
npm run x402:check        # tsc --noEmit for x402/

npm run x402:server       # seller + facilitator on :4021 (PORT env to change)
# in another terminal:
npm run x402:buy          # buy the premium brief (prints tx hash + explorer link)
```

Environment: `PORT` (default `4021`), `REQUIRE_BADGE` (default `1`),
`BRIEF_URL` for the client (default `http://localhost:4021/brief/premium`),
plus the account overrides above. Client flags: `--url`, `--badge <id>`.

### Notes for this VM

- Testnet gRPC egress goes through the VM proxy: keep the proxy environment
  variables set (direct TLS to the node fails). The first gRPC call can take
  ~20–40 s while the proxy channel warms up; `buy-brief.ts` retries payload
  creation 3×.
- The buyer client caps spend at exactly 1 CCD
  (`setSpendControls` opt-in for the non-default `CCD` asset) and refuses
  pricier requirements.

## Brief integrity

`sample-brief.json` carries `sha256` = SHA-256 over the canonical JSON
(sorted keys) of the brief without the `sha256` field. The server verifies it
at startup (`/healthz` → `brief.hashValid`) and the buyer recomputes it after
purchase. The same hash is what the audit-trail component anchors on-chain.
