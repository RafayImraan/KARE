import {BrowserProvider,Contract,ContractFactory,isAddress,getAddress} from 'ethers';
import {createWalletDiscovery} from './wallet-discovery.js';
import artifact from './arbitrum-test-usdt-artifact.json';

const TARGET='0x4bEb3e6de019fF10c7040f1B3Aa834FA7AD879f0';
const CHAIN=421614n;
const key='kare.arbitrum-sepolia.test-usdt';
const node=id=>document.getElementById(id);
const set=(id,value)=>{if(node(id))node(id).textContent=value};

export function arbitrumTestnetMarkup(){return `<main class="demo-main"><a class="back" href="#/app">← Back to merchant app</a><div class="demo-header"><div><p class="kicker">CUSTOMER WALLET</p><h1>Arbitrum Sepolia<br><em>test USDT.</em></h1><p>Get a test token to try a checkout.</p></div><div class="demo-badge">✳ TESTNET ONLY</div></div><div class="demo-warning"><b>Test token only.</b> This is not Tether USDT and has no value. Deployment and minting need Arbitrum Sepolia ETH for gas. Do not use it on Arbitrum One.</div><section class="panel demo-panel"><p>Connected test wallet should be your customer wallet:</p><code>${TARGET}</code><div class="demo-form"><label>EVM wallet<select id="arb-wallet" class="token-input"></select></label><button class="button dark wide" id="arb-connect" type="button">Connect wallet ↗</button><p id="arb-account" class="small-print" role="status">Not connected.</p><button class="button dark wide" id="arb-deploy" type="button">Get 10,000 test USDT ↗</button><p id="arb-status" class="message" role="status"></p><p class="small-print">Review the chain and token amount in your wallet before confirming.</p></div><label class="demo-form">Test token address<input class="token-input" id="arb-token" placeholder="0x…" autocomplete="off" spellcheck="false"></label><button class="button dark wide" id="arb-faucet" type="button">Get 10,000 more test USDT ↗</button><p id="arb-faucet-status" class="message" role="status"></p></section></main>`}

export function setupArbitrumTestnet(){
 let discovery,account;
 const update=()=>{const s=node('arb-wallet');if(!s||!discovery)return;const selected=discovery.selected();s.replaceChildren(...discovery.list().map(w=>{const o=document.createElement('option');o.value=w.uuid;o.textContent=w.name;return o}));s.value=selected};
 discovery=createWalletDiscovery({target:window,legacyProvider:window.ethereum,storage:sessionStorage,onChange:()=>queueMicrotask(update),onWalletEvent:()=>{account=null;set('arb-account','Wallet changed. Connect again.')}});update();
 try{node('arb-token').value=localStorage.getItem(key)||''}catch{}
 async function connected(){
  const wallet=discovery.current();
  if(!wallet)throw Error('No EVM wallet found. Install or select MetaMask.');
  set('arb-account','Connecting to MetaMask… approve the connection request if it appears.');
  const accounts=await wallet.request({method:'eth_requestAccounts'});
  if(!Array.isArray(accounts)||!accounts.length)throw Error('MetaMask did not return an account. Unlock the wallet and try again.');
  let chainId=BigInt(await wallet.request({method:'eth_chainId'}));
  if(chainId!==CHAIN){
   set('arb-account','Requesting MetaMask to switch to Arbitrum Sepolia…');
   try{await wallet.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x66eee'}]});}
   catch(error){
    if(error?.code===4902){
     await wallet.request({method:'wallet_addEthereumChain',params:[{chainId:'0x66eee',chainName:'Arbitrum Sepolia',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://sepolia-rollup.arbitrum.io/rpc'],blockExplorerUrls:['https://sepolia.arbiscan.io']} ]});
    }else throw Error(error?.code===4001?'Network switch was rejected in MetaMask.':'MetaMask could not switch to Arbitrum Sepolia. Check the selected account and network.');
   }
   chainId=BigInt(await wallet.request({method:'eth_chainId'}));
  }
  if(chainId!==CHAIN)throw Error(`MetaMask reports chain ID ${chainId}; expected Arbitrum Sepolia (421614).`);
  const p=new BrowserProvider(wallet);const signer=await p.getSigner();account=await signer.getAddress();
  set('arb-account','Connected: '+account+' · Arbitrum Sepolia');return {signer}
 }
 function errorMessage(e){return e?.shortMessage||e?.info?.error?.message||e?.error?.message||e?.cause?.message||e?.message||'Operation failed.'}
 async function run(button,status,fn){const b=node(button);b.disabled=true;try{await fn()}catch(e){set(status,errorMessage(e))}finally{b.disabled=false}}
 async function mint(){const {signer}=await connected();const address=node('arb-token').value.trim();if(!isAddress(address))throw Error('Deploy the test token first or enter its contract address.');const token=new Contract(getAddress(address),artifact.abi,signer);if(await token.name()!=='Kare Test USDT'||await token.symbol()!=='USDT'||Number(await token.decimals())!==6)throw Error('Token metadata does not match Kare Test USDT.');set('arb-faucet-status','Confirm faucet mint in your wallet…');const tx=await token.faucet({gasLimit:150000n});set('arb-faucet-status','Submitted '+tx.hash+' · waiting for confirmation.');const receipt=await tx.wait();if(receipt?.status!==1)throw Error('Mint failed. Check transaction '+tx.hash);set('arb-faucet-status','Mint confirmed: 10,000 test USDT to '+account+' · '+tx.hash)}
 node('arb-wallet').onchange=e=>{discovery.select(e.target.value);account=null;set('arb-account','Wallet changed. Connect again.')};
 node('arb-connect').onclick=()=>run('arb-connect','arb-account',connected);
 node('arb-deploy').onclick=()=>run('arb-deploy','arb-status',async()=>{const {signer}=await connected();if(account.toLowerCase()!==TARGET.toLowerCase())throw Error('Connect the supplied customer wallet '+TARGET);set('arb-status','Confirm token deployment in your wallet…');const token=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy();const tx=token.deploymentTransaction();set('arb-status','Submitted '+tx.hash+' · waiting for confirmation.');await token.waitForDeployment();const address=await token.getAddress();node('arb-token').value=address;try{localStorage.setItem(key,address)}catch{}set('arb-status','Token deployed at '+address+' · now minting 10,000 test USDT…');try{await mint()}catch(e){set('arb-faucet-status',errorMessage(e));throw e}});
 node('arb-faucet').onclick=()=>run('arb-faucet','arb-faucet-status',mint);
 return ()=>discovery.close();
}
