import {arbitrumTestnetMarkup,setupArbitrumTestnet} from './arbitrum-testnet.js';
import {demoMarkup,setupDemo} from './demo.js';
import {createWeb3Auth} from './web3-auth.js';
import {createWalletDiscovery} from './wallet-discovery.js';
import {createMerchantBackend} from './merchant-backend.js';
import {requireMeTestnet} from './network.js';
import {createEmailAuth} from './email-auth.js';
import {PROFILE_KEY,profileChallenge,readProfile} from './merchant-profile.js';
import './style.css';
import {BrowserProvider,Contract,ContractFactory,formatEther,parseEther,formatUnits,parseUnits,hexlify,randomBytes,isAddress,getAddress,keccak256} from 'ethers';
import artifact from './settlement-artifact.json';
import tokenArtifact from './token-artifact.json';
import swapPayArtifact from './swap-pay-artifact.json';
import mockRouterArtifact from './mock-router-artifact.json';
import {readHistory,addHistory,deriveStatus,receiptInvoiceId} from './history.js';
import {walletMessage,sameAccount} from './wallet.js';
import QRCode from 'qrcode';
import {createMePassProbe} from './me-pass.js';
import {validSwapConfig,verifySwapConfig} from './swap-checkout.js';
const app=document.querySelector('#app');
const recordMode=new URLSearchParams(location.search).has('record');if(recordMode)document.documentElement.classList.add('recording');
const emailAuth=createEmailAuth({url:import.meta.env.VITE_SUPABASE_URL||'',key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||''});
const web3Auth=emailAuth&&import.meta.env.VITE_WEB3_AUTH_ENABLED==='true'?createWeb3Auth({client:emailAuth.client}):null;
const merchantBackend=emailAuth?createMerchantBackend({client:emailAuth.client,apiUrl:import.meta.env.VITE_MERCHANT_API_URL||'',verifyUrl:import.meta.env.VITE_VERIFIER_API_URL||'',apiKey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'',origin:location.origin}):null;
const environmentSwapConfig={adapter:import.meta.env.VITE_SWAP_ADAPTER||'',router:import.meta.env.VITE_SWAP_ROUTER||'',inputToken:import.meta.env.VITE_SWAP_INPUT_TOKEN||'',routerCodeHash:import.meta.env.VITE_SWAP_ROUTER_CODE_HASH||''};
function activeSwapConfig(){if(validSwapConfig(environmentSwapConfig))return environmentSwapConfig;try{const c=JSON.parse(localStorage.getItem('kare.testnet.swap')||'null');return validSwapConfig(c)?c:environmentSwapConfig}catch{return environmentSwapConfig}}
const configuredAddress=import.meta.env.VITE_SETTLEMENT_ADDRESS || '';
const storedAddress=()=>{try{const v=localStorage.getItem('kare.testnet.contract')||'';return isAddress(v)?getAddress(v):''}catch{return ''}};
// Known testnet deployments; actual code and ME genesis are checked before use.
const DEFAULT_TESTNET_SETTLEMENT='0x88Cfedd5cf32C777025353126ACd67cDB1214F4e';
const DEFAULT_TESTNET_TOKEN='0x166cc841C80FBbC0fC76738D1ef70001cb3FBD75';
const activeAddress=()=>configuredAddress || storedAddress() || DEFAULT_TESTNET_SETTLEMENT;
const abi=artifact.abi;
const tokenAbi=tokenArtifact.abi;
const ZERO='0x0000000000000000000000000000000000000000';
const testTokenAddress=()=>{try{const v=localStorage.getItem('kare.testnet.token')||'';return isAddress(v)?getAddress(v):DEFAULT_TESTNET_TOKEN}catch{return DEFAULT_TESTNET_TOKEN}};
const network={chainId:'0x190',chainName:'ME Testnet',nativeCurrency:{name:'Test MEC',symbol:'MEC',decimals:18},rpcUrls:['https://beta-hub-8545.explorer-testnet.me'],blockExplorerUrls:['https://www.explorer-testnet.me']};
let account='';
let checkoutRefresh=null;

let mePassProbe=null;let testnetCleanup=null;
const walletDiscovery=createWalletDiscovery({target:window,legacyProvider:window.ethereum,storage:sessionStorage,onChange:()=>queueMicrotask(()=>{refreshWalletChoices();const target=document.querySelector('#pay-content');if(walletDiscovery.selected()&&walletDiscovery.current()&&target?.textContent==='Connect an EVM wallet to view this request.')route()}),onWalletEvent:(event,value)=>{if(event==='accountsChanged')updateMerchantAccount(value?.[0]);else updateMerchantAccount('');if(checkoutRefresh)checkoutRefresh()}});
function selectedWallet(){return walletDiscovery.current()}
function refreshWalletChoices(){const select=document.querySelector('#evm-wallet-choice');if(!select)return;const current=walletDiscovery.selected();select.replaceChildren();for(const wallet of walletDiscovery.list()){const option=document.createElement('option');option.value=wallet.uuid;option.textContent=wallet.name;select.append(option)}select.value=current}
function setupWalletChoices(){const select=document.querySelector('#evm-wallet-choice');if(!select)return;refreshWalletChoices();select.onchange=()=>{walletDiscovery.select(select.value);location.reload()}}

async function switchWallet(){if(!selectedWallet())throw Error('Install an EVM wallet first.');try{await selectedWallet().request({method:'wallet_requestPermissions',params:[{eth_accounts:{}}]});}catch(e){if(e.code===4001)throw Error('Account selection cancelled.');throw Error('Open your wallet, select the payer account for this site, then refresh.');}const list=await selectedWallet().request({method:'eth_accounts'});if(!list.length)throw Error('No wallet account is connected.');return getAddress(list[0]);}
function updateMerchantAccount(address){account=address&&isAddress(address)?getAddress(address):'';const button=document.querySelector('#connect');if(button)button.textContent=account?short(account)+' ->':'Connect wallet ->';const hint=document.querySelector('#merchant-account');if(hint)hint.innerHTML=account?'<span>Merchant wallet</span>'+addressChip(account,'merchant address'):'No merchant wallet connected.';if(document.querySelector('#history-list'))renderHistory();}
async function verifyTestToken(provider,address){await requireMeTestnet(provider);if(!isAddress(address)||address===ZERO)throw Error('Enter a valid Kare test token address.');const code=await provider.getCode(address);if(code.toLowerCase()!==tokenArtifact.deployedBytecode.toLowerCase())throw Error('Only the Kare test token is supported.');}
async function verifyKareContract(provider,address){await requireMeTestnet(provider);if(!isAddress(address))throw Error('Invalid settlement contract address.');const code=await provider.getCode(address);if(code==='0x')throw Error('No contract exists at this address on ME Testnet.');if(code.toLowerCase()!==artifact.deployedBytecode.toLowerCase())throw Error('Contract code does not match this Kare build. Do not pay this link.');}
const mark=`<svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><rect x="1" y="1" width="38" height="38" rx="13" fill="#142f27"/><path d="M12 11v18M27 11 17 21l10 8M17 21h-5" stroke="#d5f481" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const arrow=`<span aria-hidden="true">-></span>`;
function addressChip(value,label='address'){
 if(!isAddress(value))return '<span class="address-unavailable">Not available</span>';
  const full=getAddress(value),shortened=full.slice(0,8)+'...'+full.slice(-6);
 return `<details class="address-chip"><summary aria-label="Show full ${label}"><span class="address-indicator"></span><span class="address-short">${shortened}</span><span class="address-chevron">v</span></summary><div class="address-expanded"><span class="address-label">FULL ${label.toUpperCase()}</span><code>${full}</code><button type="button" class="address-copy" data-copy-address="${full}" aria-label="Copy ${label}">Copy address</button></div></details>`;
}
document.addEventListener('click',async event=>{const button=event.target.closest('[data-copy-address]');if(!button)return;try{await navigator.clipboard.writeText(button.dataset.copyAddress);button.textContent='Copied';setTimeout(()=>{if(button.isConnected)button.textContent='Copy address'},1800)}catch{button.textContent='Select address to copy'}});

function shell(content){return `<header class="header"><a class="brand" href="#/">${mark}<span>kare<span class="brand-dot">.</span></span></a><nav><a href="#how">How it works</a><a href="#principles">Why Kare</a><a href="#/app">Merchant</a></nav><a class="nav-cta" href="#/app">Open merchant app <span>&nearr;</span></a></header>${content}<footer><div class="footer-brand">${mark}<span>kare<span class="brand-dot">.</span></span></div><p>Payments, made simple.</p><div class="footer-network">Meta Earth ecosystem <span>&bull;</span> Testnet</div></footer>`}
function home(){app.innerHTML=shell(`<main><section class="hero"><div class="hero-copy"><div class="eyebrow"><i></i> CRYPTO CHECKOUT FOR MERCHANTS <span> / 01</span></div><h1>Your customer pays<br><em>with crypto.</em></h1><p class="hero-desc">Your customer pays with a supported coin on an available network. You get the coin you picked, in your own wallet.</p><div class="hero-actions"><a class="button dark" href="#/app">Open merchant app ${arrow}</a><a class="text-link" href="#how">See how it works <span>&darr;</span></a></div><div class="hero-note"><span class="note-icon">&#x25CE;</span><span>One gateway link.<br><b>Any supported coin or chain.</b></span></div></div><div class="hero-art" aria-label="Illustration of assets moving towards a merchant wallet"><div class="ambient ambient-one"></div><div class="ambient ambient-two"></div><div class="orbit-ring orbit-ring-one"><span></span></div><div class="orbit-ring orbit-ring-two"><span></span></div><div class="art-top"><span>THE FLOW OF VALUE</span><span>ONE PAYMENT LINK</span></div><div class="art-grid"></div><div class="orb orb-one"></div><div class="orb orb-two"></div><svg class="paths" viewBox="0 0 600 570" preserveAspectRatio="none"><path d="M-20 120 C160 120 160 285 322 285 S490 285 640 285"/><path d="M-20 285 C110 285 185 285 322 285 S490 285 640 285"/><path d="M-20 450 C160 450 160 285 322 285 S490 285 640 285"/><circle r="5"><animateMotion dur="5s" repeatCount="indefinite" path="M-20 120 C160 120 160 285 322 285 S490 285 640 285"/></circle><circle r="5"><animateMotion dur="6s" repeatCount="indefinite" path="M-20 450 C160 450 160 285 322 285 S490 285 640 285"/></circle></svg><div class="asset asset-a"><span>&#x25C7;</span> SUPPORTED COIN</div><div class="asset asset-b"><span>&#x25CE;</span> AVAILABLE NETWORK</div><div class="asset asset-c"><span>&#x2197;</span> YOUR WALLET</div><div class="flow-center"><div class="center-pulse"></div>${mark}<small>THE KARE FLOW</small></div><div class="receive-card"><div class="receive-top"><span>YOUR WALLET</span><span>&nearr;</span></div><div class="receive-progress"><span></span></div><div class="receive-label">You receive</div><strong>The coin you picked.</strong><div class="receive-foot"><span class="status-dot"></span> DIRECT TO YOUR WALLET</div></div><div class="art-bottom"><span>MADE TO MOVE</span><span>&bull; &nbsp; WITH KARE</span></div></div></section><section class="ticker" aria-label="Customer pays. Kare routes. Zero Kare gateway fees. Merchant receives."><div class="ticker-track"><div><span>SUPPORTED COINS</span><b>&bull;</b><span>KARE ROUTES</span><b>&bull;</b><span>ZERO KARE GATEWAY FEES</span><b>&bull;</b><span>MERCHANT RECEIVES</span><b>&bull;</b></div><div aria-hidden="true"><span>SUPPORTED COINS</span><b>&bull;</b><span>KARE ROUTES</span><b>&bull;</b><span>ZERO KARE GATEWAY FEES</span><b>&bull;</b><span>MERCHANT RECEIVES</span><b>&bull;</b></div></div></section><section class="intro section" id="how"><div class="section-head"><span>01 / HOW IT WORKS</span><span>ONE PAYMENT LINK</span></div><div class="intro-grid"><div><p class="kicker">FOR MERCHANTS<br>AND THEIR CUSTOMERS.</p><h2>They pay their way.<br><em>You get paid yours.</em></h2></div><p class="intro-copy">Create one payment request, share the link, and let the customer pay with the coin and chain they already have. Kare verifies the deposit and settles the coin you chose to your wallet.</p></div><div class="steps"><article class="motion-card"><div class="step-top"><span>01</span><span>&nearr;</span></div><div class="step-illustration step-choose"><div>&#x25CE;</div><div>&#x25C7;</div><div>&#x2197;</div></div><h3>Merchant sets payout.</h3><p>Pick the network and coin you receive, and verify your wallet once.</p></article><article class="motion-card"><div class="step-top"><span>02</span><span>&nearr;</span></div><div class="step-illustration step-route"><span></span><i>&#x25CE;</i><span></span></div><h3>Customer pays any supported coin.</h3><p>They pick the coin and chain they hold, get the exact amount and a one-time deposit address, then send it.</p></article><article class="motion-card"><div class="step-top"><span>03</span><span>&nearr;</span></div><div class="step-illustration step-receive"><div>&#x2713;</div></div><h3>You receive settlement.</h3><p>Kare verifies the deposit, routes the swap, and settles the coin you picked to your wallet. Your server gets a signed webhook.</p></article></div><p class="disclaimer">Available networks and assets depend on configured routes. Settlements are recorded after deposit verification.</p></section><section class="principles section" id="principles"><div class="section-head light"><span>02 / WHAT MATTERS</span><span>OUR APPROACH</span></div><div class="principle-grid"><div><p class="kicker light-text">THE RULES<br>ARE SIMPLE.</p><h2>Know where<br><em>your money goes.</em></h2><a class="button lime" href="#/app">Open merchant app ${arrow}</a></div><div class="principle-list"><div><span>01</span><div><h3>Your wallet. Your funds.</h3><p>Kare does not take custody of your private keys. Settlement is sent to the merchant wallet you verified.</p></div><b>&#x2197;</b></div><div><span>02</span><div><h3>No Kare gateway fee.</h3><p>Kare charges 0% gateway fee. Network, swap and bridge costs are shown separately when applicable.</p></div><b>&#x2197;</b></div><div><span>03</span><div><h3>Verified before paid.</h3><p>A request is marked paid only after the source deposit is verified and settlement is confirmed.</p></div><b>&#x2197;</b></div></div></div></section><section class="endcap section"><span class="end-star">&#x25CE;</span><span class="endcap-ring ring-a"></span><span class="endcap-ring ring-b"></span><p>READY TO CREATE A LINK?</p><h2>One link.<br><em>Any coin they hold.</em></h2><a class="button dark" href="#/app">Get started ${arrow}</a></section></main>`)}
function appPage(){app.innerHTML=shell(`<main class="app-main app-simple">
<div class="app-top"><a href="#/" class="back">&larr; Home</a><div class="test-label"><i></i> MERCHANT</div></div>

<div class="app-head">
  <div class="app-head-copy">
    <h1>Get paid in crypto.</h1>
    <p>Set your payout once, create a link, and share it with your customer.</p>
  </div>
  <div class="app-wallet">
    <label class="wallet-choice-label">EVM wallet<select id="evm-wallet-choice" class="token-input" aria-label="Choose EVM wallet"></select></label>
    <button class="button dark" id="connect">${account?short(account):'Connect wallet'} &nearr;</button>
  </div>
  <div class="wallet-connected" id="merchant-account">${account?"<span>Merchant wallet</span>"+addressChip(account,"merchant address"):"No wallet connected."}</div>
</div>

<div class="app-cols">
  <section class="panel app-card">
    <h2 class="app-card-title"><span>1</span> Your account</h2>
    <p class="small-print" style="margin-top:-6px">Sign in with email or a supported wallet.</p>
    <form id="email-form" class="app-form">
      <label>Email (magic link, no password)<input class="token-input" type="email" id="email-address" autocomplete="email" placeholder="you@business.com" required></label>
      <button class="button dark wide" id="email-submit" type="submit">Send magic link</button>
      <div class="message" role="status" id="email-status">${emailAuth?'Email sign-in ready.':'Email sign-in not configured.'}</div>
      <button class="history-refresh" type="button" id="email-signout" hidden>Sign out</button>
    </form>
    <div class="wallet-signin">
      <button type="button" class="history-refresh" id="evm-signin">Sign in with Meta Earth / Arbitrum Sepolia wallet</button>
      <button type="button" class="history-refresh" id="tron-signin">Use Tron Nile wallet address</button>
      <input id="tron-wallet-input" class="token-input" placeholder="Tron Nile wallet address (T...)" style="display:none;margin-top:8px" />
      <button type="button" class="history-refresh" id="tron-wallet-apply" style="display:none;margin-top:8px">Use this Tron address</button>
      <p class="small-print" id="web3-signin-status" role="status">${web3Auth?'Wallet sign-in ready.':'Connect a wallet to verify ownership.'}</p>
    </div>
  </section>

  <section class="panel app-card">
    <h2 class="app-card-title"><span>2</span> Business profile</h2>
    <form id="profile-form" class="app-form profile-grid">
      <label>Business name<input id="profile-name" class="token-input" maxlength="60" placeholder="Business name" required></label>
      <label>Logo <span class="muted">(optional)</span><input id="profile-logo" class="token-input" type="file" accept="image/png,image/jpeg,image/webp"></label>
      <div id="profile-preview" class="profile-preview" hidden><span>&#10003;</span></div>
      <button class="button dark wide" type="submit" id="profile-save">Save profile</button>
      <div id="profile-message" class="message" role="status"></div>
      <div class="inline-actions">
        <button type="button" class="history-refresh" id="sync-merchant-account">Save to account</button>
        <button type="button" class="history-refresh" id="load-account-orders">Load account orders</button>
      </div>
      <div id="sync-account-status" class="small-print" role="status"></div>
      <div id="account-orders" class="small-print" aria-live="polite"></div>
    </form>
    <p class="small-print">Saved in this browser. Add your name and logo once.</p>
  </section>
</div>

<div class="app-cols app-cols-main">
  <section class="panel app-card">
    <div class="panel-head"><div><h2 class="demo-card-title"><span>3</span> Create payment link</h2></div></div>
    <form id="gateway-form" class="app-form">
      <label>Business name <input id="g-name" class="token-input" maxlength="60" placeholder="Your business" required /></label>
      <div class="demo-row">
        <label>You receive on
          <select id="g-receive-chain" class="token-input"><option>Meta Earth</option><option>Arbitrum Sepolia</option><option>Tron Nile</option></select>
        </label>
        <label>You receive
          <select id="g-receive-asset" class="token-input"><option>MEC</option><option>USDT</option><option>USDC</option></select>
        </label>
      </div>
      <label>Your receive wallet
        <div class="recovery-controls"><input id="g-wallet" class="token-input" placeholder="0x... / Tron address" required /><button type="button" id="g-use-wallet" class="history-refresh">Use connected</button></div>
      </label>
      <div class="inline-actions"><button type="button" class="history-refresh" id="g-verify-wallet">Sign once to verify wallet</button><span id="g-verify-status" class="small-print">Not verified.</span></div>
      <label>Product / reason <input id="g-product" class="token-input" maxlength="80" placeholder="Order #1043" required /></label>
      <details class="advanced-fields"><summary>More options <span>Webhook, order ID, metadata and redirects</span></summary><div class="advanced-fields-grid">
      <label>Webhook URL <span class="muted">(optional)</span><input id="g-webhook" class="token-input" placeholder="https://your-server.com/webhook" /></label>
      <label>External order ID <span class="muted">(optional)</span><input id="g-external-order" class="token-input" maxlength="128" placeholder="merchant-order-1043" /></label>
      <label>Metadata JSON <span class="muted">(optional)</span><input id="g-metadata" class="token-input" placeholder='{"cartId":"abc123"}' /></label>
      <div class="demo-row"><label>Success URL <span class="muted">(optional)</span><input id="g-success-url" class="token-input" type="url" placeholder="https://shop.example/success" /></label><label>Cancel URL <span class="muted">(optional)</span><input id="g-cancel-url" class="token-input" type="url" placeholder="https://shop.example/cart" /></label></div>
      <label>Checkout expires <span class="muted">(optional)</span><input id="g-expires-at" class="token-input" type="datetime-local" /></label>
      </div></details>
      <label>Amount
        <div class="amount-field"><input id="g-amount" type="number" min="0.000001" step="any" placeholder="0.00" required/><strong id="g-amount-unit">MEC</strong></div>
      </label>
      <div class="cost-line"><span>Kare gateway fee</span><b>0%</b></div>
      <p class="small-print">Payout is sent after the customer’s deposit is verified. Availability depends on configured network routes.</p>
      <button class="button dark wide" type="submit">Create payment link <span aria-hidden="true">↗</span></button>
    </form>
    <div id="g-message" class="message" role="status"></div>
  </section>

  <section class="panel app-card">
    <div class="panel-head"><div><span class="label">PAYMENT LINKS</span><h2>Your requests</h2></div>
      <button class="history-refresh" id="refresh-gateway-history">Refresh</button>
    </div>
    <div id="gateway-history" class="history-list" aria-live="polite"></div>
    <p class="small-print">Share a link with your customer. They choose a supported coin and chain, get an exact quote and deposit address, then pay. The watcher verifies supported transfers automatically; transaction-hash submission remains available as a fallback.</p>
  </section>
</div>



</main>`);setupWalletChoices();
const on=(id,ev,fn)=>{const el=document.querySelector(id); if(el) el[ev]=fn;};
on('#connect','onclick',connect); on('#profile-form','onsubmit',saveMerchantProfile); on('#sync-merchant-account','onclick',syncMerchantAccount); on('#load-account-orders','onclick',loadAccountOrders);
loadMerchantProfile(); setupEmailPanel(); setupWeb3Panel();
on('#check-me-pass','onclick',checkMePass);
const gForm=document.querySelector('#gateway-form');
if(gForm){
  const gAssets={ 'Meta Earth':['MEC','USDT','USDC'], 'Arbitrum Sepolia':['USDT'], 'Tron Nile':['USDT'] };
  const allChains=['Meta Earth','Arbitrum Sepolia','Tron Nile'];
  const gChain=document.querySelector('#g-receive-chain'); const gAsset=document.querySelector('#g-receive-asset'); const gUnit=document.querySelector('#g-amount-unit');
  gChain.replaceChildren(...allChains.map(c=>{const o=document.createElement('option');o.value=o.textContent=c;return o;}));
  const setGAssets=()=>{const list=gAssets[gChain.value]||['USDC','USDT','ETH']; gAsset.replaceChildren(...list.map(a=>{const o=document.createElement('option');o.value=o.textContent=a;return o;})); gUnit.textContent=gAsset.value||'';};
  const verifyStatus=document.querySelector('#g-verify-status');
  const invalidateWalletProof=()=>{verifyStatus.dataset.verified='';verifyStatus.dataset.signature='';verifyStatus.dataset.message='';verifyStatus.dataset.kind='';verifyStatus.textContent='Wallet details changed. Sign again to verify.';};
  gChain.onchange=()=>{setGAssets();invalidateWalletProof();}; gAsset.onchange=()=>{gUnit.textContent=gAsset.value||'';}; setGAssets();
  const gWallet=document.querySelector('#g-wallet'); gWallet.addEventListener('input',invalidateWalletProof); if(account && !gWallet.value) gWallet.value=account;
  on('#g-use-wallet','onclick',()=>{if(account)document.querySelector('#g-wallet').value=account; else {const m=document.querySelector('#g-message'); if(m) m.textContent='Connect an EVM wallet first, or paste your receive address.';}});
  on('#g-verify-wallet','onclick',async()=>{
    const st=document.querySelector('#g-verify-status'); const wallet=(document.querySelector('#g-wallet').value||'').trim(); const chain=document.querySelector('#g-receive-chain').value;
    try{
      if(chain==='Tron Nile'){
        if(!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(wallet)) throw Error('Enter a valid Tron address first.');
        const tron=window.tronLink?.tronWeb||window.tronWeb;if(!tron?.trx?.signMessageV2)throw Error('Install and unlock TronLink, then retry signature verification.');
        if(window.tronLink?.request)await window.tronLink.request({method:'tron_requestAccounts'});
        const connected=tron.defaultAddress?.base58;if(connected!==wallet)throw Error('Connected TronLink address must match the payout wallet address.');
        const msg=`Kare merchant wallet verification\nwallet:${wallet}\nchain:Tron Nile\ntime:${new Date().toISOString()}\nnonce:${hexlify(randomBytes(16))}`;
        st.textContent='Sign the verification message in TronLink. No transaction is requested.';const sig=await tron.trx.signMessageV2(msg);
        st.textContent='Tron Nile wallet signature verified locally: '+short(wallet);st.dataset.verified='yes';st.dataset.signature=sig;st.dataset.message=msg;st.dataset.kind='tron';return;
      }
      if(!isAddress(wallet)) throw Error('Enter a valid EVM receive wallet first.');
      if(!selectedWallet()) throw Error('Connect your EVM wallet to sign verification.');
      const provider=new BrowserProvider(selectedWallet()); await provider.send('eth_requestAccounts',[]);
      const expectedChain=chain==='Meta Earth'?400n:421614n;
      let currentNetwork=await provider.getNetwork();
      if(currentNetwork.chainId!==expectedChain){
        const targetChainId='0x'+expectedChain.toString(16);
        try{await provider.send('wallet_switchEthereumChain',[{chainId:targetChainId}]);}
        catch(error){
          const code=error.code??error.info?.error?.code;
          if(code!==4902)throw error;
          const details=chain==='Arbitrum Sepolia'
            ? {chainId:'0x66eee',chainName:'Arbitrum Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://sepolia-rollup.arbitrum.io/rpc'],blockExplorerUrls:['https://sepolia.arbiscan.io']}
            : network;
          await provider.send('wallet_addEthereumChain',[details]);
          await provider.send('wallet_switchEthereumChain',[{chainId:targetChainId}]);
        }
        currentNetwork=await provider.getNetwork();
      }
      if(currentNetwork.chainId!==expectedChain)throw Error('Switch MetaMask to '+chain+' to sign.');
      const signer=await provider.getSigner(); const signerAddr=await signer.getAddress();
      if(signerAddr.toLowerCase()!==wallet.toLowerCase()) throw Error('Connected wallet does not match receive wallet. Connect the same wallet, then sign.');
      const msg=`Kare merchant wallet verification\nwallet:${signerAddr}\nchain:${chain}\ntime:${new Date().toISOString()}\nnonce:${hexlify(randomBytes(16))}`;
      st.textContent='Sign the verification message in your wallet...';
      const sig=await signer.signMessage(msg);
      st.textContent='Wallet verified by signature: '+short(signerAddr); st.dataset.verified='yes'; st.dataset.signature=sig; st.dataset.message=msg; st.dataset.kind='evm';
    }catch(e){st.textContent=e.shortMessage||e.message; st.dataset.verified='no';}
  });
  const gName=document.querySelector('#g-name'); const prof=readProfile(localStorage,location.origin); if(gName && prof?.name && !gName.value) gName.value=prof.name;
  const savedMerchantId=localStorage.getItem('kare.gateway.merchantId');
  if(savedMerchantId){const credentials=document.createElement('div');credentials.className='small-print';const rotateButton=document.createElement('button');rotateButton.type='button';rotateButton.className='history-refresh';rotateButton.textContent='Rotate exposed credentials';const result=document.createElement('div');result.setAttribute('role','status');rotateButton.onclick=async()=>{rotateButton.disabled=true;result.textContent='Rotating credentials...';try{const token=await emailAuth?.accessToken();if(!token)throw Error('Sign in again to rotate credentials.');const response=await fetch('/api/merchant/credentials/rotate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({merchantId:savedMerchantId})});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not rotate credentials.');localStorage.setItem('kare.gateway.apiKey.'+savedMerchantId,data.apiKey);localStorage.setItem('kare.gateway.webhookSecret.'+savedMerchantId,data.webhookSecret);result.textContent='New API key: '+data.apiKey+' | New webhook secret: '+data.webhookSecret+' | Old credentials are invalid. Save these new values securely.';rotateButton.textContent='Credentials rotated';}catch(error){result.textContent=error.message;rotateButton.disabled=false;}};credentials.append(rotateButton,result);gForm.append(credentials);addTestWebhookButton(gForm,savedMerchantId);}
  gForm.onsubmit=createGatewayRequest;
  on('#refresh-gateway-history','onclick',renderGatewayHistory);
  renderGatewayHistory();
}
const inv=document.querySelector('#invoice-form');
if(inv){inv.onsubmit=createInvoice;on('#deploy','onclick',deployContract);on('#import-contract','onclick',importContract);on('#recover-invoice','onclick',recoverInvoice);on('#refresh-history','onclick',renderHistory);on('#asset','onchange',()=>{const isToken=document.querySelector('#asset').value==='token';document.querySelector('#token-field').hidden=!isToken;document.querySelector('#amount-unit').textContent=isToken?'TEST kUSD':'TEST MEC'});on('#deploy-swap','onclick',deploySwap);on('#seed-swap','onclick',seedSwap);on('#deploy-token','onclick',deployToken);on('#faucet-token','onclick',mintTestToken);on('#revoke-token','onclick',revokeTestToken);renderHistory();}
}
const short=a=>a.slice(0,6)+'...'+a.slice(-4);
async function connect(){try{if(!selectedWallet())throw Error('Install an EVM wallet such as MetaMask to continue.');const provider=new BrowserProvider(selectedWallet());if(account)await switchWallet();else await provider.send('eth_requestAccounts',[]);try{await provider.send('wallet_switchEthereumChain',[{chainId:'0x190'}])}catch(e){if(e.code===4902||e.info?.error?.code===4902)await provider.send('wallet_addEthereumChain',[network]);else throw e}account=await (await provider.getSigner()).getAddress();appPage();}catch(e){show(e.shortMessage||e.message)}}
function setupEmailPanel(){const form=document.querySelector('#email-form'),input=document.querySelector('#email-address'),status=document.querySelector('#email-status'),button=document.querySelector('#email-submit'),out=document.querySelector('#email-signout');
 if(!emailAuth){input.disabled=true;button.disabled=true;return}const refresh=async()=>{const user=await emailAuth.currentUser();if(!status.isConnected)return;status.textContent=user?'Signed in as '+(user.email||'wallet account')+'. Your local merchant profile is separate.':'Not signed in.';out.hidden=!user;};
 form.onsubmit=async e=>{e.preventDefault();button.disabled=true;try{await emailAuth.requestLink(input.value,location.href);status.textContent='If your address is eligible, a sign-in link has been sent. Open it in this same browser.'}catch(err){status.textContent=err.message}finally{button.disabled=false}};
 out.onclick=async()=>{out.disabled=true;try{await fetch('/api/auth/session',{method:'DELETE',credentials:'same-origin'});await emailAuth.signOut();await refresh()}catch(err){status.textContent=err.message}finally{out.disabled=false}};refresh().catch(()=>{if(status.isConnected)status.textContent='Unable to check sign-in status.'});
}
function setupWeb3Panel(){const evm=document.querySelector('#evm-signin'),tron=document.querySelector('#tron-signin'),tronInput=document.querySelector('#tron-wallet-input'),tronApply=document.querySelector('#tron-wallet-apply'),status=document.querySelector('#web3-signin-status');
  if(tron){tron.onclick=()=>{tronInput.style.display='block'; tronApply.style.display='inline-flex'; tronInput.focus();};}
  if(tronApply){tronApply.onclick=()=>{const v=(tronInput.value||'').trim(); if(!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(v)){status.textContent='Enter a valid Tron Nile address (starts with T).'; return;} const gw=document.querySelector('#g-wallet'); const gc=document.querySelector('#g-receive-chain'); if(gw) gw.value=v; if(gc){gc.value='Tron Nile'; gc.dispatchEvent(new Event('change'));} status.textContent='Tron wallet address saved for payout setup: '+v.slice(0,6)+'...'+v.slice(-4);};}
  if(!web3Auth){if(evm)evm.onclick=async()=>{try{status.textContent='Connect your EVM wallet...'; if(!selectedWallet()) throw Error('Install an EVM wallet (ME/MetaMask/Rabby etc.) first.'); await selectedWallet().request({method:'eth_requestAccounts'}); status.textContent='EVM wallet connected. You can save profile and create a payment link.';}catch(e){status.textContent=e.message}}; return;}
  async function run(kind){evm.disabled=true;try{status.textContent='Review the sign-in message in your wallet. No transaction is requested.';if(kind==='ethereum')await web3Auth.signInEvm(selectedWallet(),location.href);status.textContent='Signed in with wallet. Email accounts are separate.';setupEmailPanel()}catch(e){status.textContent=e.message}finally{evm.disabled=false}}evm.onclick=()=>run('ethereum');}
function loadMerchantProfile(){const p=readProfile(localStorage,location.origin);if(!p)return;document.querySelector('#profile-name').value=p.name;document.querySelector('#profile-asset').value=p.asset;const assetSelect=document.querySelector('#asset');assetSelect.value=p.asset==='kUSD'?'token':'native';document.querySelector('#token-field').hidden=p.asset!=='kUSD';document.querySelector('#amount-unit').textContent=p.asset==='kUSD'?'TEST kUSD':'TEST MEC';document.querySelector('#profile-message').textContent='Local profile verified for '+short(p.address)+'. Create payment requests with this wallet; profile does not authenticate a merchant.';const preview=document.querySelector('#profile-preview');if(p.logo){const img=document.createElement('img');img.src=p.logo;img.alt='Business logo';preview.replaceChildren(img)}else preview.textContent=p.name.slice(0,1).toUpperCase();preview.hidden=false}
async function loadAccountOrders(){const el=document.querySelector('#account-orders');if(!merchantBackend){el.textContent='Merchant backend is not configured.';return}el.textContent='LoadingÃ¢â‚¬Â¦';try{const rows=await merchantBackend.listOrders();el.textContent='';if(!rows.length){el.textContent='No saved account orders.';return}for(const row of rows){const item=document.createElement('p');item.textContent=`${row.invoice_id} Ã‚Â· ${row.amount_base_units} base units Ã‚Â· ${row.status} `;if(row.status==='pending'){const verify=document.createElement('button');verify.type='button';verify.className='history-refresh';verify.textContent='Verify on testnet Ã¢â€ â€”';verify.onclick=async()=>{verify.disabled=true;try{const result=await merchantBackend.verifyOrder(row.id);verify.textContent=result.status==='confirmed'?'Confirmed Ã‚Â· webhook queued':result.status; if(result.status!=='confirmed')verify.disabled=false}catch(e){verify.textContent=e.message;verify.disabled=false}};item.append(verify)}el.append(item)}}catch(e){el.textContent=e.message}}
async function syncMerchantAccount(){const status=document.querySelector('#sync-account-status');if(!merchantBackend){status.textContent='Merchant backend is not configured.';return}try{await merchantBackend.saveAccount(document.querySelector('#profile-name').value.trim());status.textContent='Business name saved to your signed-in account. Wallet and logo remain separate.'}catch(e){status.textContent=e.message}}
async function saveMerchantProfile(e){e.preventDefault();const msg=document.querySelector('#profile-message'),btn=document.querySelector('#profile-save');btn.disabled=true;try{
 if(!selectedWallet())throw Error('Connect an EVM wallet first.');const provider=new BrowserProvider(selectedWallet());await provider.send('eth_requestAccounts',[]);await requireMeTestnet(provider);const signer=await provider.getSigner(),owner=await signer.getAddress();
 const name=document.querySelector('#profile-name').value.trim(),asset=document.querySelector('#profile-asset').value,file=document.querySelector('#profile-logo').files[0];let logo=readProfile(localStorage,location.origin)?.logo||null;
 if(file){if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>100000)throw Error('Logo must be PNG, JPEG or WebP under 100 KB.');logo=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not read logo.'));r.readAsDataURL(file)})}
 const p={version:1,origin:location.origin,name,address:owner,asset,nonce:hexlify(randomBytes(16)),issuedAt:Date.now(),logo};const message=profileChallenge(p);msg.textContent='Sign the local profile message in your wallet. No transaction or token approval is requested.';p.signature=await signer.signMessage(message);await requireMeTestnet(provider);const accounts=await selectedWallet().request({method:'eth_accounts'});if(!sameAccount(accounts[0],owner))throw Error('Wallet changed while signing. Please try again.');localStorage.setItem(PROFILE_KEY,JSON.stringify(p));if(!readProfile(localStorage,location.origin))throw Error('Signature could not be verified.');loadMerchantProfile();
 }catch(err){msg.textContent=err.shortMessage||err.message}finally{btn.disabled=false}}
async function checkMePass(){
 const button=document.querySelector('#check-me-pass'), status=document.querySelector('#me-pass-status');
 button.disabled=true; status.textContent='Requesting address from ME PassÃ¢â‚¬Â¦';
 const probe=createMePassProbe(window); mePassProbe=probe;
 try{const result=await probe.getAddress();if(status.isConnected)status.textContent='ME Pass returned address: '+result.address+'. Address only; payment signing is not connected or verified.'}
 catch(err){if(status.isConnected)status.textContent=err.message}
 finally{probe.dispose();if(mePassProbe===probe)mePassProbe=null;if(button.isConnected)button.disabled=false}
}
function show(t){const el=document.querySelector('#message');if(el)el.textContent=t;}
async function importContract(){const msg=document.querySelector('#deploy-message');try{if(configuredAddress)throw Error('This build has a fixed contract address; the environment setting takes precedence.');if(!selectedWallet())throw Error('Connect an EVM wallet first.');const p=new BrowserProvider(selectedWallet());if((await p.getNetwork()).chainId!==400n)throw Error('Switch to ME Testnet first.');const address=document.querySelector('#existing-contract').value.trim();await verifyKareContract(p,address);localStorage.setItem('kare.testnet.contract',getAddress(address));appPage();document.querySelector('#deploy-message').textContent='Verified contract saved in this browser: '+getAddress(address)}catch(e){msg.textContent=e.shortMessage||e.message}}
async function recoverInvoice(){const msg=document.querySelector('#recover-message');try{if(!selectedWallet())throw Error('Connect an EVM wallet first.');const contractAddress=activeAddress();if(!isAddress(contractAddress))throw Error('Deploy or import the settlement contract first.');const hash=document.querySelector('#recover-hash').value.trim();if(!/^0x[0-9a-fA-F]{64}$/.test(hash))throw Error('Enter a valid 32-byte transaction hash.');const p=new BrowserProvider(selectedWallet());await p.send('eth_requestAccounts',[]);if((await p.getNetwork()).chainId!==400n)throw Error('Switch to ME Testnet first.');await verifyKareContract(p,contractAddress);msg.textContent='Checking transaction and on-chain invoiceÃ¢â‚¬Â¦';const receipt=await p.getTransactionReceipt(hash);const c=new Contract(contractAddress,abi,p);const found=receiptInvoiceId(receipt,contractAddress,c.interface);const invoice=await c.invoices(found.id);const wallet=await(await p.getSigner()).getAddress();if(found.merchant.toLowerCase()!==wallet.toLowerCase()||invoice.merchant.toLowerCase()!==wallet.toLowerCase())throw Error('The connected wallet is not the merchant for this request.');addHistory(localStorage,{id:found.id,contract:getAddress(contractAddress),merchant:getAddress(wallet),transactionHash:hash});msg.textContent='Request recovered. Its current status is shown above.';renderHistory()}catch(e){msg.textContent=e.shortMessage||e.message}}
async function deployContract(){const msg=document.querySelector('#deploy-message'),btn=document.querySelector('#deploy');try{if(configuredAddress)throw Error('A contract address is already configured in the environment.');if(!selectedWallet())throw Error('Install an EVM wallet first.');const provider=new BrowserProvider(selectedWallet());await provider.send('eth_requestAccounts',[]);await requireMeTestnet(provider);btn.disabled=true;msg.textContent='Review the testnet deployment in your walletÃ¢â‚¬Â¦';const signer=await provider.getSigner();const contract=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy();const tx=contract.deploymentTransaction();msg.textContent='Deployment submitted: '+tx.hash+'. Waiting for confirmationÃ¢â‚¬Â¦';await contract.waitForDeployment();const address=await contract.getAddress();await verifyKareContract(provider,address);try{localStorage.setItem('kare.testnet.contract',address)}catch{throw Error('Contract deployed at '+address+' but browser storage is unavailable. Save the address and transaction hash: '+tx.hash)}appPage();document.querySelector('#deploy-message').textContent='Deployed on ME Testnet: '+address+' Ã‚Â· Transaction: '+tx.hash;}catch(err){msg.textContent=err.shortMessage||err.message;btn.disabled=false}}
async function swapSetupSigner(){
 if(!selectedWallet())throw Error('Connect an EVM wallet first.');const p=new BrowserProvider(selectedWallet());await p.send('eth_requestAccounts',[]);
 if((await p.getNetwork()).chainId!==400n||(await p.getBlock(0))?.hash?.toLowerCase()!=='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a')throw Error('Switch to verified ME Testnet.');
 const signer=await p.getSigner();return {p,signer,owner:await signer.getAddress()};
}
async function checkSetupAccount(p,owner){const accounts=await selectedWallet().request({method:'eth_accounts'});if(!sameAccount(accounts[0],owner)||(await p.getNetwork()).chainId!==400n||(await p.getBlock(0))?.hash?.toLowerCase()!=='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a')throw Error('Wallet or network changed. Stop and review the addresses already deployed.');}
async function deploySwap(){
 const msg=document.querySelector('#swap-setup-message'),button=document.querySelector('#deploy-swap');button.disabled=true;let deployed=[];
 try{if(validSwapConfig(environmentSwapConfig))throw Error('This build has a fixed swap configuration. Remove it before setting up a different route.');const {p,signer,owner}=await swapSetupSigner();const settlementAddress=activeAddress();if(!isAddress(settlementAddress))throw Error('Set up a Kare settlement contract first.');await verifyKareContract(p,settlementAddress);
 const deploy=async(label,artifact,args=[])=>{await checkSetupAccount(p,owner);msg.textContent=label+': confirm deployment in your wallet. '+deployed.join(' Ã‚Â· ');const c=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy(...args);await c.waitForDeployment();const addr=await c.getAddress();deployed.push(label+': '+addr);msg.textContent=deployed.join(' Ã‚Â· ');return c};
 const input=await deploy('Input test token',tokenArtifact),router=await deploy('Mock router',mockRouterArtifact),adapter=await deploy('Swap adapter',swapPayArtifact,[settlementAddress,await router.getAddress()]);
 await checkSetupAccount(p,owner);const routerCode=await p.getCode(await router.getAddress());if(routerCode.toLowerCase()!==mockRouterArtifact.deployedBytecode.toLowerCase())throw Error('Deployed router code does not match.');
 const cfg={adapter:await adapter.getAddress(),router:await router.getAddress(),inputToken:await input.getAddress(),routerCodeHash:keccak256(routerCode)};
 localStorage.setItem('kare.testnet.swap',JSON.stringify(cfg));msg.textContent='Saved test route. '+deployed.join(' Ã‚Â· ')+'. Next: seed the router with the settlement test token; mint the input token to the payer using the kUSD mint field. This route is local to this browser.';
 }catch(e){msg.textContent=(e.shortMessage||e.message)+(deployed.length?' Already deployed: '+deployed.join(' Ã‚Â· '):'')}finally{button.disabled=false}
}
async function seedSwap(){const msg=document.querySelector('#swap-setup-message'),button=document.querySelector('#seed-swap');button.disabled=true;try{
 const {p,signer,owner}=await swapSetupSigner(),cfg=activeSwapConfig(),settlementAddress=activeAddress(),out=testTokenAddress();if(!isAddress(out))throw Error('Deploy or configure the output test token first.');await verifyKareContract(p,settlementAddress);await verifySwapConfig(p,settlementAddress,out,cfg);
 const code=await p.getCode(cfg.router);if(code.toLowerCase()!==mockRouterArtifact.deployedBytecode.toLowerCase())throw Error('Only the Kare mock router can be seeded from this button.');
 const token=new Contract(out,tokenAbi,signer),amount=parseUnits('100',6);if(await token.balanceOf(owner)<amount)throw Error('Mint at least 100 settlement test kUSD to this wallet first.');await checkSetupAccount(p,owner);
 msg.textContent='Confirm transfer of 100 valueless test kUSD to the mock router. Anyone can swap against this test liquidity.';const tx=await token.transfer(cfg.router,amount);await tx.wait();msg.textContent='Mock router seeded. Transaction: '+tx.hash+'. This is test-only, not real liquidity.';
 }catch(e){msg.textContent=e.shortMessage||e.message}finally{button.disabled=false}}
async function deployToken(){const msg=document.querySelector('#token-message'),btn=document.querySelector('#deploy-token');try{if(!selectedWallet())throw Error('Install an EVM wallet first.');const p=new BrowserProvider(selectedWallet());await p.send('eth_requestAccounts',[]);await requireMeTestnet(p);btn.disabled=true;msg.textContent='Review token deployment in your walletÃ¢â‚¬Â¦';const token=await new ContractFactory(tokenArtifact.abi,tokenArtifact.bytecode,await p.getSigner()).deploy();const hash=token.deploymentTransaction().hash;msg.textContent='Submitted: '+hash+'. Waiting for confirmationÃ¢â‚¬Â¦';await token.waitForDeployment();const address=await token.getAddress();await verifyTestToken(p,address);try{localStorage.setItem('kare.testnet.token',address)}catch{throw Error('Token deployed at '+address+' but could not save locally. Transaction: '+hash)}appPage();document.querySelector('#token-message').textContent='Test token deployed: '+address+' Ã‚Â· Transaction: '+hash}catch(e){msg.textContent=e.shortMessage||e.message;btn.disabled=false}}
async function revokeTestToken(){const msg=document.querySelector('#token-message');try{if(!selectedWallet())throw Error('Install an EVM wallet first.');const p=new BrowserProvider(selectedWallet());await p.send('eth_requestAccounts',[]);if((await p.getNetwork()).chainId!==400n)throw Error('Switch your wallet to ME Testnet first.');const token=document.querySelector('#mint-token-address').value.trim();const spender=activeAddress();await verifyTestToken(p,token);await verifyKareContract(p,spender);msg.textContent='Confirm the approval revocation in your walletÃ¢â‚¬Â¦';const tx=await new Contract(token,tokenAbi,await p.getSigner()).approve(spender,0);msg.textContent='Revocation submitted: '+tx.hash+'. Waiting for confirmationÃ¢â‚¬Â¦';await tx.wait();msg.textContent='Approval revoked. Transaction: '+tx.hash}catch(e){msg.textContent=e.shortMessage||e.message}}
async function mintTestToken(){const msg=document.querySelector('#token-message');try{if(!selectedWallet())throw Error('Install an EVM wallet first.');const p=new BrowserProvider(selectedWallet());await p.send('eth_requestAccounts',[]);if((await p.getNetwork()).chainId!==400n)throw Error('Switch your wallet to ME Testnet first.');const token=document.querySelector('#mint-token-address').value.trim();await verifyTestToken(p,token);try{localStorage.setItem('kare.testnet.token',getAddress(token))}catch{}msg.textContent='Confirm the test-token mint in your walletÃ¢â‚¬Â¦';const tx=await new Contract(token,tokenAbi,await p.getSigner()).faucet();msg.textContent='Submitted: '+tx.hash+'. Waiting for confirmationÃ¢â‚¬Â¦';await tx.wait();msg.textContent='1,000 valueless test kUSD minted. Transaction: '+tx.hash}catch(e){msg.textContent=e.shortMessage||e.message}}
const GATEWAY_HISTORY_KEY='kare.gateway.orders';
function addTestWebhookButton(form,merchantId){
  if(!form||!merchantId||form.querySelector('[data-kare-webhook-test]'))return;
  const button=document.createElement('button');button.type='button';button.className='history-refresh';button.dataset.kareWebhookTest='';button.textContent='Send test webhook';
  const result=document.createElement('span');result.className='small-print';result.setAttribute('role','status');
  button.onclick=async()=>{button.disabled=true;result.textContent=' Queuing signed test event…';try{const token=await emailAuth?.accessToken();if(!token)throw Error('Sign in again to test the webhook.');const response=await fetch('/api/webhooks/test',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({merchantId})});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not queue webhook test.');result.textContent=' Test event '+data.eventId+' queued. Keep the webhook worker running, then refresh delivery status.';}catch(error){result.textContent=' '+error.message;}finally{button.disabled=false;}};
  const refresh=document.createElement('button');refresh.type='button';refresh.className='history-refresh';refresh.textContent='Refresh webhook deliveries';
  const deliveryList=document.createElement('div');deliveryList.className='small-print';deliveryList.setAttribute('aria-live','polite');
  refresh.onclick=async()=>{refresh.disabled=true;deliveryList.textContent='Loading webhook delivery records…';try{const token=await emailAuth?.accessToken();if(!token)throw Error('Sign in again to view webhook deliveries.');const response=await fetch('/api/webhooks/recent',{headers:{authorization:'Bearer '+token}});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not load webhook deliveries.');deliveryList.replaceChildren();if(!data.items?.length){deliveryList.textContent='No webhook events yet.';return;}for(const item of data.items){const line=document.createElement('p');const d=item.delivery||{};line.textContent=`${item.event?.type||'event'} · ${d.delivered?'delivered':d.failed?'failed':'queued'} · attempts ${d.attempts||0}${d.external?.status?' · HTTP '+d.external.status:''}${d.lastError?' · '+d.lastError:''}`;deliveryList.append(line);}}catch(error){deliveryList.textContent=error.message;}finally{refresh.disabled=false;}};
  form.append(button,result,refresh,deliveryList);
}
function readGatewayHistory(storage){try{const v=JSON.parse(storage.getItem(GATEWAY_HISTORY_KEY)||'[]');return Array.isArray(v)?v.filter(x=>x&&typeof x.id==='string').slice(0,20):[]}catch{return []}}
function addGatewayHistory(storage,item){const items=readGatewayHistory(storage).filter(x=>x.id!==item.id);items.unshift(item);storage.setItem(GATEWAY_HISTORY_KEY,JSON.stringify(items.slice(0,20)));}
async function appendLedgerPanel(row,orderId){
  const panel=document.createElement('details');panel.className='small-print order-expansion order-ledger';
  const heading=document.createElement('summary');heading.textContent='Ledger reconciliation';
  const body=document.createElement('div');body.textContent='Loading reconciliation…';panel.append(heading,body);row.append(panel);
  try{
    const merchantId=localStorage.getItem('kare.gateway.merchantId')||'';
    const apiKey=merchantId?localStorage.getItem('kare.gateway.apiKey.'+merchantId):'';
    if(!apiKey){body.textContent='Merchant API key unavailable in this browser. Sign in and recreate or reload this merchant session.';return;}
    const response=await fetch('/api/ledger?orderId='+encodeURIComponent(orderId),{headers:{authorization:'Bearer '+apiKey}});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Could not load ledger reconciliation.');
    const r=result.reconciliation;
    body.replaceChildren();
    const status=document.createElement('p');status.textContent=`Status: ${r.status} · Balanced journals: ${r.balanced?'yes':'no'} · Source matched: ${r.sourceMatched?'yes':'no'} · Payout matched: ${r.payoutMatched?'yes':'no'}`;body.append(status);
    for(const entry of r.entries){
      const line=document.createElement('p');
      line.textContent=`${entry.kind} · ${entry.amount} ${entry.asset} on ${entry.chain} · tx ${entry.txHash||'pending'} · ${entry.postings.map(posting=>`${posting.side} ${posting.amount} (${posting.account})`).join(' / ')}`;
      body.append(line);
    }
    if(!r.entries.length){const empty=document.createElement('p');empty.textContent='No verified deposit or confirmed payout journal has been posted yet.';body.append(empty);}
  }catch(error){body.textContent=error.message;}
}
async function renderGatewayHistory(){
  const list=document.querySelector('#gateway-history'); if(!list) return;
  let items=[]; try{items=readGatewayHistory(localStorage)}catch{}
  list.replaceChildren();
  if(!items.length){list.textContent='No payment links yet.';return}
  for(const item of items){
    const row=document.createElement('article'); row.className='history-row gateway-order';
    const details=document.createElement('div'); details.className='gateway-order-info';
    const heading=document.createElement('div');heading.className='gateway-order-heading';const title=document.createElement('strong');title.textContent=(item.amount||'?')+' '+(item.receiveAsset||'');const product=document.createElement('span');product.className='gateway-order-product';product.textContent=item.product||'Payment request';heading.append(title,product);
    const status=document.createElement('span'); status.className='history-status'; status.textContent='Checkingâ€¦';
    const meta=document.createElement('div'); meta.className='small-print'; meta.textContent='Receive: '+(item.receiveAsset||'')+' on '+(item.receiveChain||'');
    details.append(heading,status,meta);
    const actions=document.createElement('div');actions.className='gateway-order-actions';
    const link=document.createElement('a'); const url=new URL(location.href); url.hash='/pay/g/'+item.id; link.href=url.href; link.textContent='Open checkout'; link.className='history-link';
    const copy=document.createElement('button'); copy.type='button'; copy.className='history-refresh'; copy.textContent='Copy link'; copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href); copy.textContent='Copied âœ“'; setTimeout(()=>{if(copy.isConnected)copy.textContent='Copy link'},1500)}catch{copy.textContent='Copy failed'}};
    actions.append(link,copy);const timeline=document.createElement('details');timeline.className='small-print order-expansion order-timeline';const timelineTitle=document.createElement('summary');timelineTitle.textContent='Order activity';const timelineList=document.createElement('ol');timeline.append(timelineTitle,timelineList);row.append(details,actions,timeline);list.append(row);appendLedgerPanel(row,item.id);
    try{const r=await fetch('/api/orders/'+encodeURIComponent(item.id)); const d=await r.json(); if(!r.ok) throw Error(d.error||'Not found'); const o=d.order||{}; status.textContent=(o.status||'pending') + (o.fromChain?` · paid from ${o.fromChain} ${o.fromAsset||''}`:''); title.textContent=(o.amount||item.amount)+' '+(o.payoutAsset||item.receiveAsset);product.textContent=o.product||item.product||'Payment request';const hashShort=h=>h?String(h).slice(0,10)+'…'+String(h).slice(-6):'pending';const delivery=o.lastWebhook?.delivery;meta.textContent=`Receive ${o.payoutAsset||item.receiveAsset} on ${o.payoutChain||item.receiveChain}`;for(const event of o.events||[]){const li=document.createElement('li');const at=event.at?new Date(event.at).toLocaleString():'';li.textContent=[at,event.type,event.reason,event.sourceTxHash&&hashShort(event.sourceTxHash),event.fillTxHash&&hashShort(event.fillTxHash)].filter(Boolean).join(' · ');timelineList.append(li)}if(['failed','retry_queued'].includes(o.status)){const merchantId=localStorage.getItem('kare.gateway.merchantId')||'';const apiKey=merchantId?localStorage.getItem('kare.gateway.apiKey.'+merchantId):'';if(apiKey){const retry=document.createElement('button');retry.type='button';retry.className='history-refresh';retry.textContent='Retry payout';retry.onclick=async()=>{retry.disabled=true;try{const response=await fetch('/api/orders/retry',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+apiKey},body:JSON.stringify({orderId:item.id})});const result=await response.json();if(!response.ok)throw Error(result.error||'Retry failed.');retry.textContent='Payout requeued';status.textContent='detected · waiting for solver';}catch(error){retry.textContent=error.message;retry.disabled=false;}};actions.append(retry);}}}
    catch(e){status.textContent='Status unavailable';}
  }
}
async function createGatewayRequest(e){
  e.preventDefault(); const msg=document.querySelector('#g-message'); const btn=e.submitter||document.querySelector('#gateway-form button[type="submit"]');
  try{
    btn&&(btn.disabled=true); msg.textContent='Saving merchant setup...';
    const name=document.querySelector('#g-name').value.trim();
    const payoutChain=document.querySelector('#g-receive-chain').value;
    const payoutAsset=document.querySelector('#g-receive-asset').value;
    const payoutWallet=document.querySelector('#g-wallet').value.trim();
    const webhookUrl=(document.querySelector('#g-webhook')?.value||'').trim();
    if(document.querySelector('#g-verify-status')?.dataset.verified!=='yes') throw Error('Sign the wallet verification message before creating a payment link.');
    const product=document.querySelector('#g-product').value.trim();
    const amount=String(document.querySelector('#g-amount').value).trim();
    let metadata={};const metadataText=(document.querySelector('#g-metadata')?.value||'').trim();if(metadataText){try{metadata=JSON.parse(metadataText);if(!metadata||Array.isArray(metadata)||typeof metadata!=='object')throw Error();}catch{throw Error('Metadata must be a valid JSON object.');}}
    const expiresLocal=document.querySelector('#g-expires-at')?.value||'';const expiresAt=expiresLocal?new Date(expiresLocal).toISOString():'';if(expiresAt&&Date.parse(expiresAt)<=Date.now())throw Error('Checkout expiry must be in the future.');
    const login = payoutChain==='Tron Nile' ? 'Tron Nile wallet' : (payoutChain==='Meta Earth' ? 'Meta Earth wallet' : 'Arbitrum Sepolia wallet');
    const sessionToken=await emailAuth?.accessToken(); if(!sessionToken)throw Error('Sign in with email or a supported wallet before creating merchant setup.');
    const prof=readProfile(localStorage,location.origin);
    const proofStatus=document.querySelector('#g-verify-status');
    const setupRes=await fetch('/api/merchant-setup',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+sessionToken},body:JSON.stringify({login,name,payoutChain,payoutAsset,payoutWallet,webhookUrl,logo:prof?.logo||'',walletProof:{kind:proofStatus.dataset.kind||'evm',message:proofStatus.dataset.message,signature:proofStatus.dataset.signature}})});
    const setupCt=(setupRes.headers.get('content-type')||'');
    const setup=setupCt.includes('application/json')?await setupRes.json():{};
    if(!setupRes.ok) throw Error(setup.error||'Setup failed. Please refresh and try again.');
    const merchantId=setup.merchant?.id; if(!merchantId) throw Error('Merchant setup missing id');
    addTestWebhookButton(document.querySelector('#gateway-form'),merchantId);
    try{localStorage.setItem('kare.gateway.merchantId',merchantId); localStorage.setItem('kare.gateway.profile', JSON.stringify({name,payoutChain,payoutAsset,payoutWallet,webhookUrl})); if(setup.webhookSecret)localStorage.setItem('kare.gateway.webhookSecret.'+merchantId,setup.webhookSecret); if(setup.apiKey)localStorage.setItem('kare.gateway.apiKey.'+merchantId,setup.apiKey);}catch{}
    msg.textContent='Creating payment link...';
    const orderId=(document.querySelector('#g-external-order')?.value||'').trim();
    const orderRes=await fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+(setup.apiKey||''),'idempotency-key':crypto.randomUUID()},body:JSON.stringify({merchantId,product,amount,orderId,metadata,successUrl:(document.querySelector('#g-success-url')?.value||'').trim(),cancelUrl:(document.querySelector('#g-cancel-url')?.value||'').trim(),expiresAt})});
    const orderCt=(orderRes.headers.get('content-type')||'');
    const orderData=orderCt.includes('application/json')?await orderRes.json():{};
    if(!orderRes.ok) throw Error(orderData.error||'Order creation failed. Please refresh and try again.');
    const order=orderData.order; const url=new URL(location.href); url.hash='/pay/g/'+order.id;
    try{
      addGatewayHistory(localStorage,{id:order.id,product,amount,receiveChain:payoutChain,receiveAsset:payoutAsset,createdAt:order.createdAt});
      localStorage.setItem('kare.gateway.order.'+order.id, JSON.stringify({order:{...order, merchant:{id:merchantId,name,payoutChain,payoutAsset,payoutWallet,logo:(readProfile(localStorage,location.origin)?.logo||'')}}, assets:{'Meta Earth':['MEC','USDT','USDC'],'Arbitrum Sepolia':['USDT'],'Tron Nile':['USDT']}, sourceChains:['Meta Earth','Arbitrum Sepolia','Tron Nile']}));
    }catch{}
    msg.innerHTML='';
    const box=document.createElement('div'); box.className='success-card';
    const successTitle=document.createElement('strong');successTitle.textContent='Payment link created';
    const caption=document.createElement('p'); caption.textContent='Share this link with your customer. You receive '+payoutAsset+' on '+payoutChain+' after the payment is verified.';
    const details=document.createElement('details'); details.className='link-details'; const summary=document.createElement('summary'); summary.textContent='View full payment link'; const code=document.createElement('code'); code.textContent=url.href; details.append(summary,code);
    const copy=document.createElement('button'); copy.textContent='Copy payment link'; copy.className='copy'; copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href); copy.textContent='Copied ?'}catch{copy.textContent='Copy failed'}};
    const qrWrap=document.createElement('div'); qrWrap.className='qr-wrap'; const canvas=document.createElement('canvas'); const qrText=document.createElement('p'); qrText.textContent=['localhost','127.0.0.1'].includes(url.hostname)?'QR points to localhost.':'Scan to open checkout.'; try{await QRCode.toCanvas(canvas,url.href,{width:150,margin:2,color:{dark:'#173629',light:'#ffffff'}}); qrWrap.append(canvas,qrText);}catch{qrText.textContent='QR unavailable; copy link instead.'; qrWrap.append(qrText);}
    box.append(successTitle,caption,details,copy,qrWrap); msg.append(box);
    const key=document.createElement('p');key.className='small-print';key.textContent='Merchant API key (save now): '+(setup.apiKey||'');box.append(key);
    const secret=document.createElement('p');secret.className='small-print';secret.textContent='Webhook signing secret (save now): '+(setup.webhookSecret||'');box.append(secret);
    const rotate=document.createElement('button');rotate.type='button';rotate.className='history-refresh';rotate.textContent='Rotate exposed credentials';
    const rotateStatus=document.createElement('p');rotateStatus.className='small-print';
    rotate.onclick=async()=>{rotate.disabled=true;rotateStatus.textContent='Rotating credentials...';try{const token=await emailAuth?.accessToken();if(!token)throw Error('Sign in again to rotate credentials.');const response=await fetch('/api/merchant/credentials/rotate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({merchantId})});const data=await response.json();if(!response.ok)throw Error(data.error||'Could not rotate credentials.');localStorage.setItem('kare.gateway.apiKey.'+merchantId,data.apiKey);localStorage.setItem('kare.gateway.webhookSecret.'+merchantId,data.webhookSecret);key.textContent='New merchant API key (save securely): '+data.apiKey;secret.textContent='New webhook signing secret (save securely): '+data.webhookSecret;rotateStatus.textContent='Previous credentials are invalid now. Save these new values securely.';rotate.textContent='Credentials rotated';}catch(error){rotateStatus.textContent=error.message;rotate.disabled=false;}};
    box.append(rotate,rotateStatus);
    renderGatewayHistory();
  }catch(err){msg.textContent=err.shortMessage||err.message}
  finally{btn&&(btn.disabled=false)}
}

async function createInvoice(e){
  e.preventDefault();
  try{
    if(!account)throw Error('Connect your wallet first.');
    const contractAddress=activeAddress();
    if(!isAddress(contractAddress))throw Error('Settlement contract has not been deployed yet. No transaction was sent.');
    const provider=new BrowserProvider(selectedWallet());
    if((await provider.getNetwork()).chainId!==400n)throw Error('Please switch your wallet to ME Testnet.');
    await verifyKareContract(provider,contractAddress);
    const isToken=document.querySelector('#asset').value==='token';
    const token=isToken?document.querySelector('#token-address').value.trim():ZERO;
    if(isToken)await verifyTestToken(provider,token);
    const amount=parseUnits(document.querySelector('#amount').value,isToken?6:18);
    const expiry=Math.floor(Date.now()/1000)+Number(document.querySelector('#expiry').value);
    const id=hexlify(randomBytes(32));
    show('Confirm invoice creation in your wallet...');
    const signer=await provider.getSigner();
    const merchant=await signer.getAddress();
    if(merchant.toLowerCase()!==account.toLowerCase())throw Error('Your wallet account changed. Reconnect before creating a request.');
    const settlement=new Contract(contractAddress,abi,signer);
    const tx=isToken?await settlement.createTokenInvoice(id,amount,expiry,token):await settlement.createInvoice(id,amount,expiry);
    try{addHistory(localStorage,{id,contract:contractAddress,merchant,transactionHash:tx.hash})}catch{}
    renderHistory();
    show('Transaction submitted: '+tx.hash+'. Waiting for confirmation...');
    try{await tx.wait()}catch(err){throw Error('Unable to confirm transaction '+tx.hash+'. Check its status before retrying. '+(err.shortMessage||''))}
    renderHistory();
    const url=new URL(location.href);url.hash='/pay/'+contractAddress+'/'+id;
    const message=document.querySelector('#message');message.replaceChildren();
    const box=document.createElement('div');box.className='success-card';
    const title=document.createElement('strong');title.textContent='Payment request created';
    const link=document.createElement('a');link.className='history-link';link.href=url.href;link.textContent='Open checkout';
    const copy=document.createElement('button');copy.type='button';copy.className='history-refresh';copy.textContent='Copy link';
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent='Copied';setTimeout(()=>{if(copy.isConnected)copy.textContent='Copy link'},1500)}catch{copy.textContent='Copy failed'}};
    box.append(title,link,copy);message.append(box);
  }catch(error){show(error.shortMessage||error.message)}
}
async function renderHistory(){
 const list=document.querySelector('#history-list');if(!list)return;
 let items=[];try{items=readHistory(localStorage)}catch{}
 list.replaceChildren();if(!items.length){list.textContent='No requests saved in this browser yet.';return}
 for(const item of items){
  const row=document.createElement('div');row.className='history-row';
  const details=document.createElement('div');const title=document.createElement('strong');
  const status=document.createElement('span');status.className='history-status';status.textContent='Checking networkÃ¢â‚¬Â¦';details.append(title,status);
  const link=document.createElement('a');const url=new URL(location.href);url.hash='/pay/'+item.contract+'/'+item.id;link.href=url.href;link.textContent='Open checkout Ã¢â€ â€”';link.className='history-link';row.append(details,link);list.append(row);
  try{
   if(!selectedWallet())throw Error('Connect a wallet to check status.');const provider=new BrowserProvider(selectedWallet());if((await provider.getNetwork()).chainId!==400n)throw Error('Switch to ME Testnet to check status.');await verifyKareContract(provider,item.contract);
   const receipt=await provider.getTransactionReceipt(item.transactionHash);let invoice=null;if(receipt&&receipt.status===1)invoice=await new Contract(item.contract,abi,provider).invoices(item.id);
   if(invoice&&invoice.merchant.toLowerCase()!==item.merchant.toLowerCase())throw Error('Merchant mismatch; verify transaction.');
   status.textContent=deriveStatus(invoice,receipt,Math.floor(Date.now()/1000));
   if(invoice&&invoice.merchant!=='0x0000000000000000000000000000000000000000'){
    title.textContent=(invoice.token.toLowerCase()===ZERO?formatEther(invoice.amount)+' TEST MEC':formatUnits(invoice.amount,6)+' TEST kUSD')+' Ã‚Â· '+item.id.slice(0,10)+'Ã¢â‚¬Â¦';
    if(!invoice.paid&&!invoice.cancelled&&account&&account.toLowerCase()===invoice.merchant.toLowerCase()){
     const cancel=document.createElement('button');cancel.className='history-cancel';cancel.textContent='Cancel request';row.append(cancel);
     cancel.onclick=async()=>{try{cancel.disabled=true;status.textContent='Confirm cancellation in your walletÃ¢â‚¬Â¦';const signer=await provider.getSigner();if((await provider.getNetwork()).chainId!==400n||(await signer.getAddress()).toLowerCase()!==invoice.merchant.toLowerCase())throw Error('Connect the original merchant wallet on ME Testnet.');await verifyKareContract(provider,item.contract);const tx=await new Contract(item.contract,abi,signer).cancelInvoice(item.id);status.textContent='Cancellation submitted: '+tx.hash+'; waiting for confirmationÃ¢â‚¬Â¦';await tx.wait();await renderHistory()}catch(e){status.textContent=e.shortMessage||e.message;cancel.disabled=false}};
    }
   }
  }catch(error){status.textContent=error.shortMessage||error.message||'Status unavailable';}
 }
}
async function payPage(contractAddress,id){const swapConfig=activeSwapConfig();checkoutRefresh=null;app.innerHTML=shell(`<main class="pay-main"><a class="back" href="#/">Ã¢â€ Â Back to Kare</a><section class="panel pay-panel"><div class="panel-head"><div><span class="label">SECURE CHECKOUT / TESTNET</span><h2>Review your payment.</h2></div><div class="small-mark">Ã¢Å“Â³</div></div><label class="wallet-choice-label">EVM wallet<select id="evm-wallet-choice" class="token-input" aria-label="Choose EVM wallet"></select></label><div id="pay-content">Checking the payment requestÃ¢â‚¬Â¦</div></section></main>`);setupWalletChoices();const target=document.querySelector('#pay-content');try{if(!/^0x[0-9a-fA-F]{64}$/.test(id)||!isAddress(contractAddress))throw Error('This request is invalid or the settlement contract is not configured.');if(!selectedWallet())throw Error('Connect an EVM wallet to view this request.');let p=new BrowserProvider(selectedWallet());let net=await p.getNetwork();if(net.chainId!==400n)throw Error('Switch your wallet to ME Testnet and reload.');await verifyKareContract(p,contractAddress);let data=await new Contract(contractAddress,abi,p).invoices(id);if(data.merchant==='0x0000000000000000000000000000000000000000')throw Error('Invoice not found on the configured contract.');let expired=BigInt(Math.floor(Date.now()/1000))>data.expiry;let tokenPayment=data.token.toLowerCase()!==ZERO;if(tokenPayment)await verifyTestToken(p,data.token);target.innerHTML=`<div class="pay-amount">${tokenPayment?formatUnits(data.amount,6):formatEther(data.amount)} <small>${tokenPayment?'TEST kUSD':'TEST MEC'}</small></div><div class="payer-card"><div><span class="label">PAYING WITH</span><div id="payer-address" class="payer-address">Checking walletÃ¢â‚¬Â¦</div><span id="payer-balance" class="payer-balance"></span></div><button type="button" id="switch-payer" class="history-refresh">Switch wallet</button></div><div id="payer-guidance" class="payer-guidance" role="status"></div><div class="checkout-details"><div class="checkout-detail"><span>Settlement asset</span>${tokenPayment?addressChip(data.token,'token address'):'<b class="native-asset">Native test MEC</b>'}</div><div class="checkout-detail"><span>Merchant wallet</span>${addressChip(data.merchant,'merchant address')}</div><div class="checkout-detail"><span>Settlement contract</span>${addressChip(contractAddress,'contract address')}</div></div><div class="cost-line"><span>Kare gateway fee</span><b>0%</b></div><div class="cost-line"><span>Network gas</span><b>Paid separately</b></div><div class="cost-line"><span>Status</span><b id="checkout-status">${data.paid?'Paid':data.cancelled?'Cancelled':expired?'Expired':'Awaiting payment'}</b></div><div class="cost-line"><span>Contract code</span><b>Matches Kare build</b></div>${tokenPayment&&validSwapConfig(swapConfig)&&!data.paid&&!data.cancelled&&!expired?`<div class="swap-panel"><span class="label">SAME-CHAIN TEST SWAP</span><p>Try a same-chain swap with valueless Kare test tokens. Swap costs are separate from the 0% Kare fee. This is not cross-chain.</p><button class="history-refresh" type="button" id="swap-quote">Get test swap quote</button><button class="history-refresh" type="button" id="swap-revoke">Revoke swap approval</button><p class="small-print" id="swap-details" role="status">Review the exact maximum and route before approving.</p><button class="button dark wide" type="button" id="swap-pay" disabled>Approve &amp; swap to pay Ã¢â€ â€”</button></div>`:''}<button id="pay-button" class="button dark wide" ${data.paid||data.cancelled||expired?'disabled':''}>Connect wallet & pay Ã¢â€ â€”</button><div id="message" class="message" role="status"></div><p class="small-print">Testnet only. Verify the merchant and contract addresses independently before paying. Matching contract code does not verify the merchant. Anyone can create a payment link. Only test MEC or valueless test kUSD on ME Testnet; this is not cross-chain. Token payments may require an approval and a separate payment confirmation.</p>`;
 let refreshVersion=0;
 checkoutRefresh=async()=>{const version=++refreshVersion;try{const accounts=await selectedWallet().request({method:'eth_accounts'});const address=accounts[0]&&isAddress(accounts[0])?getAddress(accounts[0]):'';const payer=document.querySelector('#payer-address');if(!payer)return;payer.innerHTML=address?addressChip(address,'payer address'):'Not connected';document.querySelector('#payer-balance').textContent='';let balance=null;if(tokenPayment&&address){try{balance=await new Contract(data.token,tokenAbi,p).balanceOf(address)}catch{}}if(version!==refreshVersion||!document.querySelector('#payer-guidance'))return;const guidance=walletMessage({address,merchant:data.merchant,isToken:tokenPayment,balance,amount:data.amount});document.querySelector('#payer-guidance').textContent=guidance.text;if(tokenPayment&&balance!==null)document.querySelector('#payer-balance').textContent='Balance: '+formatUnits(balance,6)+' test kUSD';}catch{const guidance=document.querySelector('#payer-guidance');if(guidance)guidance.textContent='Unable to check wallet. Confirm the account and ME Testnet in your wallet.';}};
 document.querySelector('#switch-payer').onclick=async()=>{try{await switchWallet();await checkoutRefresh()}catch(e){show(e.message)}};await checkoutRefresh();
 if(document.querySelector('#swap-quote')){
  let reviewed=null;const quoteButton=document.querySelector('#swap-quote'), swapButton=document.querySelector('#swap-pay'), details=document.querySelector('#swap-details');
  document.querySelector('#swap-revoke').onclick=async()=>{const button=document.querySelector('#swap-revoke');button.disabled=true;try{await p.send('eth_requestAccounts',[]);await verifyKareContract(p,contractAddress);const route=await verifySwapConfig(p,contractAddress,data.token,swapConfig);const signer=await p.getSigner();details.textContent='Confirm revoking the test-token swap allowanceÃ¢â‚¬Â¦';const tx=await route.input.connect(signer).approve(swapConfig.adapter,0);await tx.wait();details.textContent='Swap allowance revoked: '+tx.hash;reviewed=null;swapButton.disabled=true}catch(e){details.textContent=e.shortMessage||e.message}finally{button.disabled=false}};
  quoteButton.onclick=async()=>{reviewed=null;swapButton.disabled=true;quoteButton.disabled=true;try{
    await verifyKareContract(p,contractAddress);const route=await verifySwapConfig(p,contractAddress,data.token,swapConfig);
    const current=await new Contract(contractAddress,abi,p).invoices(id);if(current.paid||current.cancelled||BigInt(Math.floor(Date.now()/1000))>current.expiry||current.amount!==data.amount||!sameAccount(current.token,data.token))throw Error('Invoice is no longer payable.');
    const max=await route.router.getAmountIn(swapConfig.inputToken,data.token,data.amount);if(max<=0n)throw Error('No valid route quote available.');
    const until=Math.floor(Date.now()/1000)+300;reviewed={max,until};
    details.textContent='Maximum '+formatUnits(max,6)+' input test tokens for '+formatUnits(data.amount,6)+' settlement test tokens. Input: '+getAddress(swapConfig.inputToken)+' Ã‚Â· Router: '+getAddress(swapConfig.router)+' Ã‚Â· Quote expires in 5 minutes. Router fees may apply; Kare fee 0%.';
    swapButton.disabled=false;
   }catch(e){details.textContent=e.shortMessage||e.message}finally{quoteButton.disabled=false}};
  swapButton.onclick=async()=>{if(!reviewed)return;const quote=reviewed;reviewed=null;swapButton.disabled=true;quoteButton.disabled=true;try{
    if(Math.floor(Date.now()/1000)>quote.until)throw Error('Quote expired. Request a fresh quote.');
    await p.send('eth_requestAccounts',[]);await verifyKareContract(p,contractAddress);let route=await verifySwapConfig(p,contractAddress,data.token,swapConfig);
    const latest=await new Contract(contractAddress,abi,p).invoices(id);if(latest.paid||latest.cancelled||BigInt(Math.floor(Date.now()/1000))>latest.expiry||latest.amount!==data.amount||!sameAccount(latest.token,data.token))throw Error('Invoice is no longer payable.');
    let signer=await p.getSigner(),owner=await signer.getAddress();if(sameAccount(owner,latest.merchant))throw Error('Select a different payer wallet for this test.');
    if(await route.input.balanceOf(owner)<quote.max)throw Error('Insufficient input test-token balance.');
    if(await route.router.getAmountIn(swapConfig.inputToken,data.token,data.amount)>quote.max)throw Error('Quote increased. Request a new quote.');
    let input=route.input.connect(signer);if(await input.allowance(owner,swapConfig.adapter)<quote.max){details.textContent='Approve the maximum test-token input in your walletÃ¢â‚¬Â¦';const approval=await input.approve(swapConfig.adapter,quote.max);details.textContent='Approval submitted; waiting for confirmationÃ¢â‚¬Â¦';await approval.wait()}
    const accounts=await selectedWallet().request({method:'eth_accounts'});if(!sameAccount(accounts[0],owner)||(await p.getNetwork()).chainId!==400n)throw Error('Wallet changed after approval. Review and revoke any unused approval.');
    await verifyKareContract(p,contractAddress);route=await verifySwapConfig(p,contractAddress,data.token,swapConfig);
    const again=await new Contract(contractAddress,abi,p).invoices(id);if(again.paid||again.cancelled||BigInt(Math.floor(Date.now()/1000))>again.expiry||Math.floor(Date.now()/1000)>quote.until)throw Error('Invoice or quote expired. Revoke any unused token approval.');
    details.textContent='Confirm swap and payment in your walletÃ¢â‚¬Â¦';const tx=await route.adapter.connect(signer).swapAndPay(id,swapConfig.inputToken,quote.max,quote.until);details.textContent='Submitted; awaiting confirmationÃ¢â‚¬Â¦';const receipt=await tx.wait();
    const evt=receipt.logs.filter(x=>sameAccount(x.address,swapConfig.adapter)).map(x=>{try{return route.adapter.interface.parseLog(x)}catch{return null}}).find(x=>x?.name==='SwapPayment'&&x.args.invoiceId.toLowerCase()===id.toLowerCase()&&sameAccount(x.args.payer,owner)&&sameAccount(x.args.merchant,data.merchant)&&sameAccount(x.args.tokenOut,data.token)&&x.args.outputAmount===data.amount);
    if(!evt)throw Error('Expected swap event missing; independently verify transaction '+tx.hash);
    details.textContent='Test swap and payment confirmed. Transaction: '+tx.hash+' Ã‚Â· Input used: '+formatUnits(evt.args.inputSpent,6)+' test tokens. Check and revoke any unused approval.';
    document.querySelector('#checkout-status').textContent='Paid';document.querySelector('#pay-button').disabled=true;document.querySelector('#pay-button').textContent='Payment complete Ã¢Å“â€œ';await checkoutRefresh();
   }catch(e){details.textContent=(e.shortMessage||e.message)+' If approval was confirmed, check and revoke any unused allowance.'}finally{quoteButton.disabled=false}};
 }
 document.querySelector('#pay-button').onclick=async()=>{const button=document.querySelector('#pay-button');button.disabled=true;try{await p.send('eth_requestAccounts',[]);if((await p.getNetwork()).chainId!==400n)throw Error('Switch your wallet to ME Testnet.');await verifyKareContract(p,contractAddress);const latest=await new Contract(contractAddress,abi,p).invoices(id);if(latest.paid||latest.cancelled||BigInt(Math.floor(Date.now()/1000))>latest.expiry)throw Error('This invoice is paid, cancelled or expired.');let signer=await p.getSigner();let settlement=new Contract(contractAddress,abi,signer);if(tokenPayment){await verifyTestToken(p,data.token);let token=new Contract(data.token,tokenAbi,signer);let owner=await signer.getAddress();if(sameAccount(owner,data.merchant))throw Error('Connected wallet is the merchant. Use Switch wallet and select the payer with test kUSD.');if(await token.balanceOf(owner)<data.amount)throw Error('The connected payer has insufficient test kUSD. Use Switch wallet to select the wallet with test kUSD.');if(await token.allowance(owner,contractAddress)<data.amount){show('Approve the exact test token amount in your walletÃ¢â‚¬Â¦');let approval=await token.approve(contractAddress,data.amount);show('Approval submitted: '+approval.hash+'. Waiting for confirmationÃ¢â‚¬Â¦');await approval.wait()}const accountsAfter=await selectedWallet().request({method:'eth_accounts'});if(!sameAccount(accountsAfter[0],owner))throw Error('Wallet changed after approval. Review the connected payer before trying again.');await verifyKareContract(p,contractAddress);const refreshed=await settlement.invoices(id);if(refreshed.paid||refreshed.cancelled||BigInt(Math.floor(Date.now()/1000))>refreshed.expiry)throw Error('This invoice is no longer payable. If you approved tokens, revoke the approval in the merchant app.')}show('Confirm the payment in your walletÃ¢â‚¬Â¦');let tx=tokenPayment?await settlement.payToken(id):await settlement.pay(id,{value:data.amount});show('Payment submitted. Waiting for confirmationÃ¢â‚¬Â¦');const receipt=await tx.wait();const matching=receipt.logs.filter(log=>log.address.toLowerCase()===contractAddress.toLowerCase()).map(log=>{try{return settlement.interface.parseLog(log)}catch{return null}}).find(log=>log?.name==='PaymentSettled'&&log.args.id.toLowerCase()===id.toLowerCase());if(!matching)throw Error('Transaction confirmed, but the expected settlement event was not found. Verify transaction '+tx.hash);show('Payment confirmed on ME Testnet. Transaction: '+tx.hash+' Ã‚Â· Merchant: '+getAddress(matching.args.merchant)+' Ã‚Â· Amount: '+(tokenPayment?formatUnits(matching.args.amount,6)+' test kUSD':formatEther(matching.args.amount)+' test MEC'));document.querySelector('#checkout-status').textContent='Paid';document.querySelector('#pay-button').textContent='Payment complete Ã¢Å“â€œ';document.querySelector('#pay-button').disabled=true;await checkoutRefresh()}catch(err){show(err.shortMessage||err.message);button.disabled=false;await checkoutRefresh()}}}catch(err){target.textContent=err.shortMessage||err.message}}
let motionObserver;
function setupMotion(){if(motionObserver)motionObserver.disconnect();if(recordMode||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const targets=document.querySelectorAll('.intro-grid, .steps article, .section-head, .principle-grid > div, .principle-list > div, .interlude-label, .interlude-caption, .endcap h2, .endcap > p, .endcap .button, .app-title, .workspace > *, .deploy-panel');motionObserver=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('is-visible');motionObserver.unobserve(entry.target)}}),{threshold:.12,rootMargin:'0px 0px -25px 0px'});targets.forEach((el,i)=>{el.classList.add('motion-reveal');if(el.matches('.steps article'))el.style.transitionDelay=(Array.from(el.parentNode.children).indexOf(el)*110)+'ms';motionObserver.observe(el)});}
async function payGatewayPage(orderId){
  checkoutRefresh=null;
  app.innerHTML=shell(`<main class="pay-main"><a class="back" href="#/">&larr; Back to Kare</a><section class="panel pay-panel"><div class="panel-head"><div><span class="label">KARE CHECKOUT</span><h2>Pay with crypto</h2></div><div class="small-mark">&#x25CE;</div></div><div id="gpay-content">Loading payment request...</div></section></main>`);
  const target=document.querySelector('#gpay-content');
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  try{
    let data=null; let res=null;
    try{
      res=await fetch('/api/order?id='+encodeURIComponent(orderId));
      let ct=(res.headers.get('content-type')||'');
      if(!ct.includes('application/json')){ res = await fetch('/api/orders/'+encodeURIComponent(orderId)); ct=(res.headers.get('content-type')||''); }
      if(ct.includes('application/json')) data = await res.json();
    }catch{}
    if((!res || !res.ok || !data) && localStorage.getItem('kare.gateway.order.'+orderId)){
      try{ data = JSON.parse(localStorage.getItem('kare.gateway.order.'+orderId)); res = {ok:true}; }catch{}
    }
    if(!data) throw Error('Order API unavailable. Please refresh in a moment.');
    if(res && !res.ok) throw Error(data.error||'Order not found.');
    const o=data.order, m=o.merchant||{}, assets=data.assets||{};
    const chains=data.sourceChains||['Meta Earth','Arbitrum Sepolia','Tron Nile'];
    const chainOpts=chains.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
    target.innerHTML=`<div class="pay-amount">${esc(o.amount)} <small>${esc(o.payoutAsset)}</small></div>
      <div class="checkout-details">
        <div class="checkout-detail"><span>Merchant</span><b>${esc(m.name||'Merchant')}</b></div>
        <div class="checkout-detail"><span>Merchant receives</span><b>${esc(o.payoutAsset)} on ${esc(o.payoutChain)}</b></div>
        <div class="checkout-detail"><span>Product</span><b>${esc(o.product||'Order')}</b></div>
        <div class="checkout-detail"><span>Status</span><b id="g-status">${esc(o.status||'pending')}</b></div>
      </div>
      <div class="cost-line"><span>Kare gateway fee</span><b>0%</b></div>
      <div class="cost-line"><span>Network / bridge cost</span><b>Shown in quote / paid separately</b></div>
      <div class="swap-panel" style="margin-top:14px">
        <span class="label">PAY WITH THE COIN YOU HOLD</span>
        <label>Chain you pay on<select id="g-chain" class="token-input">${chainOpts}</select></label>
        <label style="margin-top:8px;display:block">Coin you pay with<select id="g-asset" class="token-input"></select></label>
        <p class="small-print">Need test USDT? <a href="#/arbitrum-testnet">Get test tokens</a>. Test tokens have no value; wallet transactions still need test ETH for gas.</p>
        <button class="button dark wide" type="button" id="g-quote" style="margin-top:10px">Get exact amount & deposit address</button>
        <div id="g-quote-box" class="small-print" style="margin-top:10px"></div>
      </div>
      <div class="swap-panel" id="g-verify-box" style="margin-top:14px;display:none">
        <span class="label">PAYMENT DETAILS</span>
        <p class="small-print">Pay the exact quoted amount from your connected wallet. Your wallet will ask you to review and confirm the transaction.</p>
        <button class="button dark wide" type="button" id="g-pay" style="margin-top:10px">Pay with connected wallet</button>
        <div id="g-pay-msg" class="message" role="status"></div>
        <details style="margin-top:12px"><summary class="small-print">Already sent it? Verify transaction manually</summary>
        <label>Source transaction hash<input id="g-txhash" class="token-input" placeholder="0x... / tx hash" /></label>
        <button class="button dark wide" type="button" id="g-submit" style="margin-top:10px">Verify payment</button></details>
        <div id="g-msg" class="message" role="status"></div>
      </div>
      <p class="small-print safety-note">Testnet only. Tokens have no real-world value. Merchant payout follows confirmed deposit verification.</p>`;
    const chainSel=document.querySelector('#g-chain');
    const assetSel=document.querySelector('#g-asset');
    const setAssets=()=>{const list=assets[chainSel.value]||[];assetSel.replaceChildren(...list.map(a=>{const o=document.createElement('option');o.value=o.textContent=a;return o;}));};
    const refreshGatewayStatus=async()=>{try{const r=await fetch('/api/order?id='+encodeURIComponent(o.id));if(!r.ok)return;const d=await r.json(),current=d.order?.status;if(!current||!document.querySelector('#g-status'))return;document.querySelector('#g-status').textContent=current;const msg=document.querySelector('#g-msg');if(msg&&['detected','swapping','retry_queued','paid','failed','late_payment_review','manual_review'].includes(current)){msg.textContent=current==='paid'?'Settlement confirmed. Merchant payout was sent.':current==='detected'?'Deposit confirmed; solver intent queued.':current==='swapping'?'Solver is submitting merchant payout…':current==='retry_queued'?(d.order.lastError||'Payout is queued for retry.'):(d.order.lastError||`Payment status: ${current}.`);if(current==='paid'&&d.order.successUrl&&!msg.querySelector('a')){const link=document.createElement('a');link.href=d.order.successUrl;link.textContent=' Continue to merchant';link.className='history-link';msg.append(link);}}if(current==='paid'&&monitorTimer)clearInterval(monitorTimer);if(current==='paid'){const btn=document.querySelector('#g-submit');if(btn){btn.disabled=true;btn.textContent='Payment settled';}}}catch{}};
    let monitorTimer=null;const startMonitor=()=>{if(monitorTimer)clearInterval(monitorTimer);monitorTimer=setInterval(()=>{if(!target.isConnected){clearInterval(monitorTimer);return}refreshGatewayStatus();},10000);};
    chainSel.onchange=setAssets; setAssets();
    if(o.fromChain){chainSel.value=o.fromChain; setAssets(); if(o.fromAsset) assetSel.value=o.fromAsset;}
    let currentQuote=o.quote||null;
    const showQuote=(q)=>{const box=document.querySelector('#g-quote-box'); if(!q){currentQuote=null;box.textContent='';document.querySelector('#g-verify-box').style.display='none';return;}currentQuote=q;
      box.innerHTML=`<div class="checkout-details"><div class="checkout-detail"><span>Deposit address (${esc(q.fromChain)})</span><b style="word-break:break-all">${esc(q.depositAddress||'-')}</b></div><div class="checkout-detail"><span>Send amount</span><b>${esc(q.amountIn||'-')} ${esc(q.fromAsset||'')}</b></div><div class="checkout-detail"><span>Solver fee</span><b>${esc(q.solverFee||'0')} ${esc(q.solverFeeAsset||q.fromAsset||'')}</b></div><div class="checkout-detail"><span>Merchant receives</span><b>${esc(q.amountOut||o.amount)} ${esc(q.toAsset||o.payoutAsset)} on ${esc(q.toChain||o.payoutChain)}</b></div><div class="checkout-detail"><span>Quote expires</span><b>${esc(q.expiresAt||'-')}</b></div></div><p class="small-print">${esc(q.rateNote||'')}${q.notice?' '+esc(q.notice):''}</p>`;
      document.querySelector('#g-verify-box').style.display='block';
      const payButton=document.querySelector('#g-pay');
      const isEvm=['Arbitrum Sepolia','Meta Earth'].includes(q.fromChain);
      payButton.style.display=isEvm?'block':'none';
      payButton.disabled=!isEvm||!q.depositAddress||(q.fromAsset!=='MEC'&&!isAddress(q.sourceTokenAddress));
      payButton.textContent=payButton.disabled?'Wallet payment unavailable for this route':'Pay with connected wallet';
      const payMsg=document.querySelector('#g-pay-msg');if(payMsg)payMsg.textContent=payButton.disabled&&isEvm?'This route has no configured token contract. Use another supported route or contact the merchant.':'';
    };
    if(o.quote) showQuote(o.quote);
    document.querySelector('#g-quote').onclick=async()=>{
      const btn=document.querySelector('#g-quote'); btn.disabled=true; btn.textContent='Getting quote...';
      try{const r=await fetch('/api/quote',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.id,fromChain:chainSel.value,fromAsset:assetSel.value})});
        const d=await r.json(); if(!r.ok) throw Error(d.error||'Quote failed'); showQuote(d.quote); document.querySelector('#g-status').textContent='quoted';startMonitor();}
      catch(e){document.querySelector('#g-quote-box').textContent=e.message;}
      finally{btn.disabled=false; btn.textContent='Get quote';}
    };
    document.querySelector('#g-submit').onclick=async()=>{
      const btn=document.querySelector('#g-submit'); const msg=document.querySelector('#g-msg'); const txHash=document.querySelector('#g-txhash').value.trim();
      btn.disabled=true; msg.textContent='Submitting tx hash for verification...';
      try{const r=await fetch('/api/order-confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.id,sourceTxHash:txHash})});
        const d=await r.json();
        if(d.ok){ const state=d.order?.status||'detected'; document.querySelector('#g-status').textContent=state; msg.textContent=d.notice||'Source deposit verified.'; btn.textContent=state==='paid'?'Payment settled':'Source verified; settlement queued'; if(state!=='paid'){const started=Date.now();const poll=async()=>{try{const s=await fetch(`/api/order-status?id=${encodeURIComponent(o.id)}`);const v=await s.json();const current=v.order?.status;if(current){document.querySelector('#g-status').textContent=current;if(current==='paid'){msg.textContent='Settlement confirmed. Merchant payout was sent.';btn.textContent='Payment settled';return;}if(['failed','expired','late_payment_review'].includes(current)){msg.textContent=v.order.lastError||`Payment is ${current}.`;btn.textContent='Settlement needs review';return;}msg.textContent=current==='swapping'?'Solver is submitting the merchant payout…':'Source deposit verified; waiting for solver payout…';}}catch{}if(Date.now()-started<10*60*1000)setTimeout(poll,5000);};setTimeout(poll,3000);} }
        else { document.querySelector('#g-status').textContent=d.order?.status||'pending'; msg.textContent=(d.error||'Not verified') + (d.reason? ' - '+d.reason : '') + (d.notice? ' '+d.notice : ''); btn.disabled=false; }
      }catch(e){msg.textContent=e.message; btn.disabled=false;}
    };
    document.querySelector('#g-pay').onclick=async()=>{
      const btn=document.querySelector('#g-pay'),msg=document.querySelector('#g-pay-msg'),q=currentQuote;
      btn.disabled=true;msg.textContent='Connecting wallet…';
      try{
        if(!q||Date.parse(q.expiresAt)<=Date.now())throw Error('This quote has expired. Get a fresh quote before paying.');
        const wallet=selectedWallet();if(!wallet)throw Error('No EVM wallet is available. Install or enable MetaMask, then refresh.');
        const provider=new BrowserProvider(wallet);await provider.send('eth_requestAccounts',[]);
        let network=await provider.getNetwork();
        const expected=q.fromChain==='Arbitrum Sepolia'?421614n:400n;
        if(network.chainId!==expected){
          const chainId='0x'+expected.toString(16);
          try{await wallet.request({method:'wallet_switchEthereumChain',params:[{chainId}]});}
          catch(error){
            if(error?.code!==4902)throw error;
            const details=q.fromChain==='Arbitrum Sepolia'
              ? {chainId:'0x66eee',chainName:'Arbitrum Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://sepolia-rollup.arbitrum.io/rpc'],blockExplorerUrls:['https://sepolia.arbiscan.io']}
              : {chainId:'0x190',chainName:'ME Testnet',nativeCurrency:{name:'Test MEC',symbol:'MEC',decimals:18},rpcUrls:['https://beta-hub-8545.explorer-testnet.me'],blockExplorerUrls:['https://www.explorer-testnet.me']};
            await wallet.request({method:'wallet_addEthereumChain',params:[details]});
          }
          network=await provider.getNetwork();if(network.chainId!==expected)throw Error(`Switch MetaMask to ${q.fromChain} to pay.`);
        }
        const signer=await provider.getSigner(),payer=getAddress(await signer.getAddress()),recipient=getAddress(q.depositAddress);
        let tx;
        if(q.fromAsset==='MEC'&&q.fromChain==='Meta Earth'){
          tx=await signer.sendTransaction({to:recipient,value:parseEther(String(q.amountIn))});
        }else{
          if(!isAddress(q.sourceTokenAddress))throw Error('The quoted token contract is missing. Request a fresh quote.');
          const token=new Contract(q.sourceTokenAddress,['function transfer(address to,uint256 amount) returns (bool)','function decimals() view returns (uint8)','function balanceOf(address) view returns (uint256)'],signer);
          const decimals=Number(await token.decimals()),amount=parseUnits(String(q.amountIn),decimals),balance=await token.balanceOf(payer);
          if(balance<amount)throw Error(`Insufficient ${q.fromAsset} balance. The wallet needs ${q.amountIn} ${q.fromAsset} plus native test coin for gas.`);
          tx=await token.transfer(recipient,amount);
        }
        msg.textContent='Transaction submitted. Waiting for one confirmation…';
        const receipt=await tx.wait(1);if(!receipt||receipt.status!==1)throw Error('Wallet transaction failed. No payment was verified.');
        document.querySelector('#g-txhash').value=tx.hash;
        msg.textContent='Transaction confirmed. Verifying the deposit with Kare…';
        const verify=document.querySelector('#g-submit');verify.click();
      }catch(error){msg.textContent=error?.shortMessage||error?.message||'Wallet payment failed.';btn.disabled=false;}
    };
  }catch(err){target.textContent=err.message;}
}

function route(){if(testnetCleanup){testnetCleanup();testnetCleanup=null}if(mePassProbe){mePassProbe.dispose();mePassProbe=null}checkoutRefresh=null;let hash=location.hash;if(hash.startsWith('#/pay/g/')){payGatewayPage(hash.slice(8).split('/')[0]||'');}else if(hash.startsWith('#/pay/')){const parts=hash.slice(6).split('/');payPage(parts[0],parts[1]||'');}else if(hash==='#/app')appPage();else if(hash==='#/demo'){location.hash='#/app';return;}else if(hash==='#/arbitrum-testnet'){app.innerHTML=shell(arbitrumTestnetMarkup());testnetCleanup=setupArbitrumTestnet()}else{home();requestAnimationFrame(setupMotion);if(hash==='#how'||hash==='#principles'){requestAnimationFrame(()=>document.querySelector(hash)?.scrollIntoView({behavior:'smooth'}));return}}if(hash==='#/app')requestAnimationFrame(setupMotion);window.scrollTo({top:0,behavior:'instant'})}window.addEventListener('hashchange',route);route();
// Supabase PKCE initializes and consumes the one-time code before we remove the callback marker.
if(emailAuth&&new URL(location.href).searchParams.get('kare_auth')==='1'){emailAuth.currentUser().then(()=>{const u=new URL(location.href);u.searchParams.delete('kare_auth');u.searchParams.delete('code');u.hash='/app';history.replaceState(null,'',u);route()}).catch(()=>{});}

