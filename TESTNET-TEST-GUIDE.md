# Kare — distinct-wallet ME testnet test guide

Use this when ready to test. Only testnet assets. Never share seed phrases, private keys, passwords or verification codes. Both wallets need test MEC for gas. Network must be ME testnet: RPC `https://beta-hub-8545.explorer-testnet.me`, chain ID 400; other networks share that chain ID. Kare also checks ME genesis and contract code.

## Prepare

1. From the project folder, run `npm ci` once, then `npm run demo`. Open `http://localhost:8788/#/app` in a browser with your test-only EVM wallet. This URL is the ME testnet workspace; `/#/demo` is the separate simulated multi-chain demo.
2. Select the **merchant** wallet `0x91c763A2553fDeeD6F02CF7D8A3aD6e4E5DD6567` in the wallet extension. Select the correct wallet in Kare and press Connect. Check the full displayed address.
3. The verified testnet settlement `0x88Cfedd5cf32C777025353126ACd67cDB1214F4e` and valueless test token `0x166cc841C80FBbC0fC76738D1ef70001cb3FBD75` are prefilled by default. Do not manually deploy or change them. Kare must verify the chain and code before use.

## Native test MEC

1. In Create a payment, select Test MEC, amount `0.01`, expiry 24 hours; create the request and approve its testnet transaction in the merchant wallet. Wait for the payment link.
2. Copy the checkout link. Switch the wallet extension to the **payer** `0xda24d0425dAc6De9Cc5485282473e7F2bF005303` and open that link. Check that merchant, asset and exact test amount are correct.
3. Pay and approve the testnet transaction. Wait for on-chain confirmation. Save the **public** invoice-creation and payment transaction hashes and invoice ID. Never paste wallet secrets. These hashes can be independently verified.

## Valueless test kUSD

1. In the merchant workspace, switch back to the merchant and create a `10` kUSD request. Save its link and creation hash.
2. Switch to the payer. In the workspace, use the prefilled test-token address and **Mint 1,000 test kUSD**, approving the testnet gas transaction. The token is valueless, unrestricted, and not USDC.
3. Open the kUSD checkout link, connect the payer, and follow the approve-token and pay steps. These are separate wallet transactions and both consume test MEC gas. Check the address and amounts at each prompt.
4. Record the public transaction hashes and invoice ID. A visible Paid label by itself is not independent verification; ask the developer to verify the receipt and invoice against the ME RPC.

## If anything fails

Stop and save the visible error, operation and public transaction hash if one exists. Do not keep approving or retrying blindly. A token approval may remain after an unsuccessful payment; the workspace provides a revoke control. Do not send any real funds. Do not mistake the fake identifier in `/#/demo` for an address.

The above is an intended testing procedure, not a claim that either distinct-wallet payment has already passed on actual ME testnet. Browser tests used a mocked chain. Live email, wallet sign-in, cross-chain swaps, x402 settlement and external webhook delivery remain unverified or simulated as explained in `DEMO-START.md`.
