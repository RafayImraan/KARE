# Integration research — 18 Dec 2026

## Testnet cross-token route: concrete lead, not cross-chain

Third-party MetaPay publishes a test-only exact-output router and gateway: https://github.com/Metapay-App/metapay-smartcontract. Its USD prices, fee, and liquidity are controlled by its owner (see https://raw.githubusercontent.com/Metapay-App/metapay-smartcontract/main/contracts/swap/MetaPaySwapRouter.sol). mUSDT and mUSDC are mock tokens, not bridged stablecoins. The stated default router fee is 0.30%, separate from Kare's 0% fee.

Read-only ME testnet RPC observations at block 5917867: nonempty code at the published router, gateway, WMEC, mUSDT and mUSDC addresses; router balances 0.5 WMEC, 1,000,000 mock USDT, 1,000,000 mock USDC; a `getAmountIn` call quoted 1.003010 mock USDT for exactly 1 mock USDC. Full base units and addresses: `evidence/third-party-swap-observation.json`; rerun `node scripts/research-swap.mjs` with curl installed. These calls do not prove deployed bytecode matches source, transaction execution, long-term liquidity, safety, or integration with Kare. The gateway uses its own payment and invoice format; it cannot automatically settle a KareSettlement invoice. It cannot bridge from BSC/TRON to ME. No external code has been copied or external contracts trusted for user transactions. Verify source/bytecode, license, router controls, token provenance, transaction flow and security before use. A local isolated mock DEX and swap-aware Kare contract could be built independently for a clearly labeled testnet demo.

## ME Pass testing access

Official developer guide: https://mepassportal-open.mec.me/en-US/docs/article_1. It describes developer QR login and adding up to ten experience-member addresses for a development or under-review version; UAT access still requires confirming actual account and platform behavior. It also describes an app version upload as ZIP or service URL. Official JSBridge: https://mepassportal-open.mec.me/en-US/docs/article_2. `sendAuthSign` documents `MsgExecuteContract` but no explicit EVM transaction payload. The already-built Kare EVM settlement does not become a CosmWasm contract by passing its address to that method. A separate CosmWasm settlement implementation is a possible route, not yet built, audited, or tested; native and token denomination mapping must be checked.

## Cross-chain bridge

Official bridge UI https://bridge.mec.me/en-US/cross-chain and whitepaper https://bridge.mec.me/en-US/white-paper describe supported USDT/USDC routes and mint/lock model. They do not establish a publicly available testnet API or a destination contract call suitable for invoice settlement. https://www.mec.me/en-US/bug-bounty states the bridge relayer and contract source are not open source.

The third-party Protocol Bank adapter https://raw.githubusercontent.com/everest-an/protocol-bank-harbor/master/build/me-bridge.js builds a manual link/instructions and saves supplied hashes; it does not send a bridge transaction or validate destination settlement, and must not be treated as proof of end-to-end integration. Third-party asserted limits or status are not verified official API data.

## Support questions

Use official developer contact listed at https://www.mec.me/en-US/developer-center. Ask for ME Pass EVM transaction interface/version and UAT entry steps; bridge testnet source/destination addresses, ABI, fee/quote and status API, destination contract-call or recipient capabilities and sample transactions; supported swap liquidity and test token mapping. Never share private keys, seed phrases, login tokens, passwords, OTPs or KYC documents in the chat.
