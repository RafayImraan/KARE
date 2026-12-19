# Custom x402 ME testnet development — current state

## Implemented and locally exercised

- `contracts/KareAuthorizationTestToken.sol`: unrestricted faucet, valueless 6-decimal ERC-20 with a deliberately narrow EIP-3009-style `transferWithAuthorization` using OpenZeppelin ERC20, EIP712 and ECDSA. It is a new token (`kaUSD`), not USDC, USDT or the earlier kUSD. It is unaudited; it omits the full EIP-3009 feature set (such as receive/cancel), and has not been deployed on ME.
- `packages/solverr-x402/evm-testnet-facilitator.js`: an in-process facilitator for the existing Kare x402 gate and agent. It pins token runtime bytecode hash, chain ID, genesis, recipient, exact amount and EIP-712 domain; checks authorization on chain by static call; broadcasts the authorization with a test-gas-funded relayer; and waits for a successful receipt, matching Transfer event and used nonce before returning success. It does not expose standalone standard `/verify`, `/settle`, `/supported` HTTP routes.
- `test/evm-x402.test.js`: runs a real local Ganache EVM with different payer, recipient and relayer accounts. A local API returns 402, the agent signs and retries, the token contract performs a real ERC-20 transfer **on Ganache only**, and the API returns 200. Tests also check bad signature, recipient, amount, wrong genesis and replay. This is not an ME testnet transaction, not an official facilitator and not an interoperability or conformance certification.

Run `npm ci && npm run compile && node --test test/evm-x402.test.js`. Full suite: `npm test`.

## Wallet-driven deployment workspace

The `/#/x402-testnet` route deploys the new kaUSD contract with an injected EVM wallet, checks the ME genesis, compares normalized runtime bytecode and checks the on-chain EIP-712 domain. It can mint to the connected test wallet and shows public deployment details. `npm run test:x402-browser` tests deploy, verification and mint on local Ganache with a mocked ME genesis; it is NOT ME testnet evidence. This page is separate from the simulated demo and does not yet run the actual ME x402 payment flow. Local build: `npm ci && npm run demo`.

After a user-approved actual ME testnet deployment, check independently via `node scripts/verify-x402-token.mjs TOKEN_ADDRESS DEPLOYMENT_TX_HASH`. The read-only script checks the ME genesis, normalized runtime code, token metadata, EIP-712 domain and at least three deployment confirmations. No secrets are required.

## Remaining before an ME testnet demo

1. Deploy the new authorization test token on ME testnet using an approved test-only wallet; record the transaction and verify runtime code and genesis. Contract deployments and gas require user wallet approval/test MEC.
2. Fund a separate payer with valueless kaUSD and a relayer with test MEC; settle an actual signed x402 authorization on ME testnet, then independently check the transfer event, payer/recipient and confirmations. Real browser-agent integration is not yet built, and no wallet keys should be shared in chat.
3. Integrate a carefully operator-configured ME RPC/relayer service and, if needed, standard facilitator HTTP endpoints; verify against an independently implemented x402 client and the official specification. There is no guarantee the reference implementation accepts this token or exact code without further adjustments.
4. Address the deliberately missing reliability safeguards: durable replay/idempotency and reconciliation after ambiguous broadcast; rate limits, input bounds, secure relayer key management, reorg policy, multi-instance coordination, service authentication/abuse prevention, receipt evidence and operational controls. The current gate caches replay state in process memory. A transfer may succeed even if the service times out, so never blindly retry.

All work is for isolated testnet only. No real or valuable assets, production use or public service. Main interface `/#/demo` still uses the original simulated payment and built-in simulated facilitator; it is not connected to this local-chain test. Existing kaUSD test token is not deployed. ME chain ID 400 alone is insufficient: pin/check ME genesis as well. Full security review and extensive testing would be necessary before anything beyond an isolated experiment.
