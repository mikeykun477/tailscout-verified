# Submission draft — Concordium Trusted Agents Hackathon (Encode Club)

**Project:** TailScout Verified
**Deadline:** 9 Dec 2026 23:59 UTC (10 Dec 06:59 WIB)

## 1. Description

TailScout is a live autonomous agent that researches long-tail Solana tokens: it discovers pools,
scores each token 0–100 across liquidity, volume trend, momentum, pool age, breadth and balance, and
publishes `PAPER_BUY / WATCH / AVOID` briefs with evidence (live demo:
https://mikeykun477.github.io/tailscout).

The problem: an autonomous agent that sells research is only as trustworthy as its identity, its
payment rail, and the verifiability of its outputs. TailScout Verified makes the agent accountable
on Concordium testnet in three ways:

1. **Verified identity (Agent Registry + badge + CIS-8).** The agent is registered in the CIS-8004
   Agent Registry as token **1994** with an ERC-8004 Agent Card hosted at
   https://mikeykun477.github.io/tailscout-verified/agent-card.json; the card's SHA-256 is pinned
   on-chain and the official registry check returns `badge_valid: true` (Verified by Concordium
   badge). The agent's Solana wallet (`BA294F…p4x`) is bound to the registry entry with a CIS-8
   external-key proof (`solana-ed25519` over the canonical bytes), so the Solana agent and its
   Concordium identity are provably controlled by the same operator. The on-chain `agentWallet` is
   set to the merchant account that receives payments. All registry payloads were built with the
   official **Agent Registry MCP server** and signed/submitted with the Concordium web SDK.

2. **x402 payments with sponsored transactions.** Premium briefs cost **1 CCD**. The seller is an
   x402 resource server (`exact` scheme, network `ccd:4221332d34e1694168c2a0c0b3fd0f27`) with a
   self-hosted facilitator: the buyer signs a V1 sponsored transaction, the facilitator (sponsor)
   pays the gas and settles, and the brief is returned with the settlement tx hash. Before
   settlement the seller verifies the buyer's Agent Registry badge — unbadged buyers receive
   `403 badge_required` and are never charged. A real testnet payment settled:
   https://ccdexplorer.io/testnet/transaction/2aa669e177ee820306ae63a909e4f8a171a9678d0968d153f4dd4e06ca0418b2

3. **On-chain audit trail.** Every premium brief is hashed with SHA-256 over canonical JSON and the
   hash is anchored in a RegisterData transaction as a hash chain (each anchor carries the previous
   hash). The TROLL brief (`ef25f012…ce6`) is anchored at
   https://ccdexplorer.io/testnet/transaction/71835bc16dcde5afceda62081419c1dd1815b113493c28c1d72c63a68e0be58f
   and anyone can recompute the hash in the browser on the demo page and compare it with the chain.

Concordium components used: Agent Registry (CIS-8004) + Verified by Concordium badge, Agent
Registry MCP server, CIS-8 external-key binding, x402 payments, sponsored transactions, testnet
identity issuance. Everything runs on testnet; identity and accounts were created headlessly
(Test IDP identity, four credential accounts, faucet-funded).

## 2. Public repo

https://github.com/mikeykun477/tailscout-verified

Demo page: https://mikeykun477.github.io/tailscout-verified/
Agent Card: https://mikeykun477.github.io/tailscout-verified/agent-card.json
Underlying agent: https://github.com/mikeykun477/tailscout · https://mikeykun477.github.io/tailscout

## 3. Demo video (≤3 min)

https://mikeykun477.github.io/tailscout-verified/demo/tailscout-verified-demo.mp4 (2:46, screen
slides + text overlay, no AI voice; optional voiceover script in `demo/VOICEOVER-SCRIPT.md`)

Script outline: (0:00) problem — agents need identity, payments, verifiable outputs; (0:20) live
TailScout brief; (0:40) registry token 1994 + badge check `badge_valid: true`; (1:10) x402 flow —
402 → sponsored signature → settle → brief + tx hash; (1:50) audit anchor — recompute the brief
hash in the browser, compare with the on-chain RegisterData payload; (2:30) mainnet path.

## 4. CCDExplorer links (testnet)

- CIS-8 Solana binding: https://ccdexplorer.io/testnet/transaction/7e4321d70f58692977576014b4a60920a061a2383424b4438bef84d42d872d1d
- CIS-8004 registration (token 1994): https://ccdexplorer.io/testnet/transaction/a4044721c6865335cb26c814cb680c392f7452f0ad3f4945bbb262024adab229
- External reference: https://ccdexplorer.io/testnet/transaction/19186c617055636e046d51724bd19e63ec615f10566eeae5be71e8598b866402
- Agent wallet set: https://ccdexplorer.io/testnet/transaction/6cd3831b052407d38fd5fb2fc63cc96b71a5e6cce0bc51eccf7cf260fbfcb39d
- Card hash pinned: https://ccdexplorer.io/testnet/transaction/9d9b3b24d7e247e265f68fe99b69df682f83a451943c538a753a387766cdbdea
- x402 payment (1 CCD, sponsored): https://ccdexplorer.io/testnet/transaction/2aa669e177ee820306ae63a909e4f8a171a9678d0968d153f4dd4e06ca0418b2
- Badge-gated payment (buyer agent token 1995; unbadged buyer receives 403 and is never charged): https://ccdexplorer.io/testnet/transaction/085804f7ac09755bf37ddd0ae8ee63487f36e12b1af987eff95c7d077d7a2d5b
- Audit anchor (RegisterData): https://ccdexplorer.io/testnet/transaction/71835bc16dcde5afceda62081419c1dd1815b113493c28c1d72c63a68e0be58f
- Audit anchor chain link: https://ccdexplorer.io/testnet/transaction/b239e5c39f2739d04e75a29adb2762b95cd9cac9154837b4c24da5da40f4d2f4
- Registry contracts: CIS-8004 https://ccdexplorer.io/testnet/contract/12802/0 · CIS-8 https://ccdexplorer.io/testnet/contract/12801/0
- Owner account: https://ccdexplorer.io/testnet/account/3QM86gAwJyEC9WSBv15oA4QNwzzC19bqVDy5QnEUGZocB3um3z

## 5. Path to production / mainnet

1. Re-register the same Agent Card on mainnet CIS-8004 `<10082,0>` / CIS-8 `<10081,0>` (the MCP
   builders already accept `network: "mainnet"`); issue the operator identity via a production
   identity provider with selective attribute disclosure.
2. Price briefs in a Protocol-Level Token stablecoin (e.g. VCHF) over the same x402 `exact` scheme,
   keeping sponsored transactions so buyers never need a gas token.
3. Operate the facilitator publicly with rate limits, per-agent spend caps and badge-gated access;
   anchor every brief at generation time and serve an audit API that walks the hash chain.
4. Wire the live TailScout runner to the seller so new briefs are priced, anchored and listed
   automatically; add subscription tiers and per-brief micropayments for other agents (agent-to-agent
   commerce where both sides are badge-verified).
5. Apply for the Concordium Grants Program to fund the mainnet launch and third-party audit of the
   facilitator.

## Steps for Mikey (submission)

1. Create an Encode Club account (encodeclub.com) and apply on the Concordium Trusted Agents
   programme page; create the project page for "TailScout Verified".
2. Paste the description above; add repo link, video link, CCDExplorer links, mainnet path.
3. Submit from the project page before 9 Dec 2026 23:59 UTC.
4. (Optional) Record voiceover from the prepared script if voice narration is preferred over the
   text-overlay cut.
