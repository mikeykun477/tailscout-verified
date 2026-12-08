# TailScout Verified — Concordium Trusted Agents Hackathon

## Milestone 1: Kelayakan (8 Des 2026, ~07:15 WIB)

Sumber: halaman resmi Encode Club + artikel Concordium (dibaca 8 Des 2026).

- **Checkpoint 1 (22 Nov) bukan syarat gugur yang dinyatakan.** Bagian "Requirements" resmi hanya memuat 3 syarat:
  1. Proyek jalan di Concordium **testnet** (test CCD gratis dari faucet).
  2. Memakai ≥1 komponen Concordium secara bermakna (Concordium ID/Verify and Access, Agent Registry + badge, x402, PLT, sponsored transactions, atau Agent Registry MCP server).
  3. Submit dari project page sebelum **Rabu 9 Des 23:59 UTC**.
  Checkpoint 1 tercantum sebagai tanggal kunci ("create your project, add your team and share your idea"), bukan sebagai syarat eligibilitas final. Tidak ada kalimat "miss checkpoint = ineligible" di halaman resmi maupun artikel Concordium.
- **Akun Encode Club wajib**: "To take part, create an Encode Club account and apply on the programme page" (artikel Concordium). Submit dilakukan "from your project page" — jadi Mikey perlu akun Encode Club + project page sebelum deadline. Ini langkah Mikey (kami tidak membuat akun atas namanya tanpa persetujuan).
- **Format submission persis** (5 item): deskripsi (apa yang dibangun, cara kerja, komponen Concordium yang dipakai); repo publik; video demo ≤3 menit; link CCDExplorer (agent/kontrak/tx); path to production (rute ke mainnet).
- **Penjurian**: depth of integration, credible path to production, it works (demo end-to-end), usefulness. Bukan jumlah tx.
- **Hadiah**: 3 × 1M CCD + eligibilitas 75M CCD Grants Program.
- Risiko residual: platform Encode "locks at the deadline" — project page harus dibuat & submission diisi sebelum 9 Des 23:59 UTC; tidak ada bukti checkpoint mengunci project page untuk pendaftar baru. Mitigasi: buat project page sedini mungkin (langkah Mikey hari ini).

**Verdict: LAYAK dibangun.** Target siap submit sebelum 10 Des 04:00 WIB (deadline 06:59 WIB).

## Konsep

TailScout (agent riset long-tail Solana, live: github.com/mikeykun477/tailscout, demo mikeykun477.github.io/tailscout) dibuat accountable di Concordium testnet:

1. **Agent Registry (CIS-8004)**: registrasi agent → NFT agent + Agent Card JSON (ERC-8004/A2A format) ter-host publik, SHA-256 card tercatat on-chain (`metadata_hash`). Link alamat Solana agent via CIS-8 bila skema Solana didukung; bila tidak, link alamat EVM burn #1 sebagai external reference + sebutkan alamat Solana di Agent Card services.
2. **x402 payments**: endpoint brief premium — klien/agent lain membayar per brief via x402 Concordium (sponsored V1 tx; facilitator membayar gas). Bukti: tx pembayaran testnet + link explorer.
3. **Audit trail**: hash SHA-256 tiap brief (dan keputusan PAPER_BUY/WATCH/AVOID) di-anchor on-chain testnet (memo/data tx), melengkapi attestation Solana devnet yang sudah ada → record-keeping ala EU AI Act Art. 12.
4. **MCP**: bila hosted MCP server resmi bisa dipanggil headless, pakai `build_agent_card`/`build_register`/`verify_agent_card`; tampilkan verifikasi badge di demo.

## Rencana build

- `agent-card/` — Agent Card JSON + hosting (GitHub Pages repo ini).
- `src/` — TypeScript: wallet testnet (identity+account), faucet, registry register, x402 server+client demo, audit anchor, verify script.
- `web/` — halaman demo statis: badge status, daftar brief + hash + link explorer, tombol "pay for premium brief" (simulasi x402 client di browser? atau CLI demo).
- `demo/` — naskah video ≤3 menit + aset rekaman layar.
- `SUBMISSION.md` — draf isian Encode (deskripsi, repo, video, CCDExplorer links, path to mainnet).

## Aturan

Testnet saja. Tanpa referral. Setiap klaim integrasi disertai tx hash + link CCDExplorer. Kunci testnet disimpan mode 600 di luar repo (`.env` gitignored), tidak pernah dicetak.
