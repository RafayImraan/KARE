import {BrowserProvider} from 'ethers';import {requireMeTestnet} from './network.js';
// Identity login only. It does not link wallets to existing email accounts or enable payments.
const statement='Sign in to Kare testnet. This does not authorize a transaction.';
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
function adaptSolana(wallet){const adapted={get publicKey(){return wallet.publicKey}};if(typeof wallet.signIn==='function')adapted.signIn=(...args)=>wallet.signIn(...args);if(typeof wallet.signMessage==='function')adapted.signMessage=async(...args)=>{const out=await wallet.signMessage(...args);return out instanceof Uint8Array?out:out?.signature};return adapted}
function safeUrl(href){const u=new URL(href);if(u.username||u.password||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))))throw Error('Wallet sign-in requires HTTPS or localhost.');u.hash='';u.search='';return u.href}
export function createWeb3Auth({client,networkCheck=requireMeTestnet,clock=()=>Date.now()}){
 if(!client?.auth?.signInWithWeb3||!client?.auth?.getSession)throw Error('Wallet auth is unavailable.');
 async function ensureSignedOut(){const {data,error}=await client.auth.getSession();if(error)throw Error('Could not check the current session.');if(data?.session)throw Error('Sign out first. Wallet sign-in creates a separate account; it does not link your email account.')}
 async function run(chain,wallet,href){
  const url=safeUrl(href);if(!wallet||typeof wallet!=='object')throw Error('Install and select a compatible wallet.');await ensureSignedOut();
  let signInOptions,provider=wallet;if(chain==='ethereum'){if(typeof wallet.request!=='function')throw Error('Compatible EVM wallet required.');const evm=new BrowserProvider(wallet);const n=await evm.getNetwork();if(n.chainId===400n)await networkCheck(evm);else if(n.chainId!==421614n&&n.chainId!==11155111n)throw Error('Use Meta Earth, Arbitrum Sepolia or Ethereum Sepolia.');signInOptions={signInWithEthereum:{chainId:Number(n.chainId),nonce:nonce(),expirationTime:new Date(clock()+300000)}}}
  else if(chain==='solana'){if(typeof wallet.connect==='function')await wallet.connect();if(typeof wallet.signIn!=='function'&&typeof wallet.signMessage!=='function')throw Error('Solana wallet must support message signing.');provider=adaptSolana(wallet);signInOptions={signInWithSolana:{chainId:'solana:devnet',nonce:nonce(),expirationTime:new Date(clock()+300000).toISOString()}}}
  else throw Error('Unsupported wallet.');
  const {data,error}=await client.auth.signInWithWeb3({chain,wallet:provider,statement,options:{url,...signInOptions}});if(error||!data?.user||!data?.session)throw Error('Wallet sign-in failed. Check provider configuration and try again.');return {userId:data.user.id};
 }
 return Object.freeze({signInEvm:(wallet,href)=>run('ethereum',wallet,href),signInSolana:(wallet,href)=>run('solana',wallet,href)});
}
