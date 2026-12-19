# Kare — tumhare liye complete handoff

Yeh project testnet prototype hai. **Real paise, real tokens, recovery phrase, private key, passwords ya verification codes kabhi share mat karna.** Wallet approvals sirf apne wallet mein khud karni hain. Gas ke liye test MEC chahiye; test kUSD ki koi value nahi.

## Pehle samjho: kya ready hai

- Website, merchant workspace, payment link/QR, EVM settlement contract, test token, read-only verification API aur experimental mock swap ka code.
- ME Testnet par settlement aur kUSD deployed hain; 0.01 test MEC ki same-wallet payment verify hai.
- Do alag simulated wallets ke saath browser mein invoice creation aur MEC/kUSD checkout test hua hai. Yeh local simulation thi, actual ME Testnet payment nahi.
- Tumhari full cross-chain + ME Pass vision abhi implemented/verified nahi; neeche unke exact next actions hain.
- Project audited nahi; dependency audit mein unresolved advisories hain. Sirf testnet use karna.

## 1. Apne computer par project chalao

1. Updated `Kare-source.zip` extract karo. Extracted `kare` folder kholo.
2. Node.js 20.20 ya naya LTS install karo. Terminal/PowerShell isi folder mein kholo, jahan `package.json` hai.
3. Yeh commands chalao:

```sh
npm ci
npm run dev
```

4. Terminal mein jo **Local** URL aaye (normally `http://localhost:5173/`), usay usi computer ke browser mein kholo jahan EVM wallet extension hai. Terminal khula rehna chahiye.
5. Wallet test-only hona chahiye. ME EVM Testnet RPC: `https://beta-hub-8545.explorer-testnet.me`, chain ID **400**, symbol **MEC**. Chain ID 400 kisi aur network ka bhi ho sakta hai; RPC aur network identity independently confirm karo. Agar app bole network match nahi karta, transaction approve mat karo aur screenshot bhejo.

**Mujhe bhejna:** website khul gayi ho to uska screenshot. Agar command fail ho to error ka screenshot; secrets mat dikhana.

## 2. Do alag wallets se real ME Testnet kUSD payment

Pehle se available public test addresses:
- Customer/payer: `0xda24d0425dAc6De9Cc5485282473e7F2bF005303` — pehle check par 1,000 test kUSD aur test MEC tha.
- Merchant: `0x91c763A2553fDeeD6F02CF7D8A3aD6e4E5DD6567` — pehle test MEC tha.
- Settlement: `0x88Cfedd5cf32C777025353126ACd67cDB1214F4e`
- Valueless kUSD: `0x166cc841C80FBbC0fC76738D1ef70001cb3FBD75`

### Sabse fast: existing invoice pay karo

Existing 10 kUSD invoice ka ID: `0xabc5c8326608bce7a09b775ad3c042f1622246c2810e3bfc95a7d42958502483`. Last check par unpaid thi; **19 Dec 2026, 6:17 PM Pakistan time** par expire hoti hai. Current state badal sakti hai.

Website localhost:5173 par chal rahi ho to isi browser mein yeh address kholo (agar tumhare terminal ne doosra port diya ho, `5173` us port se replace karo):

```text
http://localhost:5173/#/pay/0x88Cfedd5cf32C777025353126ACd67cDB1214F4e/0xabc5c8326608bce7a09b775ad3c042f1622246c2810e3bfc95a7d42958502483
```

1. Wallet mein **customer `0xda24...5303`** select karo, merchant account nahi. ME Testnet select ho.
2. Checkout par merchant `0x91c7...6567`, 10 test kUSD aur contract address verify karo.
3. **Connect wallet & pay** dabao. Wallet pehle token **approval** aur phir alag **payment** confirmation maang sakta hai. Dono review karke approve karo. Test MEC gas lagegi.
4. Payment ke baad jo **payment transaction hash** aaye woh mujhe bhejo. Main RPC se merchant, payer, token, amount aur receipt independently verify karunga. Approval hash payment ka proof nahi hota.
5. Agar expired/cancelled/already paid dikhe, ya kisi field mein mismatch ho, payment mat karo. Neeche nayi invoice banao ya screenshot bhejo.

### Nayi invoice banana ho to

1. Workspace kholo: `http://localhost:5173/#/app`. Merchant `0x91c7...6567` wallet connect karo.
2. **Settlement setup → Use an existing Kare contract** kholo; upar diya settlement address paste karke **Verify and use** dabao. Naya contract deploy karne ki zaroorat nahi.
3. **Create a payment** mein `Kare test dollar (kUSD)` select karo, upar wala kUSD address paste karo, amount `10`, expiry `24 hours` set karo.
4. **Create on-chain request** aur wallet mein confirmation. Transaction confirm hone par **View full payment link** se link copy karo.
5. Wallet `0xda24...5303` par switch karo aur link same computer/browser mein kholo. Approve aur Pay karo. QR par localhost ka link doosre device se nahi khulega.
6. Payment transaction hash mujhe bhejo. Agar payer ke paas test kUSD na ho, workspace ke **Set up kUSD** mein token address paste karo, payer account select karo aur **Mint 1,000 test kUSD** dabao. Yeh test token hi hai.

Test MEC kam ho to official faucet `https://www.mec.me/en-US/faucet` dekho. Wallet address public hota hai; recovery phrase nahi.

## 3. Latest code GitHub par update karo

Tumhara repo: `https://github.com/RafayImraan/KARE`. Pehle existing work ka backup lena. Updated ZIP ke andar ki files apne existing local repo ke root mein copy/merge karo—`package.json`, `src`, `contracts`, `server`, `docs`, `test`, `artifacts`, aur hidden `.github` folder sab include hon. `.github` dikhane ke liye file manager mein hidden files on karna pad sakta hai. Repo ke andar `kare/` ka extra nested folder mat banana.

Terminal mein existing repository ke root se:

```sh
git status
git add .
git status
git commit -m "Update Kare testnet prototype"
git push origin main
```

`git status` se check karo ke `.env`, wallet secrets, private keys, local `node_modules`, ZIPs ya unrelated personal files staged na hon. Agar `git push` permission/login maange, apne normal GitHub login se khud authenticate karo; token/password mujhe mat bhejo. Agar repo ki main branch alag ho ya conflict aaye, ruk kar screenshot bhejo.

**Mujhe bhejna:** updated repo URL aur final commit hash (GitHub par latest commit se copy ho jayega).

## 4. Free HTTPS website (GitHub Pages)

Project mein GitHub Actions Pages workflow add kar diya hai; yeh `main` par push ke baad tests, build aur deploy run karta hai. GitHub repo mein:

1. **Settings → Pages → Build and deployment → Source → GitHub Actions** select karo.
2. Updated code push hone ke baad **Actions** tab mein `Build and deploy Kare testnet prototype` workflow kholo. Agar pehle run fail tha, settings set karke **Re-run jobs** ya **Run workflow** use karo.
3. Deploy successful hone par Pages settings ya deploy job mein jo actual URL aaye woh kholo. URL guess na karo. Site HTTPS par khulni chahiye. Ye sirf static frontend host karta hai, verifier server nahi.
4. Hosted site ka `#/app` kholo aur wallet/account/contract test karo. Free-plan aur repository visibility ke liye GitHub ki current settings/eligibility apply hoti hain. Agar site 404 ya action fail de, logs ka screenshot bhejo.

**Mujhe bhejna:** actual working Pages URL. QR/link ab doosre device tak ja sakta hai, lekin har payer ko compatible wallet/network chahiye.

## 5. Optional: mock swap ka test

Yeh sirf test tokens ki same-chain simulation hai—real DEX, market quote ya cross-chain bridge nahi. Aage barhne se pehle two-wallet payment verify karna behtar hai.

1. Workspace mein existing settlement aur output kUSD configure karo. Merchant wallet mein kam se kam 100 output test kUSD mint karo aur test MEC gas rakho.
2. **Set up a test swap → Deploy test swap**: wallet mein teen alag contract deployments confirm karne honge. Agar beech mein fail ho, screen par jo addresses aa chuke hain save karo; bina samjhe dobara deploy mat karo.
3. **Seed router with 100 test kUSD** dabao. Yeh valueless test liquidity mock router mein jaati hai aur koi bhi use kar sakta hai; real tokens kabhi mat bhejna.
4. Setup message se input test-token address save karo. Payer wallet select karke **Set up kUSD** ke mint field mein input-token address paste karo aur input tokens mint karo.
5. Merchant se output kUSD invoice create karo. Usi browser mein payer account se checkout kholo; **Get test swap quote** aur phir **Approve & swap to pay**. Route browser-local hai, doosre browser par automatically available nahi.
6. Transaction hash aur setup addresses mujhe bhejo. Main actual ME testnet records verify karunga. Ye flow real wallet/testnet par abhi unverified hai; agar error aaye to ruk kar screenshot bhejo.

## 6. ME Pass developer/UAT access

1. Official portal `https://mepassportal-open.mec.me/` par apne account se developer access aur app testing/UAT ka process check karo. Identity verification ya app submission sirf tum apne account se karo.
2. Official JSBridge docs `https://mepassportal-open.mec.me/en-US/docs/article_2` dekho. Current app ka **Check ME Pass access** sirf read-only address probe hai, payment signing nahi.
3. Developer support `devsupport@mec.me` ko neeche wala message bhej sakte ho. Unka reply bina private data ke mujhe forward karo:

> Subject: ME Pass testnet developer integration for Kare
>
> Hello Meta Earth team, we are building a non-custodial testnet merchant checkout. Please share the supported ME Pass mini-app onboarding and UAT process, an official EVM transaction-signing interface if available, and the recommended testnet CosmWasm contract deployment/signing documentation. Is there a supported testnet cross-chain bridge API or SDK that can route a payment to a merchant-specified ME address, and what assets, fees and settlement guarantees apply? Thank you.

Approval/UAT aur actual wallet testing ke bina ME Pass payment ko complete claim nahi karna.

## 7. Demo aur submission

- `Kare-demo-draft.webm` ek **silent, text-based 3-minute draft** hai. Isme website screenshots aur captions hain; yeh live wallet payment ki screen recording nahi hai. `docs/demo-script.md` mein English script hai.
- Actual two-wallet test pass ho jaye to apni screen record karke checkout, wallet confirmations (secrets hide), transaction hash aur verification dikhao. Narration ya English subtitles use karo. Testnet aur current limitations honestly batao.
- Submission draft `docs/hackathon-submission.md` mein hai. Real final commit hash, working URL, video link, team details aur official contract/transaction records fill karo.
- Pichli research ke mutabiq deadline **21 Dec 2026, 15:59 UTC / 8:59 PM Pakistan** thi; submit karne se pehle official page par current deadline aur team rules dobara confirm karo: `https://www.mec.me/en-US/hackathon/harbor`.

## Mujhe ab pehle kya bhejna hai?

**Sirf do cheezen:** (1) project local/hosted open hone ka screenshot, (2) alag wallets se payment ka transaction hash. Agar kahin error aaye, hash ke bajaye error screenshot bhejo. Private keys, seed phrase, passwords aur OTP kabhi nahi.
