# Kare — testnet prototype

Kare is a non-custodial payments concept for Meta Earth. This repository contains a responsive animated frontend and a native-MEC EVM settlement prototype. **Not audited. Never use with real funds.**

## Current status
- Animated landing page and merchant/checkout UI.
- Merchant-created invoice contract forwards the exact native token amount directly to the merchant in the same transaction. No gateway fee. On-chain invoice IDs prevent duplicate settlement.
- Local tests validate exact merchant receipt, settlement event, replay, expiry and wrong-value behaviour. The frontend verifies that deployed runtime bytecode matches the bundled build; this does not authenticate the merchant.
- Deployment to ME testnet is pending. The merchant workspace can deploy the contract through a connected wallet; the address is stored locally in that browser. `VITE_SETTLEMENT_ADDRESS` can alternatively be set for a shared deployment.
- Cross-chain routing, swaps, ME Pass wallet integration, backend persistence, GitHub publishing and public hosting are **not implemented**.

## Run
Node 20+: `npm install && npm run dev`. Tests: `npm test`; build: `npm run build`.
The frontend requests wallet approval for transactions and does not collect private keys. Payment links include the deployed contract address and invoice ID. Recipients must independently verify the contract and merchant address; an arbitrary address in a link is not authenticated. To configure a deployed contract, create `.env.local` with `VITE_SETTLEMENT_ADDRESS=0x...`, then restart the server. Never put a private key into a VITE environment variable.

## Network
ME testnet EVM: chain ID 400, RPC `https://beta-hub-8545.explorer-testnet.me`. Do not confuse with other chains using the same chain ID. Use a separate test-only wallet. Network/bridge fees remain separate from Kare's 0% gateway fee.

## Security notes
This is an unaudited prototype; native MEC only. Invoice creation is an on-chain transaction and the merchant pays gas. The contract has no owner privileges and does not take custody between transactions. An invoice cannot currently be cancelled, and its identifier is public. Transaction-finality handling, token settlement, event indexer, deployment scripts, external security review, cross-chain recovery and production controls remain to be implemented.

## Hosting and deployment

`npm run build` creates `dist/`. The files in `dist/` are a static website that can be uploaded to a free static host. Availability, terms and limits depend on the provider. The project is not published automatically. A public HTTPS URL is required for most wallet extension flows; the Arena file viewer is only a visual preview.

After hosting, open the merchant app, connect a test-only EVM wallet on ME testnet (chain ID 400) and use **Deploy settlement contract**. Confirm the testnet transaction in your wallet. The address is retained in this browser's local storage. The signed transaction and gas come from the connected wallet, not the app. Record the resulting contract address and transaction hash for the hackathon.

Before using a payment link, verify the merchant address and the deployment independently. Matching bytecode proves only that the contract matches this build; anyone can deploy it and create invoices. No real-world identity verification or malicious-link protection is implemented.
