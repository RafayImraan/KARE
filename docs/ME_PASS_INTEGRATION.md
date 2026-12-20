# ME Pass Integration (Kare)

Status: **draft / frozen for now (no waiting on external keys or UAT access)**.

## What is verified now

- **ME testnet RPC verification code path exists** in Kare backend:
  - checks chain is ME EVM testnet (`chainId == 400`)
  - checks genesis hash matches expected ME testnet genesis
  - fetches tx/receipt by hash and confirms `receipt.status == success`
  - file: `server/demo-server.js` (`verifyMeTxHash`)
- **Demo manual verification input exists**:
  - user can paste ME testnet tx hash on demo page
  - backend performs real RPC verification and emits signed `order.paid` webhook
- **Webhook signing is real HMAC SHA-256** (`kare-signature: t=...,v1=...`) and receiver verifies it.
- **Cross-chain swap adapter is explicitly [SIMULATED]** for Arbitrum/Ethereum/Tron -> ME in this frozen demo (no real NEAR Intents settlement claimed).

## What is NOT verified / requires Meta Earth developer/UAT access

- Real ME Pass login inside ME Pass app (production/UAT host).
- Real ME Pass wallet signature / payout-wallet ownership proof.
- Real ME Pass payment signing / transaction signing UX.
- Official ME Pass UAT environment access, test accounts, and app whitelisting.
- Production-grade merchant auth/session binding to ME Pass identity.
- Real cross-chain settlement into ME Network via NEAR Intents for Arbitrum/Ethereum/Tron -> ME (needs real route/provider confirmation and credentials).

## Required from Meta Earth (external)

- ME Pass developer/UAT access and test credentials/accounts.
- Official docs/endpoints for:
  - login/auth flow
  - wallet connect/signature flow
  - tx signing / payment confirmation flow
  - allowed origins / callback / deep-link rules
- Confirmation of supported ME Network settlement routes/assets for NEAR Intents (or approved alternative).

## Security notes

- Never expose private keys/seed phrases.
- Treat pasted tx hash as public data; do not log secrets.
- RPC verification proves on-chain tx success on ME testnet; it does **not** by itself prove the tx paid the intended merchant amount for an off-chain demo order.
