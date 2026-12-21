// Kare Solver Relayer (testnet) - watches/verifies source deposits and fills payouts on ME.
// No fake "NEAR Intents" settlement. Real RPC verification; real ME payout only when RELAYER_PRIVATE_KEY is funded.
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {ethers} from 'ethers';
import TronWeb from 'tronweb';

const EVM_CHAINS = {
  'Meta Earth': {chainId:400n, rpc: () => process.env.ME_RPC_URL || 'https://beta-hub-8545.explorer-testnet.me', explorer:'ME testnet', native:'MEC'},
  'Arbitrum Sepolia': {chainId:421614n, rpc: () => process.env.ARBITRUM_SEPOLIA_RPC_URL || 'https://sepolia-rollup.arbitrum.io/rpc', explorer:'Arbitrum Sepolia', native:'ETH'},
};

function isEvmChain(c){ return Object.hasOwn(EVM_CHAINS,c); }
function parseUnits(s,dec=18){ if(typeof s!=='string'||!/^(?:0|[1-9][0-9]{0,18})(?:\.[0-9]{1,18})?$/.test(s)) throw Error('Bad amount'); const [a,b='']=s.split('.'); if((b||'').length>dec) throw Error(`Too many decimals (max ${dec}).`); return BigInt(a)*10n**BigInt(dec)+BigInt((b+'0'.repeat(dec)).slice(0,dec)); }
function fmt(n,dec=18){ const base=10n**BigInt(dec); const a=n/base,b=(n%base).toString().padStart(dec,'0').replace(/0+$/,''); return a.toString()+(b?'.'+b:''); }
const DECIMALS = { ETH:18, MEC:18, USDC:6, USDT:6, TRX:6 };
const decimalsOf=(asset)=>DECIMALS[asset] ?? 18;
const TRANSFER_TOPIC = ethers.id('Transfer(address,address,uint256)');
const normAddr=a=>{try{return ethers.getAddress(a)}catch{return null}};
const padAddr=a=>'0x'+'0'.repeat(24)+a.toLowerCase().replace(/^0x/,'');
const TRON_ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function tronHex(address){
 if(typeof address!=='string'||!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address))throw Error('Invalid Tron Nile address.');
 let n=0n;for(const c of address){const d=TRON_ALPHABET.indexOf(c);if(d<0)throw Error('Invalid Tron address.');n=n*58n+BigInt(d)}
 let hex=n.toString(16);if(hex.length%2)hex='0'+hex;let raw=Buffer.from(hex,'hex');let zeros=0;while(address[zeros]==='1')zeros++;raw=Buffer.concat([Buffer.alloc(zeros),raw]);
 if(raw.length!==25)throw Error('Invalid Tron address length.');const payload=raw.subarray(0,21),sum=createHash('sha256').update(createHash('sha256').update(payload).digest()).digest().subarray(0,4);if(!sum.equals(raw.subarray(21)))throw Error('Invalid Tron address checksum.');if(payload[0]!==0x41)throw Error('Address is not a Tron account.');return payload.toString('hex').slice(2).toLowerCase();
}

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

export async function verifyTronDeposit({txHash,expectedTo,expectedAmount,tokenAddress,minConfirmations=1,rpcUrl=null}){
  if(typeof txHash!=='string'||!/^[0-9a-fA-F]{64}$/.test(txHash.replace(/^0x/,''))) throw Error('Invalid Tron tx hash.');
  if(!tokenAddress)throw Error('Tron Nile USDT contract must be configured before verification.');
  const base = rpcUrl || process.env.TRON_API_BASE || 'https://nile.trongrid.io';
  const id = txHash.replace(/^0x/,'');
  const res = await fetch(base.replace(/\/$/,'')+'/wallet/gettransactioninfobyid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({value:id}),signal:AbortSignal.timeout(15000)});
  const info = await res.json().catch(()=>({}));
  if(!info || !info.id) throw Error('Transaction not found on Tron testnet.');
  if(info.receipt?.result !== 'SUCCESS' && info.result !== 'SUCCESS') throw Error('Tron transaction not successful.');
  const expectedToHex=tronHex(expectedTo),tokenHex=tronHex(tokenAddress), transferTopic=TRANSFER_TOPIC.toLowerCase().replace(/^0x/,'');
  const logs=(info.log||[]).filter(l=>String(l.address||'').toLowerCase().replace(/^41/,'')===tokenHex&&String(l.topics?.[0]||'').toLowerCase().replace(/^0x/,'')===transferTopic&&String(l.topics?.[2]||'').toLowerCase().replace(/^0x/,'').slice(-40)===expectedToHex);
  const log=logs.find(l=>expectedAmount==null||BigInt('0x'+String(l.data||'0'))>=BigInt(expectedAmount));
  if(!log)throw Error('No matching Tron Nile USDT transfer to the one-time deposit address for the quoted amount.');
  const amount=BigInt('0x'+String(log.data||'0'));
  return {verified:true,chain:'Tron Nile',explorer:base,txHash:id,blockNumber:info.blockNumber||null,status:'success',paid:{type:'trc20',token:tokenAddress,to:expectedTo,amount:amount.toString()}};
}

export function createSolverRelayer(env=process.env){
  const intents = new Map();
  // use passed env everywhere (not process.env) so tests/config are deterministic
  const get = (k, d='') => (env?.[k] ?? process.env?.[k] ?? d);
  const relayerKey = get('KARE_RELAYER_PRIVATE_KEY','');
  const meRpcUrl = get('ME_RPC_URL', EVM_CHAINS['Meta Earth'].rpc());
  const meProvider = new ethers.JsonRpcProvider(meRpcUrl, undefined, {staticNetwork: true});
  const relayer = relayerKey ? new ethers.Wallet(relayerKey, meProvider) : null;
  const arbProvider = new ethers.JsonRpcProvider(get('ARBITRUM_SEPOLIA_RPC_URL',EVM_CHAINS['Arbitrum Sepolia'].rpc()),421614,{staticNetwork:true});
  const arbKey = get('KARE_RELAYER_ARBITRUM_SEPOLIA_PRIVATE_KEY','');
  const arbRelayer = arbKey ? new ethers.Wallet(arbKey,arbProvider) : null;
  const depositAddress = (get('KARE_SOLVER_EVM_DEPOSIT_ADDRESS','') || relayer?.address || null); // where users send EVM source deposits

  async function quote({fromChain,fromAsset,toChain,toAsset,amount}){
    const fromDec=decimalsOf(fromAsset),toDec=decimalsOf(toAsset);
    const amountOut=parseUnits(String(amount),toDec);
    const routeKey=`KARE_RATE_${fromChain}_${fromAsset}_TO_${toChain}_${toAsset}`.toUpperCase().replace(/[^A-Z0-9]+/g,'_');
    // Stablecoin-to-stablecoin test routes are 1:1. Other pairs need an explicit
    // operator rate; never quote MEC/USDC/USDT as if their prices were equal.
    const rateText=get(routeKey,fromAsset==='USDT'&&toAsset==='USDT'?'1':'');
    if(!rateText)throw Error(`No solver rate configured for ${fromChain} ${fromAsset} → ${toChain} ${toAsset}. Configure ${routeKey}.`);
    const rate=parseUnits(String(rateText),18);
    if(rate<=0n)throw Error(`Invalid positive exchange rate in ${routeKey}.`);
    const feeBps=10n, feeDenom=10000n-feeBps, scale=10n**18n;
    // rate = destination units per source unit. Gross up source amount so the
    // merchant still receives the exact order amount after the solver fee.
    const num=amountOut*(10n**BigInt(fromDec))*scale*10000n;
    const den=(10n**BigInt(toDec))*rate*feeDenom;
    const amountIn=(num+den-1n)/den;
    const solverFee=(amountIn*feeBps+9999n)/10000n;
    const deposit = fromChain==='Tron Nile'
      ? (get('KARE_SOLVER_TRON_DEPOSIT_ADDRESS','') || '')
      : (depositAddress || '');
    if(!deposit) throw Error(`Solver deposit address not configured for ${fromChain}. Set KARE_RELAYER_PRIVATE_KEY (EVM) or KARE_SOLVER_TRON_DEPOSIT_ADDRESS.`);
    return {
      provider:'kare-solver-relayer',
      type:'solver_relayer_testnet',
      simulated:false,
      label:'Kare Solver/Relayer (testnet bridge)',
      fromChain,fromAsset,toChain,toAsset,
      amountIn:fmt(amountIn,fromDec),
      amountOut:fmt(amountOut,toDec),
      solverFee:fmt(solverFee,fromDec),
      solverFeeAsset:fromAsset,
      decimals:fromDec,
      exchangeRate:fmt(rate,18),
      rateNote:`${fromAsset} → ${toAsset}; merchant receives exactly ${fmt(amountOut,toDec)} ${toAsset} before any configured network/payout costs.`,
      depositAddress:deposit,
      depositAddressNote:'Send the exact quoted testnet amount here, then submit the source tx hash. This address is shared by the solver; transaction hashes can only be used once.',
      payoutMode: toChain==='Meta Earth' ? (relayer?'auto':'needs_relayer') : toChain==='Arbitrum Sepolia' ? (arbRelayer?'auto':'needs_relayer') : 'needs_tron_relayer',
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
      // Keep the public env name short and stable: KARE_TOKEN_ARBITRUM_USDT.
      const tokenKey = fromChain === 'Arbitrum Sepolia'
        ? `KARE_TOKEN_ARBITRUM_${fromAsset.toUpperCase()}`
        : `KARE_TOKEN_META_EARTH_${fromAsset.toUpperCase()}`;
      const tokenAddress = (env?.[tokenKey] ?? process.env?.[tokenKey] ?? null)
        || (fromChain==='Meta Earth' ? get(`KARE_PAYOUT_TOKEN_META_EARTH_${fromAsset.toUpperCase()}`,'') : '')
        || null;
      if(!isNative&&!tokenAddress)throw Error(`${tokenKey} must be configured before accepting ${fromAsset} deposits.`);
      const rpcOverride = get(fromChain==='Arbitrum Sepolia'?'ARBITRUM_SEPOLIA_RPC_URL': fromChain==='Meta Earth'?'ME_RPC_URL':'', '');
      proof = await verifyEvmDeposit({chain:fromChain,txHash:sourceTxHash,expectedTo:order?.quote?.depositAddress,expectedAmount,asset:fromAsset,tokenAddress,rpcUrl:rpcOverride||null});
    } else if(fromChain==='Tron Nile'){
      const tokenAddress=get('KARE_TOKEN_TRON_NILE_USDT','');
      const expectedAmount=parseUnits(String(order.quote?.amountIn||order.amount),decimalsOf(fromAsset));
      proof = await verifyTronDeposit({txHash:sourceTxHash,expectedTo:order?.quote?.depositAddress,expectedAmount,tokenAddress,rpcUrl:get('TRON_API_BASE','')||null});
    } else {
      throw Error('Unsupported source chain for solver verification.');
    }
    const record={provider:'kare-solver-relayer',type:'source_deposit_verified',source:proof,verifiedAt:new Date().toISOString()};
    if(intent){ intent.status='source_verified'; intent.source=proof; }
    return record;
  }

  async function fillOnMe({order,merchant,sourceProof}){
    // Payout should follow merchant-selected payout chain/asset.
    if(order.payoutChain==='Tron Nile'){
      if(order.payoutAsset!=='USDT')return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_ASSET',sourceProof,note:'Tron Nile currently pays USDT only.'};
      const key=get('KARE_RELAYER_TRON_NILE_PRIVATE_KEY','');
      const tokenAddress=get('KARE_PAYOUT_TOKEN_TRON_NILE_USDT','')||get('KARE_TOKEN_TRON_NILE_USDT','');
      if(!key)return {provider:'kare-solver-relayer',status:'AWAITING_RELAYER',sourceProof,note:'Tron Nile payout needs KARE_RELAYER_TRON_NILE_PRIVATE_KEY.'};
      if(!tokenAddress)return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_ASSET',sourceProof,note:'Configure KARE_PAYOUT_TOKEN_TRON_NILE_USDT.'};
      const payoutAddr=merchant?.payoutWallet;if(!payoutAddr)return {provider:'kare-solver-relayer',status:'INVALID_PAYOUT_ADDRESS',sourceProof,note:'Merchant Tron payout wallet missing.'};
      const tron=new TronWeb({fullHost:get('TRON_API_BASE','https://nile.trongrid.io'),privateKey:key});
      const amount=parseUnits(String(order.amount),6),contract=await tron.contract().at(tokenAddress);
      const txHash=await contract.transfer(payoutAddr,amount.toString()).send({feeLimit:100_000_000});
      return {provider:'kare-solver-relayer',status:'SUCCESS',type:'tron_nile_trc20_payout',sourceProof,payout:{txHash,to:payoutAddr,amount:amount.toString(),asset:'USDT',token:tokenAddress,chain:'Tron Nile',relayer:tron.defaultAddress.base58}};
    }
    if(order.payoutChain==='Arbitrum Sepolia'){
      if(!arbRelayer)return {provider:'kare-solver-relayer',status:'AWAITING_RELAYER',sourceProof,note:'Arbitrum Sepolia payout needs KARE_RELAYER_ARBITRUM_SEPOLIA_PRIVATE_KEY.'};
      const payoutAddr=merchant?.payoutWallet;if(!payoutAddr)return {provider:'kare-solver-relayer',status:'INVALID_PAYOUT_ADDRESS',sourceProof,note:'Merchant payout wallet missing.'};
      const tokenAddress=get('KARE_PAYOUT_TOKEN_ARBITRUM_SEPOLIA_USDT','');if(order.payoutAsset!=='USDT'||!tokenAddress)return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_ASSET',sourceProof,note:'Arbitrum Sepolia payout requires USDT and KARE_PAYOUT_TOKEN_ARBITRUM_SEPOLIA_USDT.'};
      const amount=parseUnits(String(order.amount),6), token=new ethers.Contract(tokenAddress,['function transfer(address to,uint256 amount) returns (bool)','function balanceOf(address) view returns (uint256)','function decimals() view returns (uint8)'],arbRelayer),balance=await token.balanceOf(await arbRelayer.getAddress());
      if(balance<amount)return {provider:'kare-solver-relayer',status:'RELAYER_UNFUNDED',sourceProof,note:'Arbitrum Sepolia payout relayer has insufficient test USDT.'};
      const tx=await token.transfer(payoutAddr,amount),receipt=await tx.wait(1);return {provider:'kare-solver-relayer',status:'SUCCESS',type:'arbitrum_sepolia_erc20_payout',sourceProof,payout:{txHash:tx.hash,blockNumber:receipt?.blockNumber??null,to:payoutAddr,amount:amount.toString(),asset:'USDT',token:tokenAddress,chain:'Arbitrum Sepolia',relayer:await arbRelayer.getAddress()}};
    }
    if(!relayer) return {provider:'kare-solver-relayer',status:'AWAITING_RELAYER',sourceProof,note:'Meta Earth payout needs KARE_RELAYER_PRIVATE_KEY.'};
    if(order.payoutChain !== 'Meta Earth') return {provider:'kare-solver-relayer',status:'UNSUPPORTED_PAYOUT_CHAIN',sourceProof,note:`Payout for ${order.payoutChain} is not configured. No payment was marked paid.`};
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
