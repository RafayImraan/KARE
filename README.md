# Kare — ME testnet prototype

> **Latest connected prototype:** See [DEMO-START.md](DEMO-START.md) and run `npm ci && npm run demo`, then open `http://localhost:8788/#/demo`. It brings the simulated merchant, four-network checkout, signed local webhook and x402 agent together. All simulated login, quotes, identifiers, transfers, privacy and payments are clearly labeled; no real assets move. The existing same-chain ME testnet flow is separate. This notice supersedes older implementation-status statements below where they conflict.

Kare is a non-custodial crypto payment concept for merchants, built for the Meta Earth ecosystem. **This is unaudited prototype code. Never use real funds.**

## x402 local-chain development update

A custom test-only authorization token and in-process facilitator now pass a local Ganache test involving an actual token transfer and HTTP 402 → 200. This is not ME testnet, is not connected to the interactive demo, and is not an official or independently interoperable facilitator. See [development status](docs/x402-me-testnet-development.md).

## Implemented
- Responsive landing page, custom motion and wallet-connected merchant workspace. Payment requests generate a shareable link and QR code. A link-only merchant button is included in `public/kare-checkout.js` (see `docs/merchant-integration.md`).
- Merchant-created on-chain invoices in either native test MEC or **Kare Test Dollar (kUSD)**, an unrestricted-faucet token with **no monetary value**. kUSD is not USDC or any real stablecoin.
- Exact-amount direct settlement from payer to merchant; zero Kare gateway fee. Payer and merchant pay their own network gas. The token flow requires approval and a separate payment transaction.
- Invoice replay, expiry, merchant-only cancellation, incorrect amount, failed transfers and fee-on-transfer checks. The UI supports only the bundled test token, verifies deployed contract/token runtime bytecode, and displays addresses for independent verification.
- Browser-local recent requests, with status read from on-chain receipts and contract state. This is not synced between devices; clearing browser storage removes the local list. An existing matching settlement contract can be imported and an invoice recovered from its confirmed creation transaction and connected merchant wallet.
- Locally tested Solidity contracts. Run `npm test`. Build frontend and compile contracts: `npm run build`.

## Not implemented / not verified
- A real cross-chain route or swap, ME Pass integration, merchant authentication, account-synced database, public hosting, audit, production finality policy, refund or bridge recovery. The settlement and test token contracts have been deployed on ME testnet; one native MEC self-payment has been verified, while the token payment remains unverified.
- Current application supports **only same-chain test MEC and test kUSD**, not arbitrary chains or tokens. No quote or bridge fee is fabricated.
- A matching contract code does not prove who the merchant is. Verify addresses independently; anyone can deploy the contract, issue an invoice and send a link.

## Run locally
Node 20+: `npm install && npm run dev`. Open the localhost URL on the same computer with an EVM wallet extension. `npm run build` creates `dist/` for static hosting; the hosted wallet flow requires a secure HTTPS origin. Free hosting availability and quotas depend on the provider.

## Testnet flow
1. Connect a separate test-only EVM wallet on ME testnet (chain ID 400; RPC `https://beta-hub-8545.explorer-testnet.me`). Other chains also use chain ID 400; validate the RPC and never use real funds.
2. From the merchant workspace, deploy the settlement contract by approving the transaction in the wallet. Copy its address and transaction hash. The configured address is local to this browser; a shared build can instead set `VITE_SETTLEMENT_ADDRESS` before building.
3. For the token route, deploy the **valueless** kUSD contract. Copy its address. Another test wallet may paste that token address into the mint form and claim 1,000 kUSD for itself. Users need test MEC for gas.
4. Create a native or kUSD invoice and share its payment link. Verify the recipient and contract addresses. For kUSD, the payer approves the exact token amount and then separately confirms payment.
5. Verify receipt and settlement on the chain. The explorer may not show EVM transactions, so RPC verification may be required.

To recover on another browser, import the verified settlement address, connect the merchant wallet, and use the confirmed invoice-creation transaction hash in the recovery form. This recovers one invoice at a time and does not recreate lost transaction hashes.

The app never asks for private keys. Do not put private keys in source code or `VITE_` environment variables. The merchant can cancel an unpaid invoice on chain, paying testnet gas. Token approvals can be revoked in the test-token setup. A successful approval may remain if payment later fails. Independent security review and extensive adversarial tests are required before any production consideration.

The cancellation release changes the settlement bytecode and invoice layout. Deploy a new testnet settlement contract for this build; older contracts do not match the bundled bytecode and are intentionally rejected. The checkout confirms the expected PaymentSettled event after a transaction, but this prototype does not implement a production finality or reorg policy.

## Verify the recorded ME testnet payment

Run `npm run verify:testnet` with `curl` installed. The read-only script checks chain ID, deployment receipt, runtime bytecode, payment receipt, settlement event and current invoice state against evidence in `evidence/`. This is a same-chain self-payment, not proof of cross-chain support or ME Pass. The script requires the ME testnet RPC to be reachable and its underlying records to remain available.

### Experimental ME Pass host probe

The merchant workspace offers an opt-in, read-only ME Pass address probe. It follows the official JSBridge `getUserInfo` protocol and has mock-host tests, but has **not** been tested in the ME Pass app. It does not provide EVM transaction signing, authentication, payment, or cross-chain support. See [integration notes](docs/me-pass-integration.md).

### Merchant-side payment verifier

A read-only, single-merchant testnet verification API is available under `server/`. It checks the configured network, contract bytecode, merchant and invoice status at a confirmed block. It does not provide persistent orders, fulfillment or webhooks. See [setup and security limitations](docs/payment-verifier.md).

### Experimental swap and CosmWasm settlement

A test-only atomic swap adapter and optional checkout are tested locally against a mock router; browser setup and real-wallet checkout are not yet end-to-end tested, and no adapter deployment has been verified on ME Testnet. A separate native MEC CosmWasm invoice prototype has local unit tests and a compiled WASM artifact, but is not deployed or connected to ME Pass. Neither supports cross-chain routing. See [experimental integrations](docs/experimental-swap-and-me-pass.md).

## Hackathon submission and demo

See [submission draft and recorded testnet evidence](docs/hackathon-submission.md) and the [English demo script](docs/demo-script.md). These drafts do not replace publishing the current repository, hosting a demo, recording a video or completing team registration.

### Browser checkout tests

`npx playwright install chromium` then `npm run test:browser` runs the native and token checkout in a real headless browser against Ganache, using different simulated merchant and payer accounts. The wallet provider and ME genesis response are mocked for this local test: its UI confirmation and transaction hashes are **not** evidence of an ME Network transaction. This does not test MetaMask, ME Pass, a real wallet or the remote ME testnet. The test-only Ganache chain is not public and is destroyed when the test exits.

### Dependency and network safety

Before contract/token operations, the app checks both chain ID 400 and the observed ME testnet genesis hash; chain ID alone is insufficient. A wallet/RPC can still lie, so independently verify your RPC and contract addresses. A clean `npm ci`, test run and build were verified on Linux. The ethers WebSocket dependency is overridden to a patched release; this does not constitute an audit. `npm audit` still reports high and critical advisories, including in Ganache's bundled development dependencies. Review and remediate dependencies before any production deployment. Keep Ganache local, never expose its accounts or use real funds.

## Merchant onboarding, webhook and x402 prototypes

The merchant workspace supports an EVM-signed **browser-local testnet profile** with business name, optional logo and test asset preference; it is not email login, a synced account or server-side merchant authentication. Experimental HMAC webhook signing/verification primitives, a manual testnet webhook dispatcher, and private x402/agent prototypes are available. The x402 gate and agent have been tested end-to-end only with a simulated facilitator; they do not prove real on-chain settlement or operate a wallet-backed agent. See [product development notes](docs/product-v2-development.md) for exact limitations and provider research.

Optional Supabase magic-link sign-in and manual signed testnet webhook dispatch can be configured as described in [email and webhooks](docs/email-and-webhooks.md). They are not configured by default; merchant accounts/order persistence and automatic webhook delivery remain separate work.

### Local x402 demonstration

Run `node examples/x402-local.mjs` to see an EIP-3009 typed authorization flow with an entirely simulated facilitator. It does not broadcast a transaction. Optional database-backed agent budget and merchant/outbox prototypes are documented in `docs/merchant-backend.md`; they are not deployed.
