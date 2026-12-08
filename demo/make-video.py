#!/usr/bin/env python3
"""Build the ≤3 min demo video from PIL slides + real terminal outputs."""
import json, subprocess, os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "frames")
os.makedirs(OUT, exist_ok=True)
W, H = 1920, 1080
BG = (11, 15, 20)
FG = (230, 237, 243)
MUTED = (159, 179, 200)
GREEN = (74, 222, 128)
BLUE = (88, 166, 255)
CARD = (17, 25, 39)

def font(size, bold=False, mono=False):
    paths = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf" if mono and bold else
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf" if mono else
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for p in paths:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def slide(name, title, lines, accent=BLUE):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 10], fill=accent)
    d.text((90, 70), title, font=font(54, bold=True), fill=FG)
    y = 180
    for kind, text in lines:
        if kind == "h":
            d.text((90, y), text, font=font(36, bold=True), fill=accent); y += 56
        elif kind == "m":
            d.text((90, y), text, font=font(27, mono=True), fill=FG); y += 40
        elif kind == "g":
            d.text((90, y), text, font=font(30, bold=True), fill=GREEN); y += 48
        elif kind == "s":
            d.text((90, y), text, font=font(26), fill=MUTED); y += 40
        else:
            d.text((90, y), text, font=font(32), fill=FG); y += 50
    d.text((90, H - 60), "TailScout Verified · Concordium testnet · github.com/mikeykun477/tailscout-verified", font=font(22), fill=MUTED)
    p = os.path.join(OUT, name)
    img.save(p)
    return p

ev = json.load(open(os.path.join(os.path.dirname(__file__), "..", "evidence.json")))
gated = ev.get("x402", {}).get("gatedPaymentTx", "")
frames = []
frames.append((slide("01.png", "TailScout Verified", [
    ("", "An autonomous Solana research agent,"),
    ("", "made accountable on Concordium."),
    ("s", "CIS-8004 Agent Registry · Verified by Concordium badge"),
    ("s", "x402 sponsored payments · on-chain audit trail"),
    ("s", "Concordium Trusted Agents Hackathon — testnet demo"),
]), 8))
frames.append((slide("02.png", "The problem", [
    ("", "Agents that sell research need three things:"),
    ("h", "1 · A verifiable identity"),
    ("h", "2 · A payment rail that works agent-to-agent"),
    ("h", "3 · Outputs anyone can verify after the fact"),
    ("s", "TailScout already researches long-tail Solana tokens live"),
    ("s", "(score 0–100 → PAPER_BUY / WATCH / AVOID briefs)."),
    ("s", "TailScout Verified adds the accountability layer on Concordium."),
]), 14))
frames.append((slide("03.png", "1 · Verified identity — CIS-8004 token 1994", [
    ("m", "Agent Card: mikeykun477.github.io/tailscout-verified/agent-card.json"),
    ("m", "SHA-256 pinned on-chain: 55c31671…b202"),
    ("m", "GET /v1/check-badge/JyP9XhXCsp7Uph6VZsLm2?network=testnet"),
    ("g", '"badge_valid": true   (15/15 checks true)'),
    ("m", "hash_matches_on_chain: true · status_active: true"),
    ("m", "owner_matches: true · contracts_match: true"),
    ("s", "Registration tx a4044721…229 · pin tx 9d9b3b24…dea"),
]), 18))
frames.append((slide("04.png", "Solana binding — CIS-8 external-key proof", [
    ("", "The Solana agent and its Concordium identity"),
    ("", "are provably the same operator:"),
    ("m", "namespace: solana:mainnet · key_type: ed25519"),
    ("m", "proof: solana-ed25519 over canonical bytes"),
    ("m", "wallet: BA294FXRmLAGHfyr287TTkgVSdu4pM4o4NGBNAAmhp4x"),
    ("s", "CIS-8 tx 7e4321d7…d1d · external-ref tx 19186c61…402"),
    ("s", "agentWallet (payTo) set on-chain: 6cd3831b…39d"),
]), 14))
frames.append((slide("05.png", "2 · x402 payments — sponsored, badge-gated", [
    ("m", "GET /brief/premium            → 402 Payment Required"),
    ("m", "buyer signs V1 sponsored tx   (sender = buyer)"),
    ("m", "facilitator adds sponsor sig  (gas paid by sponsor)"),
    ("m", "settle → 200 + brief + PAYMENT-RESPONSE (tx hash)"),
    ("g", "No badge → 403 badge_required, never charged"),
    ("s", "Price 1 CCD · exact scheme · ccd:4221332d…0f27"),
    ("s", "Self-hosted facilitator (no public one for Concordium)"),
]), 16))
frames.append((slide("06.png", "Live purchase — terminal", [
    ("m", "[buy] GET http://localhost:4021/brief/premium"),
    ("m", "[buy] step 1 -> HTTP 402"),
    ("m", "[buy] payment required: 1 CCD, payTo=3LM3nx…wwus,"),
    ("m", "      feePayer=3nybGK…LtQbE (sponsor)"),
    ("m", "[buy] building + sender-signing V1 sponsored tx…"),
    ("m", "[buy] step 2 -> HTTP 200"),
    ("g", "[buy] settled: success=true"),
    ("m", "[buy] tx: 2aa669e177ee8203…a0418b2"),
    ("m", "[buy] brief sha256 match=true"),
]), 20))
gated_lines = [
    ("", "With the badge gate ON (REQUIRE_BADGE=1):"),
    ("m", "unbadged buyer  → 403 badge_required (no charge)"),
    ("m", "badged buyer    → 402 → settle → 200 + brief"),
    ("s", "Buyer agent registered as CIS-8004 token 1995"),
]
if gated:
    gated_lines.append(("m", f"gated payment tx: {gated[:16]}…{gated[-6:]}"))
frames.append((slide("07.png", "Badge gate — verified commerce only", gated_lines), 14))
frames.append((slide("08.png", "3 · Audit trail — hash chain on-chain", [
    ("m", "brief SHA-256 (canonical JSON):"),
    ("m", "ef25f012905095ffd918b59d5f32f647c22495f8439e…"),
    ("m", "RegisterData anchor tx: 71835bc1…e58f"),
    ("m", 'payload: {"v":1,"a":"tailscout-verified","t":1994,'),
    ("m", '          "b":"tailscout-2026-12-02-troll","h":…,"p":…}'),
    ("g", "Recompute the hash in your browser on the demo page"),
    ("s", "mikeykun477.github.io/tailscout-verified"),
]), 18))
frames.append((slide("09.png", "Evidence — all on Concordium testnet", [
    ("m", "CIS-8 binding        7e4321d7…d1d"),
    ("m", "CIS-8004 register    a4044721…229  (token 1994)"),
    ("m", "External reference   19186c61…402"),
    ("m", "Agent wallet set     6cd3831b…39d"),
    ("m", "Card hash pinned     9d9b3b24…dea"),
    ("m", "x402 payment         2aa669e1…8b2  (1 CCD sponsored)"),
    ("m", "Audit anchor         71835bc1…58f  (RegisterData)"),
    ("s", "ccdexplorer.io/testnet — links in README + evidence.json"),
]), 16))
frames.append((slide("10.png", "Path to mainnet", [
    ("h", "Mainnet CIS-8004 <10082,0> · CIS-8 <10081,0>"),
    ("", "Production identity with selective disclosure"),
    ("", "PLT stablecoin pricing (e.g. VCHF) over x402"),
    ("", "Public facilitator + per-agent spend caps"),
    ("", "Auto-anchor every brief at generation time"),
    ("g", "TailScout Verified — agents you can verify."),
]), 14))

concat = os.path.join(OUT, "concat.txt")
with open(concat, "w") as f:
    for path, dur in frames:
        f.write(f"file '{path}'\nduration {dur}\n")
    f.write(f"file '{frames[-1][0]}'\n")
total = sum(d for _, d in frames)
print("total seconds:", total)
out_mp4 = os.path.join(os.path.dirname(__file__), "tailscout-verified-demo.mp4")
subprocess.run([
    "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", concat,
    "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium",
    "-crf", "20", "-movflags", "+faststart", out_mp4,
], check=True)
print("wrote", out_mp4)
