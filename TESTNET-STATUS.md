# Kare — current testnet status

## Implemented and exercised

- Bespoke motion frontend, EVM injected wallet support including EIP-6963 selector, local merchant profile, testnet invoice/checkout and history.
- On ME testnet: deployed settlement and test token; earlier 0.01 test MEC same-wallet invoice independently verified. This is not a cross-chain or distinct-wallet payment.
- Independent confirmed-block order verifier. A database-backed merchant account/order and signed webhook outbox implementation with wallet-signed order registration, retries and fenced leases. Locally tested with embedded PostgreSQL-compatible PGlite, simulated authentication and webhook. An earlier real ME testnet verification was run with a simulated webhook receiver; no external webhook was delivered.
- Supabase email PKCE code has been configured for the dedicated Kare project and local port 5173; real email delivery and callback are not yet tested.
- x402 challenge/gate, EIP-3009 authorization, GET agent, operator-pinned spending policy, optional database-backed reservations and local demonstration `node examples/x402-local.mjs`. The interactive demo facilitator and settlement are simulated. A separate custom facilitator and test token have executed a transaction on local Ganache; ME testnet settlement is not yet verified.

## Not yet working end to end

- ME Pass, Bitcoin, TON and Tron sign-in/payment. EVM and Solana wallet sign-in flows are implemented and simulated, but Supabase Web3 providers are disabled so they are not yet usable on the project. Solana is identity-only, not payment. Wallet selection metadata is self-reported and does not authenticate wallet extensions.
- NEAR/other Intents exact-output cross-chain route to Meta Earth, confidential execution, actual four-chain integration, or deposit addresses. A compatible route has not been verified.
- Actual ME x402 facilitator and on-chain settlement. Available public facilitator capability observation did not show ME chain 400. The x402 packages remain private/unpublished.
- The dedicated Kare Supabase project now has the database migrations, authenticated merchant-order Edge Function and an owner-triggered testnet verifier Edge Function. Its live health check reached ME testnet; real authenticated order verification is untested. Real magic-link email, actual authenticated order creation and webhook delivery remain untested; a background worker/receiver must be configured. See `SUPABASE-SETUP.md`.
- Real distinct-wallet testnet checkout on ME. It works in simulated browser tests; a separate payer still needs to try ME testnet with test funds.
- Live website, latest GitHub push, narrated submission video and final submission. The existing video is a silent draft, not a completed live demo.

## Safety and operational scope

Everything is for testnet only. Correct chain/genesis checks are still necessary on testnet. The agent budget is server-enforced only when the signing path uses it, and has no automated reconciliation; the mock facilitator is not evidence of settlement. Webhook delivery is at least once; recipients must deduplicate. Database changes and the order Edge Function are deployed for localhost testing, but require authenticated integration testing; the webhook worker is not deployed. Never enter a private key, seed phrase, password or verification code into chat.
