# Merchant verification service (testnet only)

A read-only Node.js service for one configured merchant and one trusted deployed Kare settlement contract. It does not hold keys, create orders, broadcast transactions, send webhooks or store payment state. It is an unaudited prototype, not suitable for real funds.

## Start locally

Node 20.20+ and `npm install` are required. Set environment variables in your shell before `npm run server`. Choose the merchant that actually created the invoices; the example recorded native invoice is a same-wallet test and belongs to `0xda24d0425dAc6De9Cc5485282473e7F2bF005303`, not the separate token-test merchant.

```sh
export KARE_CONTRACT=0x88Cfedd5cf32C777025353126ACd67cDB1214F4e
export KARE_MERCHANT=0xda24d0425dAc6De9Cc5485282473e7F2bF005303
export KARE_GENESIS_HASH=0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a
# Optional if Node cannot reach the RPC but curl can (curl must be installed):
export KARE_RPC_TRANSPORT=curl
npm run server
```

ME testnet RPC defaults to `https://beta-hub-8545.explorer-testnet.me`. The genesis hash above was observed from that RPC; independently confirm it through another trusted source before relying on it. `KARE_RPC_URL`, `KARE_CONFIRMATIONS` (1–1000, default 3), `HOST` and `PORT` are operator configuration. The API binds to localhost by default. Only use an operator-controlled trusted RPC; chain ID 400 is not unique to ME testnet. The curl transport requires HTTPS unless connecting to localhost, does not support credentials in the URL, and needs the `curl` executable.

```sh
curl http://127.0.0.1:8787/v1/invoices/0xf0995afc274d4e7a5ef450d26b87569d49f8dc6157b7af56ca05260dfefad6b7
```

The service checks network ID and configured genesis hash, byte-for-byte contract runtime, merchant and invoice state at a block with the specified number of confirmations. Its response includes invoice ID, merchant, token, exact base-unit amount, status, observed block number/hash and latest height. `paid` means the configured contract reported paid at that block. A timeout, HTTP error, unknown invoice or `unpaid` must **never** be treated as payment confirmation.

## Merchant integration requirements

The merchant backend must create and persist its own order record (including expected unique invoice ID, chain, contract, merchant, token and exact amount in base units) before accepting payment. Compare **all** of those independently stored expected fields with the verifier response and require `status: paid`; do not trust values submitted by the customer as expected values. Fulfill once using an atomic/idempotent order update, and handle reorgs by rechecking the observed block hash and adjusting confirmation policy. A configured RPC can lie or change canonical history; several confirmations are not absolute finality. No merchant order database or fulfillment logic is included here.

This endpoint has no authentication, authorization, rate limiting, durable queue, TLS termination or production monitoring. Keep it private, behind appropriate access controls, and do not expose it to the internet as-is. Do not put credentials or private keys in the URL or application. The frontend's widget does not notify this service and a closed checkout tab is not a receipt. The service does not verify cross-chain payments, ME Pass, token provenance or real-world merchant identity.

## Compare a merchant-controlled order

A read-only example command compares a saved expected order against the confirmed on-chain invoice:

```sh
KARE_RPC_TRANSPORT=curl node scripts/check-order.mjs evidence/example-merchant-order.json
```

The example matches the recorded 0.01 test MEC **self-payment**. To check a different payment, the merchant must create a separate JSON file containing their independently recorded `chainId`, `contract`, `id`, `merchant`, `token`, and exact decimal-string `amountBaseUnits`. Never accept the expected values from the payer. The command exits nonzero on mismatch, unpaid status or verification failure. It checks the same trusted genesis and confirmed contract state as the server, but does not authenticate orders, store them, verify payer identity or provide atomic, idempotent fulfillment. An RPC or chain reorganization can change the result. No auto-fulfillment is implemented.
