# Kare — submission draft

## Short description
Kare is a non-custodial payment gateway prototype designed to help merchants receive crypto directly on Meta Earth. The long-term goal is for customers to pay with supported assets across chains while merchants receive their chosen supported asset on ME Network, with zero Kare gateway fee. Network, swap and bridge costs may still apply.

## Connected interactive prototype

Run `npm ci && npm run demo` and open `http://localhost:8788/#/demo`. This combines simulated merchant setup, four network choices (Meta Earth, Arbitrum, Ethereum and Tron), an illustrative fixed-rate quote, a clearly invalid deposit identifier, simulated settlement, an actual signed local HTTP webhook delivered to the built-in receiver, and a local x402 HTTP 402 → authorization → 200 demonstration. All payment, routing, login, confidentiality and facilitator behavior is simulated; no real or testnet payment occurs in this demo. Local in-memory state resets on restart. This demo does not prove a real cross-chain route or integration with ME Pass or Intents. The separate ME testnet flow below is the on-chain part. See `DEMO-START.md`.

## What works today
- On ME EVM testnet, a merchant creates an exact-amount native MEC or valueless Kare Test Dollar (kUSD) invoice and shares a checkout link or QR.
- An EVM wallet can pay the invoice; the settlement contract transfers directly to the merchant and prevents duplicate payment. kUSD approval and payment are separate transactions.
- A recorded 0.01 test MEC self-payment and deployment have been independently rechecked by read-only RPC. The order comparison command checks the recorded order against confirmed chain state.
- Native and token checkout have also been exercised in a headless browser using distinct simulated wallets, a local Ganache chain and a mocked genesis response. This is not an ME Network transaction.
- A test-only atomic token swap adapter and local mock router have automated tests. A gated checkout and developer setup exist, but no ME testnet deployment or real-wallet end-to-end swap has been verified.

## Explicit limitations
Only testnet assets; the recorded on-chain payment is same-chain and same-wallet. A different-wallet token payment is not yet verified. Cross-chain payments and real swaps are not implemented. ME Pass address probing is experimental, read-only and not tested in the real app; ME Pass payments are not integrated. The separate CosmWasm invoice contract has compiled but has not been deployed or tested on ME Network. The verifier is unaudited and relies on a trusted RPC. The experimental order database and authenticated verifier exist but have not been tested end to end on the hosted Supabase project; external webhook delivery and fulfillment are not verified. Never use real funds.

## Reproduce
1. Node 20.20 or later, npm and curl.
2. `npm ci`, `npm test`, `npm run build`.
3. `npm run demo` and open `http://localhost:8788/#/demo` for the clearly labeled connected simulation. The separate ME testnet workspace needs a test-only EVM wallet and test MEC gas; follow README.
4. Read-only proof: `npm run verify:testnet`.
5. Confirm the saved example order: `KARE_RPC_TRANSPORT=curl node scripts/check-order.mjs evidence/example-merchant-order.json`.

## Testnet records
- ME EVM testnet, chain ID 400, RPC `https://beta-hub-8545.explorer-testnet.me`. Chain ID is not unique; independently verify the genesis and RPC.
- Settlement: `0x88Cfedd5cf32C777025353126ACd67cDB1214F4e`
- Deployment transaction: `0xeb778dac5c4133e09ad4d3998b29b9bf18c1c457a264940b81b971a7776b8509`
- Test payment: `0x065f5e25a3b8a4a6711f579f736fc016aa21d8149406754e4b0301ae05aeaa39`
- Invoice: `0xf0995afc274d4e7a5ef450d26b87569d49f8dc6157b7af56ca05260dfefad6b7`
- Merchant and payer: `0xda24d0425dAc6De9Cc5485282473e7F2bF005303` (self-payment).
- kUSD (unrestricted test faucet, no value): `0x166cc841C80FBbC0fC76738D1ef70001cb3FBD75`.

## Before submitting
- Upload latest source to the actual repository and record the final commit hash; existing remote does not yet include these changes.
- Deploy the static build to an HTTPS host or supply working local setup instructions. Static hosting alone does not host the verifier API.
- Review and upload `Kare-subtitled-demo.webm` (3:49, English captions, no audio), or replace it with a narrated recording. The video labels the simulated demo and same-wallet ME evidence. Confirm the current submission rules and do not imply unverified features work on testnet.
- Fill in the actual final repository commit, working demo/video URL, team members and required registration details. Do not invent links or claim untested features.
- Verify hackathon rules and deadline directly on the official submission page before submitting.
