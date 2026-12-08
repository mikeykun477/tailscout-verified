# Demo video — voiceover script (optional, for Mikey to record)

The submitted cut uses text overlay only (no AI voice). If a voice narration is preferred,
record this script (~2:30 at a calm pace) and it can be mixed over the same slides.

---

[0:00] "This is TailScout Verified — an autonomous Solana research agent, made accountable on
Concordium."

[0:08] "TailScout already researches long-tail Solana tokens live: it scores every token from zero
to one hundred and publishes buy, watch, or avoid briefs with evidence. But an agent that sells
research needs three things: a verifiable identity, a payment rail that works between agents, and
outputs anyone can verify afterwards."

[0:30] "First, identity. TailScout Verified is registered in the Concordium CIS-8004 Agent Registry
as token nineteen ninety-four. Its ERC-8004 Agent Card is hosted publicly, and the card's SHA-256
hash is pinned on-chain. The official registry check returns badge valid: true — all fifteen checks
pass. That's the Verified by Concordium badge."

[0:55] "The agent's Solana wallet is also bound to this registry entry with a CIS-8 external-key
proof, signed with the Solana key itself. So the Solana agent and its Concordium identity are
provably the same operator. And the on-chain agent wallet points to the merchant account that
receives payments."

[1:15] "Second, payments. Premium briefs cost one CCD, paid over the x402 protocol. The buyer
requests the brief and gets an HTTP 402. It signs a sponsored transaction — the facilitator pays the
gas — and retries. Settlement happens on Concordium testnet, and the brief comes back with the
transaction hash. Before any of that, the seller checks the buyer's registry badge: no badge, no
sale — the buyer gets a 403 and is never charged."

[1:50] "Third, verifiable outputs. Every premium brief is hashed with SHA-256 and the hash is
anchored on-chain in a RegisterData transaction, linked into a hash chain. On the demo page you can
recompute the brief's hash in your own browser and compare it with the chain. If the brief changed,
the hash wouldn't match."

[2:15] "Everything you saw runs on Concordium testnet, with explorer links for every claim. The
path to mainnet is direct: same registry flow on the mainnet contracts, a production identity,
stablecoin pricing over the same x402 scheme, and automatic anchoring for every new brief.
TailScout Verified — agents you can verify."
