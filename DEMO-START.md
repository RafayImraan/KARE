# Kare — connected interactive prototype

**Testnet and simulation only. Never use real funds, real wallet seed phrases, sensitive information, or production credentials.**

## Start

Requires Node.js 20+ and npm. From this folder:

```sh
npm ci
npm run demo
```

Open **http://localhost:8788/#/demo** on the same computer. This builds the interface and starts its local API. Use Ctrl+C to stop it. `PORT=8789 npm run demo` changes the port. `npm run dev` and static hosting do not start the demo API; `Kare-static-site.zip` is interface-only. State is in memory and is lost when the server restarts. The local server has no authentication and is not hardened: keep it on a trusted machine/network, do not publish it as a public service.

## Four connected steps

1. Choose a simulated sign-in, enter a business name, optionally add an image, choose payout network/test coin, and simulate one-time verification. No actual email, login, wallet or signature occurs.
2. Choose from four simulated source networks (Meta Earth, Arbitrum, Ethereum and Tron), a test coin or a custom test-token label, enter a simulated payout amount and request a quote. An illustrative fixed 1:1 rate, 0.25% swap fee paid by the customer, and 0% Kare gateway fee are used. The identifier is deliberately invalid for payments. **Never send anything to it.** The Confidential Intents switch simulates the experience only; it provides no privacy.
3. Simulate settlement. The local server sends a real HTTP request to its own built-in demo receiver and verifies an actual HMAC signature; the underlying payment and settlement are simulated. It is not an external merchant delivery and does not interact with Intents or a blockchain.
4. Run the x402 agent. A local HTTP resource really responds with 402; the agent applies a configured budget, signs a test EIP-3009 authorization, retries and receives 200. The facilitator, test token and settlement are simulated. Enter a limit below 0.1 to see the budget rejection. `solverr-x402` and `kare-agent` are local experimental source packages, not published npm packages.

The business logo is held in demo server memory only and is not displayed on checkout. None of the simulated choices guarantee a real chain/token combination exists. Do not describe this as an actual cross-chain route, Confidential Intents, ME Pass authentication, real swap quote, payment or wallet address.

## Separate ME testnet flow

The main app (`/#/app`) contains a separate same-chain ME testnet flow for test MEC and the valueless test kUSD token. The previously deployed settlement and kUSD addresses are prefilled; the app checks ME genesis and deployed bytecode before use. A configured build or locally imported deployment can override the default settlement address. It is not connected to the simulated multi-chain settlement. One historical ME testnet native MEC self-payment was independently checked; a real distinct-wallet order and kUSD payment have not been verified. Live email and wallet authentication are not verified; real Supabase EVM/Solana sign-in is disabled. Supabase `kare-verify` health reached ME testnet, but authenticated verification and external webhook delivery are untested. See `TESTNET-STATUS.md` and `SUPABASE-SETUP.md` for details.

## Verification

```sh
npm test
npm run build
npx playwright install chromium
npm run test:demo-browser
npm run test:browser
```

Demo browser test covers all four local stages, rejection under budget, four networks, and a custom token label. Other browser tests use mocks or local Ganache and are not proof of actual testnet or wallet authentication. Dependencies have known audit advisories; prototype is unaudited and unsuitable for real assets.

The demo is local; GitHub has not been updated, a final public URL is not established, and a final narrated video is not produced. Check hackathon eligibility, deliverables and rules before submission.

## New x402 development (separate from demo)

A custom authorization token and in-process facilitator now execute an actual token transfer on a **local Ganache chain** during automated tests. They have not been deployed or tested on ME testnet and are not connected to the interactive demo. See `docs/x402-me-testnet-development.md`.
