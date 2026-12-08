# TailScout Verified

**An autonomous Solana long-tail research agent, made accountable on Concordium.**

TailScout is a live AI agent that discovers long-tail Solana tokens, scores them 0–100, and issues
`PAPER_BUY / WATCH / AVOID` research briefs ([live demo](https://mikeykun477.github.io/tailscout),
[repo](https://github.com/mikeykun477/tailscout)). TailScout Verified adds the accountability layer on
**Concordium testnet**:

1. **Verified identity** — the agent is registered in the **CIS-8004 Agent Registry** (token `1994`)
   with an ERC-8004 Agent Card whose SHA-256 is pinned on-chain, and carries a **Verified by
   Concordium badge** (`badge_valid: true` via the official registry check). Its Solana wallet is
   bound to the registry entry through a **CIS-8 external-key proof** (`solana-ed25519`), so the
   Solana-side agent and the Concordium identity are provably the same operator.
2. **Paid briefs over x402** — premium briefs are sold for **1 CCD** using the x402 `exact` scheme
   with **V1 sponsored transactions**: the buyer signs, a self-hosted facilitator pays the gas and
   settles. The seller checks the buyer's Agent Registry badge before settlement — unbadged buyers
   get `403 badge_required` and are never charged.
3. **Verifiable outputs** — every premium brief is hashed (SHA-256 over canonical JSON) and the hash
   is **anchored on-chain** in a RegisterData transaction forming a hash chain (`prev` → `h`).
   Anyone can recompute the brief hash and compare it with the on-chain record — try it in the
   browser on the [demo page](https://mikeykun477.github.io/tailscout-verified/).

Everything runs on Concordium **testnet** with test CCD from the faucet. No real funds.

## Live evidence (testnet)

| Claim | Evidence |
|---|---|
| Agent registered (CIS-8004 `<12802,0>`, token 1994) | [a4044721…229](https://ccdexplorer.io/testnet/transaction/a4044721c6865335cb26c814cb680c392f7452f0ad3f4945bbb262024adab229) |
| Agent Card hosted + hash pinned | [agent-card.json](https://mikeykun477.github.io/tailscout-verified/agent-card.json) · pin tx [9d9b3b24…dea](https://ccdexplorer.io/testnet/transaction/9d9b3b24d7e247e265f68fe99b69df682f83a451943c538a753a387766cdbdea) · SHA-256 `55c31671…b202` |
| Verified by Concordium badge | `GET https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9XhXCsp7Uph6VZsLm2?network=testnet` → `badge_valid: true` (all 15 checks true) |
| CIS-8 Solana binding (`solana:mainnet`, ed25519) | [7e4321d7…d1d](https://ccdexplorer.io/testnet/transaction/7e4321d70f58692977576014b4a60920a061a2383424b4438bef84d42d872d1d) · external-ref tx [19186c61…402](https://ccdexplorer.io/testnet/transaction/19186c617055636e046d51724bd19e63ec615f10566eeae5be71e8598b866402) |
| On-chain agentWallet = merchant | [6cd3831b…39d](https://ccdexplorer.io/testnet/transaction/6cd3831b052407d38fd5fb2fc63cc96b71a5e6cce0bc51eccf7cf260fbfcb39d) |
| x402 payment settled (1 CCD, sponsored) | [2aa669e1…8b2](https://ccdexplorer.io/testnet/transaction/2aa669e177ee820306ae63a909e4f8a171a9678d0968d153f4dd4e06ca0418b2) |
| Badge-gated payment (buyer = token 1995) | [085804f7…d5b](https://ccdexplorer.io/testnet/transaction/085804f7ac09755bf37ddd0ae8ee63487f36e12b1af987eff95c7d077d7a2d5b) · unbadged buyer → `403 badge_required`, never charged |
| Brief hash anchored (RegisterData) | [71835bc1…58f](https://ccdexplorer.io/testnet/transaction/71835bc16dcde5afceda62081419c1dd1815b113493c28c1d72c63a68e0be58f) · chain link [b239e5c3…2f4](https://ccdexplorer.io/testnet/transaction/b239e5c39f2739d04e75a29adb2762b95cd9cac9154837b4c24da5da40f4d2f4) · brief SHA-256 `ef25f012…ce6` |

Accounts (testnet): owner `3QM86gAwJyEC9WSBv15oA4QNwzzC19bqVDy5QnEUGZocB3um3z` ·
sponsor/facilitator `3nybGK1FR8YoJDXzdSm65ecRrkAdDxrEHX7hGqaQyE4WHLtQbE` ·
buyer `3xwfN78C4qPzbVWT6G9kgG9W3Sx5qTdGiGb2ak3gjbDcujszgD` ·
merchant/agentWallet `3LM3nx8mT2T3csa6Q8wXoJxLQoWHBT8RxWU7N7dEfPZajuwwus`.
Full machine-readable evidence: [`evidence.json`](evidence.json).

## How it works

```
TailScout agent (Solana) ──brief──▶ x402 seller (this repo)
                                      │  GET /brief/premium
Buyer agent ────────────────────────▶ │  badge gate (CIS-8004 check-badge)
                                      │  └─ no badge → 403, never charged
                                      │  └─ no payment → 402 + requirements
                                      │  buyer signs V1 sponsored tx
                                      │  facilitator (sponsor) settles ──▶ Concordium testnet
                                      └─ 200 + brief + PAYMENT-RESPONSE (tx hash)
Brief SHA-256 ──RegisterData──▶ on-chain hash chain (audit trail)
Agent Card ──SHA-256 pinned──▶ CIS-8004 token 1994 (+ CIS-8 Solana binding)
```

Registry integration uses the official **Agent Registry MCP server**
(`https://agent-registry-mcp.concordium.com/mcp`): `build_agent_card`, `build_cis8_canonical_bytes`,
`build_cis8_register`, `build_register`, `build_set_external_reference`, `build_set_agent_wallet`,
`build_set_agent_uri`, `build_agent_badge`, `verify_agent_card`, `check_badge`. The MCP builders
return sign-ready payloads; this repo signs and submits them with `@concordium/web-sdk`.

Identity and accounts were created headlessly: a testnet identity from the Test IDP (no document
verification on testnet), four accounts (owner, sponsor, buyer, merchant) deployed as credentials
0–3, each funded with 20,000 test CCD from the faucet.

## Run it

```bash
npm install

# 1) x402 seller + self-hosted facilitator (badge gate on by default)
npm run x402:server            # http://localhost:4021  (GET /healthz, /brief/free, /brief/premium)

# 2) buy the premium brief (402 → sign sponsored tx → settle → brief + tx hash)
npm run x402:buy

# 3) anchor the brief hash on-chain (hash chain)
npx tsx src/07-anchor.ts
```

Registry scripts (each is idempotent-ish and prints explorer links): `src/01-identity.ts`,
`src/01c-identity-submit.ts`, `src/02-accounts.ts`, `src/03-faucet.ts`, `src/04-card.ts`,
`src/05-cis8.ts`, `src/06b-register-minimal.ts`, `src/06c-continue.ts`, `src/06d-cardv2.ts`,
`src/06e-badge.ts`, `src/08-buyer-agent.ts`. Secrets live in `.secrets/` (gitignored, mode 600) and
are never printed.

Demo page: https://mikeykun477.github.io/tailscout-verified/ (live badge check + in-browser hash
recomputation). Demo video (2:46, text overlay):
https://mikeykun477.github.io/tailscout-verified/demo/tailscout-verified-demo.mp4
(optional voiceover script: [`demo/VOICEOVER-SCRIPT.md`](demo/VOICEOVER-SCRIPT.md)).

## Path to production / mainnet

- Re-register on mainnet CIS-8004 `<10082,0>` / CIS-8 `<10081,0>` with the same Agent Card flow;
  the MCP builders already take `network: "mainnet"`.
- Issue the operator identity through a production identity provider and reveal only the attributes
  the badge requires (Concordium ID selective disclosure).
- Price briefs in a Protocol-Level Token stablecoin (e.g. VCHF) via the same x402 `exact` scheme;
  keep sponsored transactions so buyers need no gas token.
- Run the facilitator as a public service with rate limits and per-agent spend caps; anchor every
  brief automatically at generation time and expose an audit API that walks the hash chain.
- Connect the live TailScout runner so each new brief is priced, anchored, and listed for sale
  without manual steps.

## Notes

- Testnet only. Briefs are paper-trading research, not financial advice.
- Built for the Concordium Trusted Agents Hackathon (Encode Club).
