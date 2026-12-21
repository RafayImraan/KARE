import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createDemoServer} from '../server/demo-server.js';

function rpcServer(handlers){
  return createServer((req,res)=>{
    let body=''; req.on('data',c=>body+=c); req.on('end',()=>{
      const j=JSON.parse(body||'{}');
      const r = handlers(j);
      res.writeHead(200,{'content-type':'application/json'}); res.end(JSON.stringify({jsonrpc:'2.0',id:j.id,result:r.result,error:r.error}));
    });
  });
}

test('solver quote + source deposit verification (relayer not configured)', async () => {
  // mock Arbitrum Sepolia RPC (native ETH deposit)
  const source = rpcServer((j)=>{
    const tx='0x'+'b'.repeat(64);
    const map={
      eth_chainId:{result:'0x66eee'}, // 421614
      eth_blockNumber:{result:'0x64'},
      eth_getTransactionReceipt:{result:{status:'0x1',blockNumber:'0x60',transactionHash:tx,logs:[]}},
      eth_getTransactionByHash:{result:{from:'0x1111111111111111111111111111111111111111',to:'0x3333333333333333333333333333333333333333',value:'0x8ac7230489e80000'}} // 10 ETH
    };
    return map[j.method]||{result:null};
  });
  await new Promise(r=>source.listen(0,'127.0.0.1',r));
  const sourceUrl=`http://127.0.0.1:${source.address().port}`;
  const prev=process.env.ARBITRUM_SEPOLIA_RPC_URL; process.env.ARBITRUM_SEPOLIA_RPC_URL=sourceUrl;
  const demo = await createDemoServer({PORT:'0',ARBITRUM_SEPOLIA_RPC_URL:sourceUrl,KARE_SOLVER_EVM_DEPOSIT_ADDRESS:'0x3333333333333333333333333333333333333333'});
  const addr = await demo.listen(0,'127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const cfg = await (await fetch(base+'/api/config')).json();
    assert.deepEqual(cfg.sourceChains.slice(0,4), ['Meta Earth','Arbitrum','Ethereum','Tron']);
    assert.ok(cfg.sourceChains.length >= 31);
    assert.equal(cfg.mode, 'solver-relayer-testnet');

    const m = await (await fetch(base+'/api/merchant/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'ME Wallet',name:'North Star',payoutChain:'Meta Earth',payoutAsset:'MEC',payoutWallet:'0x1111111111111111111111111111111111111111',webhookUrl:''})})).json();
    const o = await (await fetch(base+'/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({merchantId:m.merchant.id,amount:'10',product:'Demo Order'})})).json();
    const q = await (await fetch(base+'/api/quote',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.order.id,fromChain:'Arbitrum',fromAsset:'ETH'})})).json();
    assert.equal(q.kareFee,'0%');
    assert.equal(q.quote.provider, 'kare-solver-relayer');
    assert.equal(q.quote.simulated, false);
    assert.equal(q.quote.depositAddress, '0x3333333333333333333333333333333333333333');

    // confirm without source hash
    const bad = await (await fetch(base+'/api/orders/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.order.id})})).json();
    assert.match(bad.error,/source chain deposit transaction hash|source chain deposit tx hash/i);

    // confirm with real-verified source deposit; no relayer key => pending fill
    const c = await (await fetch(base+'/api/orders/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.order.id,sourceTxHash:'0x'+'b'.repeat(64)})})).json();
    assert.equal(c.ok,false);
    assert.equal(c.fill.status,'AWAITING_RELAYER');
    assert.equal(c.order.status,'source_verified');
  } finally {
    process.env.ARBITRUM_SEPOLIA_RPC_URL = prev;
    await demo.close();
    await new Promise(r=>source.close(r));
  }
});

test('manual ME tx hash verification uses RPC and emits signed order.paid', async () => {
  const rpc = createServer((req,res)=>{
    let body=''; req.on('data',c=>body+=c); req.on('end',()=>{
      const j=JSON.parse(body||'{}');
      const txHash = (j.params?.[0]||'').toLowerCase();
      const result = ({
        eth_chainId: '0x190',
        eth_getBlockByNumber: {hash:'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a'},
        eth_getTransactionReceipt: {status:'0x1', blockNumber:'0x2a', transactionHash:txHash||('0x'+'a'.repeat(64))},
        eth_getTransactionByHash: {from:'0x1111111111111111111111111111111111111111', to:'0x2222222222222222222222222222222222222222', value:'0xde0b6b3a7640000'}
      })[j.method] ?? null;
      res.writeHead(200,{'content-type':'application/json'}); res.end(JSON.stringify({jsonrpc:'2.0',id:j.id,result}));
    });
  });
  await new Promise(r=>rpc.listen(0,'127.0.0.1',r));
  const rpcUrl = `http://127.0.0.1:${rpc.address().port}`;
  const demo = await createDemoServer({ME_RPC_URL:rpcUrl, ME_GENESIS_HASH:'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a'});
  const addr = await demo.listen(0,'127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const m = await (await fetch(base+'/api/merchant/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'ME Wallet',name:'Shop',payoutChain:'Meta Earth',payoutAsset:'MEC',payoutWallet:'0x1111111111111111111111111111111111111111',webhookUrl:''})})).json();
    const o = await (await fetch(base+'/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({merchantId:m.merchant.id,amount:'10',product:'Demo Order'})})).json();
    const txHash = '0x'+'a'.repeat(64);
    const resp = await fetch(base+'/api/orders/verify-me-tx',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:o.order.id,txHash})});
    const v = await resp.json();
    assert.equal(resp.status, 200, JSON.stringify(v));
    assert.equal(v.ok, true);
    assert.equal(v.order.status, 'paid');
    assert.equal(v.order.settlement.verified, true);
    assert.equal(v.order.settlement.chainId, 400);
    assert.equal(v.webhook.delivery.delivered, true);
    assert.match(v.webhook.signature, /^t=\d+,v1=[a-f0-9]{64}$/);
  } finally {
    await demo.close();
    await new Promise(r=>rpc.close(r));
  }
});


