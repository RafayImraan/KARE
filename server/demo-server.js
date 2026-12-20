// Demo store + gateway API. Simulation by default; NEAR Intents adapter can be wired via env.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {signWebhook,verifyWebhook} from '../packages/kare-webhooks/index.js';
import {createSolverRelayer} from './solver-relayer.js';
async function meRpc(rpcUrl, method,params){
  const body=JSON.stringify({jsonrpc:'2.0',id:1,method,params});
  const res=await fetch(rpcUrl,{method:'POST',headers:{'content-type':'application/json'},body,signal:AbortSignal.timeout(15000)});
  const text=await res.text();
  let r; try{r=JSON.parse(text);}catch{throw Error('ME RPC bad response');}
  if(!res.ok || r.error || !Object.hasOwn(r,'result')) throw Error(r?.error?.message || 'ME RPC request failed.');
  return r.result;
}
async function verifyMeTxHash(txHash, rpcUrl=DEFAULT_ME_RPC, genesisExpected=DEFAULT_ME_GENESIS){
  if(typeof txHash!=='string' || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw Error('Enter a valid ME testnet tx hash (0x + 64 hex chars).');
  const [chainId, genesis, receipt, tx] = await Promise.all([
    meRpc(rpcUrl,'eth_chainId',[]),
    meRpc(rpcUrl,'eth_getBlockByNumber',['0x0',false]),
    meRpc(rpcUrl,'eth_getTransactionReceipt',[txHash]),
    meRpc(rpcUrl,'eth_getTransactionByHash',[txHash])
  ]);
  if(BigInt(chainId)!==400n) throw Error('RPC is not ME chain 400.');
  if((genesis?.hash||'').toLowerCase()!==genesisExpected.toLowerCase()) throw Error('ME genesis hash mismatch.');
  if(!receipt) throw Error('Transaction not found on ME testnet.');
  if(receipt.status!=='0x1') throw Error('Transaction found but failed (status != success).');
  return {
    verified:true,
    chainId:400,
    rpc:rpcUrl,
    txHash:txHash.toLowerCase(),
    blockNumber: receipt.blockNumber,
    from: tx?.from || null,
    to: tx?.to || null,
    value: tx?.value || null,
    status:'success'
  };
}

export const SOURCE_CHAINS=['Meta Earth','Arbitrum','Ethereum','Tron'];
export const LOGIN_OPTIONS=['Email magic link','ME Wallet','EVM Wallet','Tron Wallet'];
export const ASSETS={ 'Meta Earth':['MEC','USDT'], Arbitrum:['USDC','ETH','USDT'], Ethereum:['ETH','USDC','USDT'], Tron:['USDT','TRX'] };
const DEFAULT_ME_RPC = 'https://beta-hub-8545.explorer-testnet.me';
const DEFAULT_ME_GENESIS = '0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';
const root=resolve('dist');
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY'};
const json=(res,status,data)=>{res.writeHead(status,{...headers,'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
async function body(req,limit=120000){let s='';for await(const c of req){s+=c;if(Buffer.byteLength(s)>limit)throw Error('Request too large.')}const v=JSON.parse(s||'{}');if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid request.');return v}
const parseUnits=s=>{if(typeof s!=='string'||!/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,6})?$/.test(s))throw Error('Enter amount with up to 6 decimals.');const [a,b='']=s.split('.');const n=BigInt(a)*1000000n+BigInt((b+'000000').slice(0,6));if(n===0n)throw Error('Amount must be positive.');return n};
const fmt=n=>{const a=n/1000000n,b=(n%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return a.toString()+(b?'.'+b:'')};
const pick=(arr,v)=>arr.includes(v)?v:null;
const text=(v,max)=>typeof v==='string'&&v.trim()&&v.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v.trim():null;
const addr=(v,chain)=>{if(typeof v!=='string')return null;const s=v.trim();if(chain==='Tron')return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)?s:null;return /^0x[0-9a-fA-F]{40}$/.test(s)?s:null};

function createNearAdapter(env){
  const base=env.NEAR_INTENTS_API_BASE; // e.g. https://1click.chaindefuser.com
  const key=env.NEAR_INTENTS_API_KEY||'';
  if(!base) return null;
  const h={'content-type':'application/json',...(key?{authorization:`Bearer ${key}`}:{} )};
  return {
    name:'near-intents-1click',
    async quote(input){ // input: {fromChain,fromAsset,toChain,toAsset,amount}
      const r=await fetch(new URL('/v0/quote',base),{method:'POST',headers:h,body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
      const d=await r.json().catch(()=>({})); if(!r.ok) throw Error(d.message||d.error||'NEAR Intents quote failed.'); return d;
    },
    async status(depositAddress){
      const r=await fetch(new URL('/v0/status?depositAddress='+encodeURIComponent(depositAddress),base),{headers:h,signal:AbortSignal.timeout(15000)});
      const d=await r.json().catch(()=>({})); if(!r.ok) throw Error(d.message||d.error||'NEAR Intents status failed.'); return d;
    }
  };
}

function simulatedQuote({fromChain,fromAsset,toChain,toAsset,amount}){
  const amountIn=parseUnits(amount); const fee=(amountIn*25n+9999n)/10000n; // 0.25% simulated swap/network fee
  return {provider:'simulated',fromChain,fromAsset,toChain,toAsset,amountOut:fmt(amountIn),amountIn:fmt(amountIn+fee),fee:fmt(fee),feeAsset:fromAsset,rate:'1:1 illustrative (not a live quote)',depositAddress:'KARE-DEMO-DO-NOT-SEND-'+randomBytes(10).toString('hex').toUpperCase(),expiresAt:new Date(Date.now()+15*60*1000).toISOString(),notice:'Simulation only. Never send real funds.'};
}

export async function createDemoServer(env=process.env){
  const secret=env.KARE_WEBHOOK_SECRET||randomBytes(32).toString('hex');
  const near=createNearAdapter(env);
  const solver=createSolverRelayer(env);
  const ME_RPC = env.ME_RPC_URL || DEFAULT_ME_RPC;
  const ME_GENESIS = (env.ME_GENESIS_HASH || DEFAULT_ME_GENESIS).toLowerCase();
  const merchants=new Map(),orders=new Map(),webhooks=[];
  const server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,'http://localhost');
      if(u.pathname==='/api/health'&&req.method==='GET') return json(res,200,{ok:true,mode:solver.mode,sourceChains:SOURCE_CHAINS,meRpc:ME_RPC,relayer:solver.relayerAddress,depositAddress:solver.depositAddress});
      if(u.pathname==='/api/config'&&req.method==='GET') return json(res,200,{mode:solver.mode,sourceChains:SOURCE_CHAINS,loginOptions:LOGIN_OPTIONS,assets:ASSETS,settlementChains:SOURCE_CHAINS,webhookEvent:'order.paid',meRpc:ME_RPC,relayer:solver.relayerAddress,depositAddress:solver.depositAddress});
      if(u.pathname==='/api/merchant/setup'&&req.method==='POST'){
        const b=await body(req); const login=pick(LOGIN_OPTIONS,b.login), name=text(b.name,60), payoutChain=pick(SOURCE_CHAINS,b.payoutChain);
        const payoutAsset=text(b.payoutAsset,24), payoutWallet=addr(b.payoutWallet,payoutChain), webhookUrl=text(b.webhookUrl,300);
        const logo=typeof b.logo==='string'?b.logo:'';
        if(!login||!name||!payoutChain||!payoutAsset||!payoutWallet) return json(res,400,{error:'Complete merchant setup (login, name, payout chain/coin, payout wallet).'});
        if(logo && (logo.length>100000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo))) return json(res,400,{error:'Logo must be PNG/JPEG/WebP under 100KB.'});
        if(webhookUrl && !/^https?:\/\//.test(webhookUrl)) return json(res,400,{error:'Webhook URL must be http(s).'});
        const m={id:randomUUID(),login,name,payoutChain,payoutAsset,payoutWallet,webhookUrl:webhookUrl||'',logo,createdAt:new Date().toISOString(),verified:true,simulation:true};
        merchants.set(m.id,m); return json(res,201,{merchant:{...m,logo:m.logo? '[set]':''},notice:'Demo setup stored in memory. Wallet/email verification is simulated unless real auth is configured.'});
      }
      if(u.pathname==='/api/orders'&&req.method==='POST'){
        const b=await body(req); const m=merchants.get(b.merchantId); const amount=text(String(b.amount||''),20);
        const product=text(b.product||'Order',80);
        if(!m||!amount) return json(res,400,{error:'Merchant and amount required.'}); parseUnits(amount);
        const order={id:randomUUID(),merchantId:m.id,product,amount,amountAsset:m.payoutAsset,payoutChain:m.payoutChain,payoutAsset:m.payoutAsset,status:'pending',createdAt:new Date().toISOString(),quote:null,events:[]};
        orders.set(order.id,order); return json(res,201,{order,checkoutUrl:`/pay/${order.id}`});
      }
      if(u.pathname.startsWith('/api/orders/')&&req.method==='GET'){
        const id=u.pathname.split('/')[3]; const o=orders.get(id); if(!o) return json(res,404,{error:'Order not found.'});
        const m=merchants.get(o.merchantId); return json(res,200,{order:{...o,merchant:{id:m.id,name:m.name,payoutChain:m.payoutChain,payoutAsset:m.payoutAsset,payoutWallet:m.payoutWallet,logo:m.logo,webhookUrl:m.webhookUrl}}});
      }
      if(u.pathname==='/api/quote'&&req.method==='POST'){
        const b=await body(req); const o=orders.get(b.orderId); if(!o) return json(res,404,{error:'Order not found.'});
        const fromChain=pick(SOURCE_CHAINS,b.fromChain), fromAsset=text(b.fromAsset,24); if(!fromChain||!fromAsset) return json(res,400,{error:'Select source chain and coin.'});
        const allowed=ASSETS[fromChain]||[]; if(!allowed.includes(fromAsset)) return json(res,400,{error:'Selected asset not available for this source chain in demo.'});
        let quote; let mode=solver.mode;
        // Cross-chain path: use Kare solver/relayer (real verification + optional ME payout). NEAR Intents off-chain is not used.
        if(fromChain==='Meta Earth' && o.payoutChain==='Meta Earth' && fromAsset===o.payoutAsset){
          quote = simulatedQuote({fromChain,fromAsset,toChain:o.payoutChain,toAsset:o.payoutAsset,amount:o.amount});
          quote={...quote,provider:'same-chain-demo',label:'Same-chain demo (no bridge needed)',simulated:false};
          mode='same-chain';
        } else {
          quote = await solver.quote({fromChain,fromAsset,toChain:o.payoutChain,toAsset:o.payoutAsset,amount:o.amount});
          const intent = await solver.createIntent({orderId:o.id,quote});
          quote.intentId = intent.id;
        }
        o.quote=quote; o.fromChain=fromChain; o.fromAsset=fromAsset; o.status='quoted';
        return json(res,200,{orderId:o.id,mode,quote,merchantReceives:{amount:o.amount,asset:o.payoutAsset,chain:o.payoutChain},kareFee:'0%'});
      }
      async function emitPaidWebhook(o, settlement){
        o.status='paid'; o.paidAt=o.paidAt||new Date().toISOString(); o.settlement=settlement;
        const event={id:'evt_'+randomUUID().replace(/-/g,''),type:'order.paid',createdAt:o.paidAt,data:{orderId:o.id,merchantId:o.merchantId,amount:o.amount,asset:o.payoutAsset,payoutChain:o.payoutChain,fromChain:o.fromChain,fromAsset:o.fromAsset,depositAddress:o.quote?.depositAddress||null,settlement}};
        const raw=JSON.stringify(event); const sig=signWebhook(raw,secret);
        const m=merchants.get(o.merchantId);
        let delivery={delivered:false,target:'built-in-receiver',signature:sig};
        const recv=await fetch(new URL('/api/webhooks/receiver', 'http://127.0.0.1:'+server.address().port),{method:'POST',headers:{'content-type':'application/json','kare-signature':sig},body:raw}).catch(e=>({ok:false,statusText:e.message}));
        delivery.delivered=!!recv.ok; delivery.receiverStatus=recv.status||0;
        if(m?.webhookUrl && /^https?:\/\//.test(m.webhookUrl)){
          try{ const out=await fetch(m.webhookUrl,{method:'POST',headers:{'content-type':'application/json','kare-signature':sig,'user-agent':'Kare-Demo/0.1'},body:raw,signal:AbortSignal.timeout(5000)}); delivery.external={url:m.webhookUrl,ok:out.ok,status:out.status}; }
          catch(e){ delivery.external={url:m.webhookUrl,ok:false,error:e.message}; }
        }
        o.lastWebhook={eventId:event.id,signature:sig,delivery}; webhooks.unshift({event,delivery}); if(webhooks.length>50) webhooks.length=50;
        return {ok:true,order:o,webhook:o.lastWebhook};
      }

      if(u.pathname==='/api/orders/confirm'&&req.method==='POST'){
        const b=await body(req); const o=orders.get(b.orderId); if(!o||!o.quote) return json(res,400,{error:'Order/quote not found.'});
        if(o.status==='paid') return json(res,200,{ok:true,order:o,webhook:o.lastWebhook||null,notice:'Already paid.'});
        // Real solver/relayer path: require source tx hash, verify source deposit, then fill on ME (if relayer configured).
        if(o.quote?.provider==='kare-solver-relayer'){
          const sourceTxHash = text(String(b.sourceTxHash||''),120);
          if(!sourceTxHash) return json(res,400,{error:'Provide source chain deposit tx hash for solver verification.'});
          let sourceProof;
          try{ sourceProof = await solver.verifySourceDeposit({intentId:o.quote.intentId,order:o,sourceTxHash}); }
          catch(e){ return json(res,400,{error:'Source deposit verification failed.',reason:e.message}); }
          const m=merchants.get(o.merchantId);
          let fill;
          try{ fill = await solver.fillOnMe({order:o,merchant:m,sourceProof}); }
          catch(e){ return json(res,502,{error:'ME payout failed.',reason:e.message,sourceProof}); }
          o.sourceProof=sourceProof; o.fill=fill;
          if(fill.status==='SUCCESS'){
            const out = await emitPaidWebhook(o, {provider:'kare-solver-relayer',status:'SUCCESS',sourceProof,fill});
            return json(res,200,{...out,notice:'Source deposit verified and ME payout sent by relayer. Signed order.paid webhook emitted.'});
          }
          o.status='source_verified';
          return json(res,202,{ok:false,order:o,sourceProof,fill,notice:fill.note||'Source verified; payout pending relayer/config.'});
        }
        // Same-chain/manual demo confirm (no real transfer)
        const settlement={provider:o.quote.provider||'simulated',status:'SUCCESS',txHash:'SIMULATED-'+randomBytes(8).toString('hex'),note:'Simulated same-chain confirmation. No on-chain transfer executed.'};
        const out = await emitPaidWebhook(o, settlement);
        return json(res,200,{...out,notice:'Simulated settlement confirmed (no real transfer executed).'});
      }
      if(u.pathname==='/api/orders/verify-me-tx'&&req.method==='POST'){
        const b=await body(req); const o=orders.get(b.orderId); if(!o) return json(res,404,{error:'Order not found.'});
        if(o.status==='paid' && o?.settlement?.txHash?.toLowerCase()===String(b.txHash||'').toLowerCase()) return json(res,200,{ok:true,order:o,webhook:o.lastWebhook||null,notice:'Already verified.'});
        let proof;
        try{ proof = await verifyMeTxHash(String(b.txHash||''), ME_RPC, ME_GENESIS); }
        catch(e){ return json(res,400,{error:'ME RPC verification failed.',reason:e.message}); }
        const settlement={provider:'me-rpc',type:'me_testnet_tx_verification',...proof,note:'Verified by ME RPC (chainId+genesis+receipt status). Amount/recipient matching to order requires manual check unless order was on-chain.'};
        const out = await emitPaidWebhook(o, settlement);
        return json(res,200,{...out,notice:'ME testnet transaction verified by RPC. Signed order.paid webhook emitted.'});
      }
      if(u.pathname==='/api/webhooks/receiver'&&req.method==='POST'){
        let raw=''; for await(const c of req){raw+=c; if(Buffer.byteLength(raw)>20000) return json(res,413,{error:'Too large'}); }
        const sig=req.headers['kare-signature']; if(!verifyWebhook(raw,sig,secret)) return json(res,401,{error:'Invalid signature'});
        const event=JSON.parse(raw); return json(res,200,{received:true,eventId:event.id,type:event.type});
      }
      if(u.pathname==='/api/webhooks/recent'&&req.method==='GET') return json(res,200,{items:webhooks.slice(0,10)});

      if(req.method!=='GET'&&req.method!=='HEAD') return json(res,405,{error:'Method not allowed'});
      let path; try{path=decodeURIComponent(u.pathname)}catch{return json(res,400,{error:'Bad path'})}
      if(path==='/') path='/index.html';
      const file=resolve(root,'.'+path);
      if(file!==root && !file.startsWith(root+sep)) return json(res,403,{error:'Forbidden'});
      let stt=null; try{stt=await stat(file)}catch{}
      const f=stt && stt.isFile() ? file : resolve(root,'index.html'); // SPA fallback
      const data=await readFile(f).catch(()=>null); if(!data) return json(res,404,{error:'Not found'});
      const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'}[extname(f).toLowerCase()]||'application/octet-stream';
      res.writeHead(200,{...headers,'content-type':type}); res.end(req.method==='HEAD'?undefined:data);
    }catch(e){ return json(res,400,{error:e.message||'Bad request'}); }
  });
  return {server,async listen(port=8788,host='127.0.0.1'){await new Promise((ok,err)=>server.listen(port,host,ok).on('error',err)); return server.address();},close:()=>new Promise(r=>server.close(r)),_internal:{merchants,orders,webhooks,secret,near:!!near}};
}
