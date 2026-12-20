# Kare — ME testnet payment gateway demo

Non-custodial crypto payment gateway prototype for the Meta Earth ecosystem. **Unaudited testnet demo. Never use real funds.**

- Merchant sign-in options (demo): Email magic link / ME Wallet / EVM Wallet / Tron Wallet
- Source chains (demo): Meta Earth, Arbitrum, Ethereum, Tron
- Merchant receives the requested amount on their selected payout chain/asset (0% Kare gateway fee)
- Solver/relayer verifies source deposit tx by RPC, then pays out on ME testnet when the relayer is funded
- Signed `order.paid` webhook (HMAC-SHA256, `kare-signature: t=...,v1=...`)
- ME testnet tx-hash verification via ME RPC (chainId 400 + genesis hash + receipt status)

## Run locally

Requires Node 20+.

```bash
npm ci
npm run demo
```

Open `http://localhost:8788/#/demo`.

### Optional env (PowerShell)

```powershell
$env:KARE_RELAYER_PRIVATE_KEY="0x..."        # funded ME testnet wallet; enables real ME payout
$env:KARE_SOLVER_EVM_DEPOSIT_ADDRESS="0x..." # optional; defaults to relayer address
$env:KARE_WEBHOOK_SECRET="..."               # optional; stable webhook signing secret (>=32 chars)
```

## Deploy (Vercel)

Push to GitHub, import the repo in Vercel (build `npm run build`, output `dist` are in `vercel.json`), then set the env vars above in Project Settings. Optional: add Upstash Redis from Vercel Marketplace for persistent state (`KV_REST_API_URL`/`KV_REST_API_TOKEN`).

## Tests

```bash
npm test
npm run build
```
