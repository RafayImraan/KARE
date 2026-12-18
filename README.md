# Kare — ME testnet prototype

Kare is a non-custodial crypto payment concept for merchants, built for the Meta Earth ecosystem. **This is unaudited prototype code. Never use real funds.**

## Implemented
- Responsive landing page, custom motion and wallet-connected merchant workspace.
- Merchant-created on-chain invoices in either native test MEC or **Kare Test Dollar (kUSD)**, an unrestricted-faucet token with **no monetary value**. kUSD is not USDC or any real stablecoin.
- Exact-amount direct settlement from payer to merchant; zero Kare gateway fee. Payer and merchant pay their own network gas. The token flow requires approval and a separate payment transaction.
- Invoice replay, expiry, merchant-only cancellation, incorrect amount, failed transfers and fee-on-transfer checks. The UI supports only the bundled test token, verifies deployed contract/token runtime bytecode, and displays addresses for independent verification.
- Browser-local recent requests, with status read from on-chain receipts and contract state. This is not synced between devices; clearing browser storage removes the local list. An existing matching settlement contract can be imported and an invoice recovered from its confirmed creation transaction and connected merchant wallet.
- Locally tested Solidity contracts. Run `npm test`. Build frontend and compile contracts: `npm run build`.

## Not implemented / not verified
- Deployment on ME testnet, a real cross-chain route or swap, ME Pass integration, merchant authentication, account-synced database, public hosting, audit, production finality policy, refund or bridge recovery.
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
