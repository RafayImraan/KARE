# Kare — hackathon prototype handoff

Kare is a **testnet-only, unaudited prototype**. Never use real assets. This handoff describes exactly what is verified, simulated and still blocked; it is not a claim that every integration is complete.

## Run the integrated prototype

Install Node.js 20.20+ and run in this folder:

```sh
npm ci
npm run demo
```

Open `http://localhost:8788/#/demo`. The demo has four simulated network choices: Meta Earth, Arbitrum, Ethereum and Tron. Merchant login/verification, swap quote, confidentiality, deposit identifier and settlement are simulated. The identifier is deliberately invalid and must never receive funds. The illustrative fee/rate is not a live quote. The server sends a real signed local HTTP webhook to its built-in demo receiver; its underlying payment is simulated. The x402 demo returns real HTTP 402 and 200 responses with a simulated facilitator/settlement. In-memory state resets when stopped; do not expose this unauthenticated demonstration server publicly.

`/#/app` is the **separate ME testnet checkout** for test MEC and valueless kUSD; the settlement/token contracts are prefilled and checked against ME genesis and expected code. `/#/x402-testnet` is a separate wallet-based authorization-token deployment/mint workspace. It has been tested against a local simulated wallet and Ganache, not on ME testnet.

## Evidence and limits

- Actual ME testnet deployment and a `0.01` test MEC **same-wallet** payment have been independently read from the ME RPC; `npm run verify:testnet` checks genesis, code, receipt, confirmations and invoice. This is not a distinct-wallet, cross-chain or ME Pass payment.
- Different-wallet MEC and kUSD checkout: browser tests pass on local Ganache with a mocked ME genesis; actual ME testnet still needs wallet approvals and independent verification.
- The custom x402 authorization token and facilitator have executed a genuine token transfer on local Ganache; they are not deployed on ME, are not connected to the interactive demo and have not been independently verified for interoperability. See `docs/x402-me-testnet-development.md`.
- ME Pass auth/payment, actual cross-chain quotes and transfers, Confidential Intents and actual ME x402 settlement are not verified. Hosted Supabase merchant/order functions exist but real authenticated order flow, email delivery and external webhook delivery remain untested. These are not completed integrations.
- Known dependency advisories include high/critical issues; code is unaudited. No production use.

## Validation performed

A clean source archive was extracted; `npm ci`, `npm test` (70/70), `npm run build`, `npm run test:browser`, `npm run test:demo-browser`, `npm run test:x402-browser`, and `npm run verify:testnet` passed. The browser suites use mocks/Ganache; only the read-only verification checks the recorded ME testnet transaction. After a subsequent CSS fix, build and demo-browser tests were rerun. Playwright's Chromium installation is required for browser tests.

## Submission assets and next actions

- `Kare-subtitled-demo.webm`: 3:49 demonstration with **English captions and no audio**. It presents simulated flows as simulated and the ME self-payment as same-wallet. Check the final video and the organizer's current rules; do not claim it demonstrates a distinct-wallet payment. Video is a separate file, not inside the source ZIP.
- `docs/hackathon-submission.md`: English project description and real on-chain record. `docs/demo-script.md`: English narration script.
- `TESTNET-TEST-GUIDE.md`: distinct-wallet ME testnet walkthrough. `docs/x402-me-testnet-development.md`: x402 testnet plan and limitations.
- The actual project repository has not been updated with these changes. Upload current source, record the real final commit, publish an accessible video and provide a working local or hosted entry. A static site alone cannot run the connected demo API. Confirm team/registration/eligibility and submit through the official portal; no live URL, commit or video URL has been invented.
- Before the actual x402 ME transaction can be verified, a user with a funded test-only wallet must approve kaUSD deployment in `/#/x402-testnet` and share **only** the public token address and deployment transaction hash. The local test does not count as an ME testnet transaction. ME distinct-wallet payments similarly require wallet approvals.

Never share a seed phrase, private key, password or verification code.
