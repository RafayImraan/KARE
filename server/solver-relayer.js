// Kare Solver Relayer (testnet) - watches/verifies source deposits and fills payouts on ME.
// No fake "NEAR Intents" settlement. Real RPC verification; real ME payout only when RELAYER_PRIVATE_KEY is funded.
import {randomBytes,randomUUID} from 'node:crypto';
import {ethers} from 'ethers';

const EVM_CHAINS = {
  'Meta Earth': {chainId:400n, rpc: () => process.env.ME_RPC_URL || 'https://beta-hub-8545.explorer-testnet.me', explorer:'ME testnet', native:'MEC'},
  'Arbitrum':   {chainId:421614n, rpc: () => process.env.ARBITRUM_SEPOLIA_RPC_URL || 'https://sepolia-rollup.arbitrum.io/rpc', explorer:'Arbitrum Sepolia', native:'ETH'},
  'Ethereum':   {chainId:11155111n, rpc: () => process.env.ETHEREUM_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', explorer:'Ethereum Sepolia', native:'ETH'},
};

function isEvmChain(c){ return Object.hasOwn(EVM_CHAINS,c); }
function parseUnits(s,dec=18){ if(typeof s!=='string'||!/^(?:0|[1-9][0-9]{0,18})(?:\.[0-9]{1,18})?$/.test(s)) throw Error('Bad amount'); const [a,b='']=s.split('.'); if((b||'').length>dec) throw Error(`Too many decimals (max ${dec}).`); return BigInt(a)*10n**BigInt(dec)+BigInt((b+'0'.repeat(dec)).slice(0,dec)); }
function fmt(n,dec=18){ const base=10n**BigInt(dec); const a=n/base,b=(n%base).toString().padStart(dec,'0').replace(/0+$/,''); return a.toString()+(b?'.'+b:''); }
const DECIMALS = { ETH:18, MEC:18, USDC:6, USDT:6, TRX:6 };
const decimalsOf=(asset)=>DECIMALS[asset] ?? 18;
const TRANSFER_TOPIC = ethers.id('Transfer(address,address,uint256)');
const normAddr=a=>{try{return ethers.getAddress(a)}catch{return null}};
const padAddr=a=>'0x'+'0'.repeat(24)+a.toLowerCase().replace(/^0x/,'');

async function rpcCall(rpcUrl, method, params){
  const res = await fetch(rpcUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  const t=await res.text(); let j; try{j=JSON.parse(t);}catch{throw Error('RPC bad response');}
  if(!res.ok||j.error||!Object.hasOwn(j,'result')) throw Error(j?.error?.message||'RPC request failed'); return j.result;
}

export async function verifyEvmDeposit({chain,txHash,expectedTo,expectedAmount,asset,minConfirmations=1,tokenAddress=null,rpcUrl=null}){
  const cfg=EVM_CHAINS[chain]; if(!cfg) throw Error('Unsupported EVM chain: '+chain);
  if(typeof txHash!=='string'||!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw Error('Invalid tx hash.');
  const rpc=rpcUrl || cfg.rpc();
  const [chainIdHex, receipt, tx, latestHex] = await Promise.all([
    rpcCall(rpc,'eth_chainId',[]), rpcCall(rpc,'eth_getTransactionReceipt',[txHash]), rpcCall(rpc,'eth_getTransactionByHash',[txHash]), rpcCall(rpc,'eth_blockNumber',[])
  ]);
  const chainId=BigInt(chainIdHex); if(chainId!==cfg.chainId) throw Error(`RPC chain mismatch (got ${chainId}, expected ${cfg.chainId}).`);
  if(!tx||!receipt) throw Error('Transaction not found on '+cfg.explorer+'.');
  if(receipt.status!=='0x1') throw Error('Source transaction failed.');
  const confirms = BigInt(latestHex) - BigInt(receipt.blockNumber) + 1n;
  if(confirms < BigInt(minConfirmations)) throw Error(`Need ${minConfirmations} confirmations (have ${confirms}).`);

  const isNative = !tokenAddress && (asset===cfg.native);
  let paid={type:isNative?'native':'erc20',amount:tx.value,token:tokenAddress||null,to:tx.to};
  if(isNative){
    if(expectedTo && tx.to?.toLowerCase() !== expectedTo.toLowerCase()) throw Error('Deposit tx recipient does not match solver deposit address.');
    if(expectedAmount!=null && BigInt(tx.value) < BigInt(expectedAmount)) throw Error('Deposit value is less than required.');
  } else {
    // ERC20 deposit: verify Transfer log to solver deposit address.
    const toTopic = padAddr(expectedTo);
    const logs = (receipt.logs||[]).filter(l =>
      (l.topics?.[0]||'').toLowerCase()===TRANSFER_TOPIC.toLowerCase() &&
      (l.topics?.[2]||'').toLowerCase()===toTopic.toLowerCase() &&
      (!tokenAddress || (l.address||'').toLowerCase()===tokenAddress.toLowerCase())
    );
    if(!logs.length) throw Error('No matching ERC20 Transfer to solver deposit address found in tx receipt.');
    const log = logs.find(l=>expectedAmount==null || BigInt(l.data) >= BigInt(expectedAmount)) || logs[0];
    if(expectedAmount!=null && BigInt(log.data) < BigInt(expectedAmount)) throw Error('ERC20 deposit amount is less than required.');
    paid={type:'erc20',amount:BigInt(log.data).toString(),token:log.address,to:expectedTo,from:log.topics?.[1]?('0x'+log.topics[1].slice(26)):null};
  }
  return {verified:true,chain,chainId:Number(chainId),explorer:cfg.explorer,txHash:txHash.toLowerCase(),from:tx.from,to:tx.to,blockNumber:receipt.blockNumber,confirmations:confirms.toString(),status:'success',paid};
}

export async function verifyTronDeposit({txHash,expectedTo,minConfirmations=1}){
  // Tron testnet (Shasta/Nile) verification via TronGrid-compatible API. Optional.
  if(typeof txHash!=='string'||!/^[0-9a-fA-F]{64}$/.test(txHash.replace(/^0x/,''))) throw Error('Invalid Tron tx hash.');
  const base = process.env.TRON_API_BASE || 'https://api.shasta.trongrid.io';
  const id = txHash.replace(/^0x/,'');
  const res = await fetch(base.replace(/\/$/,'')+'/wallet/gettransactioninfobyid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({value:id}),signal:AbortSignal.timeout(15000)});
  const info = await res.json().catch(()=>({}));
  if(!info || !info.id) throw Error('Transaction not found on Tron testnet.');
  if(info.receipt?.result !== 'SUCCESS' && info.result !== 'SUCCESS') throw Error('Tron transaction not successful.');
  // basic recipient check is best-effort (TRX transfer); token transfers need contract parsing - marked limited.
  return {verified:true,chain:'Tron',explorer:base,txHash:id,blockNumber:info.blockNumber||null,confirmations:info.confirmations??null,status:'success',note:'Tron verification is basic (tx success). Amount/recipient token match may require manual check.' ,to:expectedTo||null};
}

export function createSolverRelayer(env=process.env){
  const intents = new Map();
  // use passed env everywhere (not process.env) so tests/config are deterministic
  const get = (k, d='') => (env?.[k] ?? process.env?.[k] ?? d);
  const relayerKey = get('KARE_RELAYER_PRIVATE_KEY','');
  const meRpcUrl = get('ME_RPC_URL', EVM_CHAINS['Meta Earth'].rpc());
  const meProvider = new ethers.JsonRpcProvider(meRpcUrl, undefined, {staticNetwork: true});
  const relayer = relayerKey ? new ethers.Wallet(relayerKey, meProvider) : null;
  const depositAddress = (get('KARE_SOLVER_EVM_DEPOSIT_ADDRESS','') || relayer?.address || null); // where users send EVM source deposits

  async function quote({fromChain,fromAsset,toChain,toAsset,amount}){
    const dec = decimalsOf(fromAsset);
    const amountInUnits = parseUnits(String(amount), dec);
    // Solver quote: 1:1 asset units for demo stable/MEC test bridge, 0 Kare fee, solver/network fee shown transparently.
    const solverFee = (amountInUnits * 10n + 9999n) / 10000n; // 0.10% demo solver fee
    const out = amountInUnits - solverFee;
    if(out <= 0n) throw Error('Amount too small.');
    const deposit = fromChain==='Tron'
      ? (get('KARE_SOLVER_TRON_DEPOSIT_ADDRESS','') || '')
      : (depositAddress || '');
    if(!deposit) throw Error(`Solver deposit address not configured for ${fromChain}. Set KARE_RELAYER_PRIVATE_KEY (EVM) or KARE_SOLVER_TRON_DEPOSIT_ADDRESS.`);
    return {
      provider:'kare-solver-relayer',
      type:'solver_relayer_testnet',
      simulated:false,
      label:'Kare Solver/Relayer (testnet bridge)',
      fromChain,fromAsset,toChain,toAsset,
      amountIn:String(amount),
      amountOut:fmt(out,dec),
      solverFee:fmt(solverFee,dec),
      solverFeeAsset:fromAsset,
      decimals:dec,
      rate:'1:1 minus solver fee (testnet)',
      depositAddress:deposit,
      depositAddressNote:'Send testnet funds to this solver deposit address, then submit source tx hash for verification.',
      payoutMode: relayer ? 'auto_me_payout' : 'manual_relayer_fill_required',
      expiresAt:new Date(Date.now()+20*60*1000).toISOString(),
      notice:'Testnet solver/relayer. Verify addresses and chain before sending test funds. No mainnet. ERC20/Tron verification is basic unless token config is provided.'
    };
  }

  async function createIntent({orderId,quote}){
    const intent={id:'int_'+randomUUID().replace(/-/g,''),orderId,quote,status:'awaiting_deposit',createdAt:new Date().toISOString()};
    intents.set(intent.id,intent);
    return intent;
  }

  async function verifySourceDeposit({intentId,order,sourceTxHash}){
    const intent = intentId ? intents.get(intentId) : null;
    const fromChain = order.fromChain; const fromAsset = order.fromAsset;
    let proof;
    if(isEvmChain(fromChain)){
      const cfg = EVM_CHAINS[fromChain];
      const isNative = fromAsset === cfg.native;
      const dec = decimalsOf(fromAsset);
      const expectedAmount = parseUnits(String(order.quote?.amountIn || order.amount), dec);
      // Token address is optional env map: KARE_TOKEN_<CHAIN>_<ASSET>=0x...
      const tokenKey = `KARE_TOKEN_${fromChain.toUpperCase().replace(/[^A-Z0-9]/g,'_')}_${fromAsset.toUpperCase()}`;
      const tokenAddress = (env?.[tokenKey] ?? process.env?.[tokenKey] ?? null) || null;
      const rpcOverride = get(fromChain==='Arbitrum'?'ARBITRUM_SEPOLIA_RPC_URL': fromChain==='Ethereum'?'ETHEREUM_SEPOLIA_RPC_URL': fromChain==='Meta Earth'?'ME_RPC_URL':'', '');
      proof = await verifyEvmDeposit({chain:fromChain,txHash:sourceTxHash,expectedTo:order?.quote?.depositAddress,expectedAmount,asset:fromAsset,tokenAddress,rpcUrl:rpcOverride||null});
      if(!isNative && !tokenAddress) proof.note = (proof.note?proof.note+' ':'') + 'ERC20 verified by Transfer log to deposit address; token contract not pinned by env (set '+tokenKey+' for stricter match).';
    } else if(fromChain==='Tron'){
      proof = await verifyTronDeposit({txHash:sourceTxHash,expectedTo:order?.quote?.depositAddress});
    } else {
      throw Error('Unsupported source chain for solver verification.');
    }
    const record={provider:'kare-solver-relayer',type:'source_deposit_verified',source:proof,verifiedAt:new Date().toISOString()};
    if(intent){ intent.status='source_verified'; intent.source=proof; }
    return record;
  }

  async function fillOnMe({order,merchant,sourceProof}){
    // Payout should follow merchant-selected payout chain/asset.
    if(!relayer) return {provider:'kare-solver-relayer',status:'AWAITING_RELAYER',sourceProof,note:'Source deposit verified. Payout not executed because KARE_RELAYER_PRIVATE_KEY is not configured. Configure a funded relayer key for the selected payout chain to auto-fill.'};
    if(order.payoutChain !== 'Meta Earth') return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_CHAIN',sourceProof,note:`Source deposit verified. Auto payout for ${order.payoutChain} is not configured in this testnet build. Add a funded ${order.payoutChain} relayer to settle in merchant-selected chain/asset.`};
    const payoutAddr = merchant?.payoutWallet;
    if(!payoutAddr) return {provider:'kare-solver-relayer',status:'INVALID_PAYOUT_ADDRESS',sourceProof,note:'Merchant payout wallet missing.'};

    if(order.payoutAsset === 'MEC'){
      const value = ethers.parseEther(String(order.amount)); // MEC uses 18 decimals
      const bal = await meProvider.getBalance(await relayer.getAddress());
      if(bal < value) return {provider:'kare-solver-relayer',status:'RELAYER_UNFUNDED',relayer:await relayer.getAddress(),balanceWei:bal.toString(),requiredWei:value.toString(),sourceProof,note:'Source deposit verified but relayer has insufficient ME testnet balance.'};
      const tx = await relayer.sendTransaction({to: payoutAddr, value});
      const receipt = await tx.wait(1);
      return {provider:'kare-solver-relayer',status:'SUCCESS',type:'me_payout',sourceProof,payout:{txHash:tx.hash,blockNumber:receipt?.blockNumber??null,to:payoutAddr,valueWei:value.toString(),asset:'MEC',chain:'Meta Earth',relayer:await relayer.getAddress()}};
    }

    // ERC20 payout on ME (merchant-selected token) when token address is configured.
    const tokenKey = `KARE_PAYOUT_TOKEN_META_EARTH_${String(order.payoutAsset).toUpperCase()}`;
    const tokenAddress = get(tokenKey,'') || get(`KARE_TOKEN_META_EARTH_${String(order.payoutAsset).toUpperCase()}`,'');
    if(!tokenAddress) return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_ASSET',sourceProof,note:`Source deposit verified. Auto payout for ME token ${order.payoutAsset} needs ${tokenKey} (or KARE_TOKEN_META_EARTH_${String(order.payoutAsset).toUpperCase()}) configured.`};
    const dec = decimalsOf(order.payoutAsset);
    const amount = parseUnits(String(order.amount), dec);
    const erc20 = new ethers.Contract(tokenAddress, ['function transfer(address to,uint256 amount) returns (bool)','function balanceOf(address) view returns (uint256)','function decimals() view returns (uint8)'], relayer);
    const bal = await erc20.balanceOf(await relayer.getAddress());
    if(bal < amount) return {provider:'kare-solver-relayer',status:'RELAYER_UNFUNDED',relayer:await relayer.getAddress(),token:tokenAddress,balance:bal.toString(),required:amount.toString(),sourceProof,note:'Source deposit verified but relayer has insufficient token balance for selected payout asset.'};
    const tx = await erc20.transfer(payoutAddr, amount);
    const receipt = await tx.wait(1);
    return {provider:'kare-solver-relayer',status:'SUCCESS',type:'me_erc20_payout',sourceProof,payout:{txHash:tx.hash,blockNumber:receipt?.blockNumber??null,to:payoutAddr,amount:amount.toString(),asset:order.payoutAsset,token:tokenAddress,chain:'Meta Earth',relayer:await relayer.getAddress()}};
  }

  return {quote,createIntent,verifySourceDeposit,fillOnMe,intents,get depositAddress(){return depositAddress;},get relayerAddress(){return relayer?.address||null;},get mode(){return 'solver-relayer-testnet';}};
}
