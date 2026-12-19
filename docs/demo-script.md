# Kare — demo script (English, approximately 3–4 minutes)

Use as narration or English subtitles. Record the actual UI, terminal and wallet interaction; do not show private keys, recovery phrases or authentication codes. Remove or revise any line if the action is not shown or fails. The script does not claim an unverified distinct-wallet, real swap, ME Pass or cross-chain transaction.

## 0:00–0:35 — Problem and vision
“Crypto payments still ask merchants to deal with wallets, assets and settlement details. Kare is a non-custodial payment gateway prototype for Meta Earth. Our goal is simple: let customers pay with supported assets across networks while merchants receive their preferred supported asset on ME Network. Kare's gateway fee is zero, although network and future swap or bridge costs still apply.”

[Show landing page and merchant workspace.]

## 0:35–1:30 — Current payment experience
“Today, Kare supports testnet invoices in native test MEC or Kare Test Dollar, a valueless test token. A merchant connects a test wallet, creates an invoice for an exact amount, and shares a checkout link or QR code. The customer reviews the merchant, asset and amount, then approves and pays with their own wallet. For a token payment, approval and payment are separate transactions. Settlement goes directly to the merchant through the contract; Kare does not custody the payment.”

[If an actual live wallet flow is available, demonstrate it. Otherwise navigate the interface without implying that a transaction was executed.]

## 1:30–2:15 — Evidence and verification
“We deployed Kare's settlement contract on ME EVM testnet and recorded a 0.01 test MEC payment. This first on-chain payment was a same-wallet test, not a cross-chain demonstration. The verification command checks the deployment, contract code, receipt and invoice state. We also compare the exact order details against confirmed on-chain state, rather than treating a checkout screen as proof of payment.”

[Run `npm run verify:testnet`, then `KARE_RPC_TRANSPORT=curl node scripts/check-order.mjs evidence/example-merchant-order.json`; show the output and transaction hash. If RPC is unavailable, clearly say so and show saved evidence.]

## 2:15–3:00 — Connected simulation
“The interactive prototype connects the merchant setup, four simulated network choices: Meta Earth, Arbitrum, Ethereum and Tron, a simulated quote and a deliberately invalid deposit identifier. On simulated settlement, the local server sends a signed HTTP webhook to its built-in receiver. For x402, the local API returns 402 and an agent signs an authorization within its budget before retrying. The facilitator and payment are simulated. These screens are not real cross-chain swaps, real wallet sign-ins, real privacy, or evidence of a testnet transfer.”

[Show `/#/demo`: set up a merchant, get a quote, simulate settlement and run the x402 agent. Keep simulation labels visible.]

## 3:00–3:30 — Close
“Kare's direction is to make on-chain payments feel straightforward for merchants without taking custody of their funds. This submission demonstrates the ME testnet settlement foundation and clearly separates it from the integrations still to be verified. Thank you.”

[End with project name, repository and working demo link once available.]
