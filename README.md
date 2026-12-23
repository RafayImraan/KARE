# Kare — ME testnet payment gateway demo

Non-custodial crypto payment gateway prototype for the Meta Earth ecosystem. **Unaudited testnet demo. Never use real funds.**

- Merchant sign-in options (demo): Email magic link / ME Wallet / EVM Wallet / Tron Wallet
- Source chains (demo): Meta Earth, Arbitrum Sepolia, Tron Nile
- Merchant receives the requested amount on their selected payout chain/asset (0% Kare gateway fee)
- Solver/relayer verifies source deposit tx by RPC, then pays out on ME testnet when the relayer is funded
- Signed `payment.settled` webhook (HMAC-SHA256, `kare-signature: t=...,v1=...`)
- ME testnet tx-hash verification via ME RPC (chainId 400 + genesis hash + receipt status)

## Run locally

Requires Node 20+.

```bash
npm ci
npm run demo
```

Open `http://localhost:8788/#/demo`.

For automatic deposit detection, solver payouts and webhook retries, run workers in a second terminal:

```powershell
npm run demo:workers
```

Merchant login syncs the Supabase session to an `HttpOnly`, `SameSite=Lax` `kare_session` cookie. The API revalidates the Supabase token; signing out clears the cookie.

To activate the on-chain ERC-7683 resolver and idempotent destination fill contracts on the configured EVM destination chains, deploy them with the existing relayer keys:

```powershell
npm run deploy:demo-intents
```

Copy the printed `KARE_INTENT_RESOLVER_*` and `KARE_INTENT_SETTLEMENT_*` addresses into `.env`, then restart the API and workers. Each supported EVM payout will call the deployed resolver, persist its resolved-order hash, and settle through the fill contract. Meta Earth native payouts use relayer-funded contract liquidity; ERC-20 fills use the relayer's token balance and approval. Without these addresses, the demo keeps using the existing direct testnet payout adapter.

The first terminal runs the API. The watcher polls recent EVM transfer logs/native blocks and Tron Nile TRC-20 transfers for active quotes, then verifies confirmations and records a queued intent. The solver worker fills it and the webhook worker retries delivery. The checkout still accepts a transaction hash as a fallback when the watcher is unavailable. You can also run workers individually with `npm run demo:deposit-watcher`, `npm run demo:solver-worker` or `npm run demo:webhook-worker`.

The merchant payment history exposes a **Ledger reconciliation** panel per order. It records balanced source-deposit and merchant-payout journal entries, compares their chain/token/amount/transaction data against the verified order, and reports `pending`, `in_progress`, `reconciled`, `mismatch`, or `manual_review`. The authenticated `GET /api/ledger?orderId=<id>` endpoint returns the same reconciliation view when called with the merchant API key. The **Refresh webhook deliveries** control lists only the signed-in merchant's deliveries and shows status, attempt count, HTTP result, and last error. Keep the worker running for queued retries.

The local development store is in memory unless KV is configured, so restarting the local API clears demo orders, webhook history, and ledger journals. Production refuses to start without persistent KV. For durable ledger evidence across local restarts, configure the same KV variables for the API and workers.

The default address remains the shared testnet solver address. For one-time checkout addresses, configure comma-separated, operator-controlled addresses in the chain-specific `KARE_SOLVER_*_DEPOSIT_ADDRESSES` settings. Each pool entry is reserved once and never reused. This demo does not sweep source funds; do not put real tokens into these addresses.

### Optional env (PowerShell)

```powershell
$env:KARE_RELAYER_PRIVATE_KEY="0x..."        # funded ME testnet wallet; enables real ME payout
$env:KARE_SOLVER_EVM_DEPOSIT_ADDRESS="0x..." # optional; defaults to relayer address
$env:KARE_WEBHOOK_SECRET="..."               # optional; stable webhook signing secret (>=32 chars)
$env:KARE_SOLVER_WORKER_TOKEN="..."          # optional local override; production requires 32+ characters
$env:KARE_WEBHOOK_WORKER_TOKEN="..."         # optional local override; can match solver token
```

## Deploy (Vercel)

Push to GitHub, import the repo in Vercel (build `npm run build`, output `dist` are in `vercel.json`), then set the env vars above in Project Settings. Optional: add Upstash Redis from Vercel Marketplace for persistent state (`KV_REST_API_URL`/`KV_REST_API_TOKEN`).

## Tests

```bash
npm test
npm run build
```
