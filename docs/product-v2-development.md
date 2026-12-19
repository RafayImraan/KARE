# Kare product overview — implementation track

The product goal is merchant onboarding, supported multichain checkout with intent-based routing and confidential option, signed webhooks, and x402 API payments plus agent limits. Do not advertise 20 chains, arbitrary assets, no custody intermediaries, fixed swap fees or private settlement until an actual provider, route, trust model and chain/token coverage are verified.

## Implemented in this iteration

### Local merchant setup

The merchant workspace now has business name, optional local PNG/JPEG/WebP logo (100 KB maximum), ME testnet asset preference and wallet-signed local profile. The challenge binds origin, business name, ME EVM testnet, address, asset, nonce and issued time. Signature is verified locally. The profile is stored only in browser storage; it is not merchant authentication, a server session, proof of business identity, email login or cross-device sync. Logo bytes are not covered by the signature. Payout still goes to the wallet that creates the invoice on chain; an entry in local storage cannot change another wallet's invoice or establish a payout route. The asset preference only sets a default for the invoice form.

### Signed webhook primitives

`packages/kare-webhooks/index.js` creates HMAC-SHA256 headers of the form `t=<unix_seconds>,v1=<64 hex chars>` over `timestamp + '.' + exact raw UTF-8 body`; verification checks the timestamp and uses constant-time digest comparison. A manual testnet dispatcher can independently verify one saved order and POST a signed `payment.settled` event to an operator-configured HTTPS destination. An experimental single-host polling worker can also check saved orders and retry signed delivery until acknowledged, retaining local markers. It is not a replicated outbox or production queue and has not been tested against a real endpoint. A recipient must verify the unmodified raw request body, maintain an idempotency store for event IDs, enforce timestamp tolerance and rotate per-merchant secrets. Timestamp tolerance alone does not prevent replay within the window. Never log secrets. Integrate with a persistent confirmed-order state machine before sending events; do not fulfill orders based on provider/UI status alone.

### x402 and agent packages (private prototypes, not published)

`packages/solverr-x402` includes an experimental x402 V2 challenge, GET-only gate and HTTP adapter for an explicitly trusted facilitator. The gate verifies via the facilitator, executes a read-only handler and requests settlement before returning a 200 receipt; local tests use a simulated facilitator and locally generated signatures, not real EIP-3009 or chain settlement. No supported ME Network facilitator or EIP-3009-compatible test token has been configured or verified. Its in-memory replay tracking is process-local and insufficient for production. The protected handler must be side-effect-free: it can execute before settlement succeeds. See the x402 foundation specification: https://github.com/x402-foundation/x402/blob/main/specs/x402-specification-v2.md .

`packages/kare-agent` is a synchronous in-memory budget reservation primitive for a single EVM network and token. It has per-payment and total limits and counts pending reservations against the limit. An experimental allowlisted GET-only x402 client can use this guard with an injected non-broadcasting authorization callback. It is **not** a wallet or a complete signing agent, and it trusts the configured server/facilitator receipt rather than independently proving on-chain settlement. Its budget resets on process restart and is not shared across processes; it must not protect real funds. Never release a reservation after a broadcast with unknown result; reconcile externally. Production limits need transactional durable accounting and signer-level enforcement.

Neither package is published to npm. Their current names do not establish ownership or availability on npm.

## Intents provider identity and access

The requested overview says “ME Intents” and “Confidential Intents.” NEAR publishes a product called Confidential Intents over the NEAR Intents 1Click API: https://www.near.org/blog/announcing-general-availability-of-confidential-intents . This is not evidence that Meta Earth provides an identically named service or that the ME Network is a supported payout route. Confirm the intended provider with the product owner; do not substitute NEAR for Meta Earth by assumption.

Official NEAR 1Click quickstart says there is **no testnet version** and notes an unauthenticated fee: https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart . No real-money quote/deposit or transaction was requested in this iteration. Do not assume prices, 20-chain coverage, privacy properties, free access, no intermediate control of funds, or support for ME destination. Check actual docs, terms, supported assets and available test arrangements with provider before integrating. User previously prohibited spending real funds or paid services without permission.

## Next implementation pieces

- Optional Supabase PKCE email magic-link integration is coded and simulated in browser tests, but not configured or tested with a real provider or email. Durable merchant accounts, session security, CSRF/rate limits, delivery configuration and wallet/account linking remain.
- Additional wallet sign-in methods with network-specific challenge validation and replay-safe server verification.
- A provider-specific quote/deposit/status adapter only after identity, credentials, terms, asset availability and custody/settlement semantics are verified.
- Merchant order state machine; independent destination verification; durable event outbox, signed webhooks, retries, rate limits and SSRF-safe merchant endpoint setup.
- Official x402 V2 SDK/facilitator integration, payment proof/replay validation and real settlement; a wallet-backed agent with durable budget enforcement.
- Testnet E2E flows and independent security assessment.

### Read-only provider catalog observation — 2026-12-18

The user was unsure which Intents provider was intended, so we did not assume a substitution. We retrieved NEAR 1Click's public token catalog via read-only GET at 2026-12-18 22:02 UTC. It returned 235 entries across 39 `blockchain` identifiers. None of the returned entries had an obvious `Meta Earth`, `ME Network` or `MEC` match, and no blockchain identifier appeared to name Meta Earth. Full raw response: `evidence/near-intents-token-catalog.json` (SHA-256 `35be3ec7675da86948a63a9acd25918aca957580d87266581e89a384e61b61c7`). Catalogs change; this single text match is not proof that all possible ME routes are impossible. It does mean this snapshot cannot justify enabling or advertising a NEAR-to-ME payout route. No quote, deposit, API key or funds were requested. Recheck current listings and obtain provider confirmation before using a route. Source: https://docs.near-intents.org/resources/chain-support .

### Merchant expected-order storage (operator local)

`server/order-store.js` stores validated expected testnet order fields in a private local directory, atomically publishes a record without overwrite and rejects conflicting fields for the same contract/invoice. Use `KARE_ORDER_DIR=<private-dir> node scripts/save-order.mjs <merchant-order.json>` before payment. Setting `KARE_ORDER_DIR` when running the verification or webhook scripts makes them require the matching stored record. This is a single-host operator tool, not merchant authentication, a multi-tenant database, an invoice generator, fulfillment or a replicated durable transaction log. Protect and back up the directory; filesystem hard links and local access permissions are required. Never let a payer provide the expected order file.

### Public facilitator capability observation

A read-only GET to `https://x402.org/facilitator/supported` on 2026-12-18 returned testnet entries but none for `eip155:400`. The snapshot is `evidence/x402-facilitator-supported.json`; listings can change. It is not evidence of an ME-compatible facilitator or real ME settlement. No authorization or payment was sent.

Experimental single-host webhook polling/retry is described in `docs/email-and-webhooks.md`. It is operator-run, not a hosted service or multi-tenant queue.

### Account/order database implementation (unconfigured)

Experimental Supabase PostgreSQL schema, authenticated EVM order-signature API, frontend account/order controls and a leased database webhook worker are now coded. See `docs/merchant-backend.md`. They have local mocked/PGlite tests only and have not been installed or tested on a real Supabase project. User explicitly chose not to connect a project yet. No deployed persistent account currently exists. Per-merchant webhook destinations, rate limits and non-EVM wallet integrations remain unfinished.

The private `kare-agent` prototype now includes EIP-3009 typed-data authorization for a preconfigured token domain and signer. A local x402 GET flow verifies this signature through a **mock facilitator**; no actual transfer, facilitator compatibility or ME x402 route was tested. The budget and gate replay store remain memory-only and unsuitable for real funds.

### EVM selection and durable agent budget (test prototypes)

The app supports EIP-6963 injected EVM wallet discovery/selection plus the legacy `window.ethereum` fallback. Wallet selection reloads the page to avoid silently switching providers during a flow. Wallet names/identities are self-reported by injected extensions and are not proof of authenticity. Browser E2E uses a simulated EVM wallet and mocked genesis; ME Pass and non-EVM wallets are not integrated.

An optional PostgreSQL budget ledger is in `database/002_agent_budget.sql` and `packages/kare-agent/database-budget.js`. It locks the configured budget row when reserving or resolving, tracks pending and settled amounts across restarts, and refuses wrong network/asset or an excess. It is server-only, must be provisioned/configured by an operator, and must not receive a budget ID or limits from an untrusted agent. It has local PGlite tests, not a hosted database deployment or concurrent multi-host load test. Only release a reservation when no authorization could have been submitted; a timed-out payment remains reserved until independent reconciliation. The server and wallet signer must not bypass the budget adapter. This is a test prototype, not a signer-enforced or externally audited spending control.

`node examples/x402-local.mjs` runs an offline 402 → EIP-3009 typed signature → simulated facilitator → 200 demonstration. It explicitly does not send a transaction or prove a real facilitator route. The sample uses the in-memory budget; persistent-budget setup requires a configured database.
