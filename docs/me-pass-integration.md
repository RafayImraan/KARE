# ME Pass integration — experimental, address only

Kare's experimental host probe implements the documented `getUserInfo` JSBridge call. It sends a request only when the user clicks **Check ME Pass access** in the merchant workspace. It does not create an EVM provider, authorize payments, call `sendAuthSign`, validate identity, or connect to the settlement contract. The returned address is unverified host data and is not treated as proof of control. No identity token or KYC data is retained by the probe. This is tested with mocked hosts only, not in the actual ME Pass app.

Official docs: https://mepassportal-open.mec.me/en-US/docs/article_2  
Listing / test process: https://mepassportal-open.mec.me/en-US/docs/article_1

## Actual host test

1. Arrange developer access / UAT with Meta Earth. Serve Kare at a permitted HTTPS origin; localhost and the sandbox file preview are not a mobile app host. Ask the platform team how to open an unlisted mini-app in UAT.
2. Open the workspace in ME Pass and select **Check ME Pass access**. Give consent if prompted. A returned public address demonstrates only that the host replied; check it independently in the wallet UI.
3. Record app version, device, host environment and pass/fail. Never record tokens, private keys, seed phrases, identity information, or unredacted request responses.
4. Signing remains disabled until the team documents and validates EVM contract transaction signing. Then test a valueless transaction on ME testnet with a separate test-only account. Verify chain, contract, calldata, receipt and on-chain outcome. No mainnet funds.

The app detects several documented native channels; their presence alone does not prove the host is ME Pass. Do not treat it as an authentication signal. Callback IDs are matched exactly. A timeout does not establish whether a transaction occurred; this probe does not send transactions.

## Questions for Meta Earth developer support

- What API and payload allow a mini-app to sign an EVM `eth_sendTransaction` to a Solidity contract on ME Hub testnet? Is an EIP-1193 provider supported in ME Pass, and which versions/platforms?
- Can an unlisted app open in ME Pass UAT for signing tests? What are the onboarding, domain allowlist and testnet account requirements?
- Is there a public testnet bridge for BSC/TRON to ME? Please provide testnet networks, asset addresses, contract addresses and ABIs, supported recipient types, and example transactions.
- Can bridge completion call a destination EVM contract with invoice calldata, or only transfer assets? What status/confirmation and refund/failure interfaces exist?
- Are swaps into an ME settlement token available on testnet, via a public SDK/API with executable quotes and liquidity? What costs apply?

Official support contact: devsupport@mec.me (https://www.mec.me/en-US/developer-center). Do not send account secrets or access tokens.
