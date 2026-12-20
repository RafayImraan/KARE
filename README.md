# Kare ? ME testnet demo gateway

Kare is a **non-custodial crypto payment gateway demo** for the Meta Earth ecosystem. **Unaudited prototype. Never use real funds.**

This frozen demo shows the merchant/gateway flow:
- Merchant sign-in options (demo): **Email magic link / ME Wallet / EVM Wallet / Tron Wallet**
- Payment source chains (demo): **Meta Earth, Arbitrum, Ethereum, Tron**
- Cross-chain layer: **Kare solver/relayer (testnet)** ? verifies source deposit tx by RPC, then fills payout on ME testnet when relayer is funded.
- Merchant receives requested amount on chosen payout chain/asset (**0% Kare gateway fee**)
- Signed `order.paid` webhook (real HMAC-SHA256 signature verification)
- Manual ME testnet tx-hash verification (real ME RPC: chainId 400 + genesis + receipt)

NEAR Intents off-chain is not used. Real ME payout requires configured/funded relayer (`KARE_RELAYER_PRIVATE_KEY`). ME Pass login/signing remains external (see `docs/ME_PASS_INTEGRATION.md`).

## Run locally (demo)

Requirements: Node 20+.

```bash
npm ci
npm run build
npm run demo
```

Open: `http://localhost:8788/#/demo`

### Real testnet solver/relayer mode (cross-chain)

Set env vars locally (PowerShell) **before** `npm run demo` (do not share private keys in chat):

```powershell
$env:KARE_RELAYER_PRIVATE_KEY="0xYOUR_ME_TESTNET_PRIVATE_KEY"   # funded ME testnet wallet (test only)
$env:KARE_SOLVER_EVM_DEPOSIT_ADDRESS=""                         # optional; defaults to relayer address
$env:KARE_SOLVER_TRON_DEPOSIT_ADDRESS="T..."                    # only for Tron source tests
$env:ME_RPC_URL="https://beta-hub-8545.explorer-testnet.me"
$env:ARBITRUM_SEPOLIA_RPC_URL="https://sepolia-rollup.arbitrum.io/rpc"
$env:ETHEREUM_SEPOLIA_RPC_URL="https://ethereum-sepolia-rpc.publicnode.com"
npm run demo
```

Flow: get quote -> send testnet funds to solver deposit address -> paste source tx hash -> backend verifies source RPC and (if relayer funded) sends ME payout + emits signed `order.paid`.

## Tests

```bash
node --test test/demo-server.test.js
npm run build
```

## Notes

- Simulated deposit addresses are marked `KARE-DEMO-DO-NOT-SEND-*`. Do not send real funds.
- ME tx-hash verification proves tx success on ME testnet RPC; it does not prove the tx paid the intended demo order amount.
