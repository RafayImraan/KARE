# Experimental integrations — test only

## Atomic swap + Kare token invoice

`contracts/KareSwapPay.sol` is an unaudited ERC-20 exact-output adapter. It fixes settlement and router addresses at deployment, checks the user's maximum input and deadline, swaps and pays the Kare token invoice atomically. The gateway charges no fee; network and router fees can apply. Only same-chain token-to-token routes are implemented; no native MEC input, fee-on-transfer or rebasing token support, real bridge or cross-chain route is provided.

The checkout can show a test swap when configured. It verifies chain ID and genesis, settlement, deployed adapter runtime and immutables, exact test-token bytecode, and the pinned router code hash. It reviews a quote and requests token approval and payment; a revoke button is available. Browser checkout and deployment flows have **not** been end-to-end tested in a real wallet. Tests use Ganache; the adapter has not yet been deployed on ME Testnet.

### Mock-route setup in merchant workspace

The optional developer controls can deploy an input test token, `KareMockRouter` and adapter, each requiring a wallet approval and test MEC gas. Use a verified settlement and output kUSD contract first. Mint at least 100 output kUSD to the connected wallet, then seed the router using the dedicated button. Mint input test tokens to the payer using the input-token address reported by setup. Create an output kUSD invoice and open checkout on the same browser to use the local route. Save the reported addresses: a failed multi-step setup may leave some deployments behind. A route saved in browser storage does not automatically travel with checkout links or reach another device. Fixed build configuration takes precedence.

`KareMockRouter` is an unrestricted 1:1 test fixture, not a real market, bridge or stablecoin route. Its donated test liquidity is available to anyone. Do not use real assets. Exact output depends on sufficient liquidity and approvals. The setup checks the ME genesis hash and requires the locally compiled mock router bytecode before seeding. Never send real tokens to it.

### Fixed build configuration

For an independently reviewed, test-only deployment, set all four Vite variables before `npm run build`:

```
VITE_SWAP_ADAPTER=0x...           # adapter deployed with the intended settlement/router
VITE_SWAP_ROUTER=0x...            # compatible exact-output test router
VITE_SWAP_INPUT_TOKEN=0x...       # deployed KareTestToken runtime
VITE_SWAP_ROUTER_CODE_HASH=0x...  # 32-byte keccak256 of deployed router runtime
```

Do not commit `.env` files or use placeholders as actual configuration. The output token must also match KareTestToken runtime. An env-configured router hash asserts operator trust, not independent router safety. Never set a router hash merely because a quote exists. Test-token supply, router trust, deployment records and real device behavior must be reviewed independently.

The settlement `PaymentSettled` event identifies the adapter as payer; `SwapPayment` identifies the user. The existing invoice API does **not** bind both events or independently verify the real swap payer. Third-party MetaPay's router has a compatible-looking interface, but source-bytecode matching, security and actual swap behavior have not been verified; it is not a trusted route.

## CosmWasm direction for ME Pass

`contracts/kare-wasm` is a separate native `umec` invoice prototype, with no swap, EVM interoperability or cross-chain support. It uses CosmWasm `MsgExecuteContract`, but is **not connected to the frontend, deployed, or tested in ME Pass**. Native `umec` base units differ from EVM wei. It is unaudited and test-only.

Three mocked native unit tests pass. A release WebAssembly build succeeded using Rust 1.81 and the locked dependencies:

```
rustup target add wasm32-unknown-unknown --toolchain 1.81.0
cargo +1.81.0 test --locked --manifest-path contracts/kare-wasm/Cargo.toml
cargo +1.81.0 build --release --locked --target wasm32-unknown-unknown --manifest-path contracts/kare-wasm/Cargo.toml
```

The preserved, unoptimized artifact is `artifacts/kare_wasm_testnet.wasm`, SHA-256 `7d8ff633ed2d27e1de26074c7aef3c2773f6fb768e59e302adebdcea86a8c475`. It validates as WebAssembly and exports instantiate, execute and query; this does not establish compatibility with ME Network's CosmWasm VM, deployment success or safety. Verify build and chain requirements independently before uploading. ME Pass developer/UAT access and test-wallet approval are required for an actual device test. Never collect private keys, recovery phrases or ME Pass tokens.
