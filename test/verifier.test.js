import {test} from 'node:test';
import assert from 'node:assert/strict';
import ganache from 'ganache';
import {BrowserProvider,ContractFactory,keccak256,toUtf8Bytes,ZeroAddress} from 'ethers';
import {createVerifier} from '../server/verifier.js';
import {createHttpServer} from '../server/http.js';
import artifact from '../src/settlement-artifact.json' with { type:'json' };

test('server verifies matching contract and merchant at a confirmed block; rejects wrong context', async()=>{
 const chain=ganache.provider({logging:{quiet:true},chain:{chainId:400,hardfork:'shanghai'}});
 try{
  const provider=new BrowserProvider(chain,undefined,{cacheTimeout:-1});const merchant=await provider.getSigner(0), payer=await provider.getSigner(1);
  const c=await new ContractFactory(artifact.abi,artifact.bytecode,merchant).deploy();await c.waitForDeployment();
  const address=await c.getAddress(), owner=await merchant.getAddress(), genesisHash=(await provider.getBlock(0)).hash;
  const id=keccak256(toUtf8Bytes('server-order'));const now=(await provider.getBlock('latest')).timestamp;
  await(await c.createInvoice(id,123n,now+3600)).wait();
  const verify=createVerifier({provider,contractAddress:address,merchantAddress:owner,genesisHash,confirmations:1});
  let result=await verify(id);assert.equal(result.status,'unpaid');assert.equal(result.amountBaseUnits,'123');assert.equal(result.token,ZeroAddress);
  await(await c.connect(payer).pay(id,{value:123n})).wait();result=await verify(id);assert.equal(result.status,'paid');assert.ok(result.observedAt.blockHash);
  await assert.rejects(verify('bogus'),/Invalid invoice ID/);
  const wrong=createVerifier({provider,contractAddress:address,merchantAddress:await payer.getAddress(),genesisHash,confirmations:1});await assert.rejects(wrong(id),/configured merchant/);
  const badGenesis=createVerifier({provider,contractAddress:address,merchantAddress:owner,genesisHash:'0x'+'11'.repeat(32),confirmations:1});await assert.rejects(badGenesis(id),/genesis/);
  const badContract=createVerifier({provider,contractAddress:await payer.getAddress(),merchantAddress:owner,genesisHash,confirmations:1});await assert.rejects(badContract(id),/bytecode/);
  const slower=createVerifier({provider,contractAddress:address,merchantAddress:owner,genesisHash,confirmations:2});assert.equal((await slower(id)).status,'unpaid');
 }finally{await chain.disconnect()}
});
test('HTTP API refuses unexpected routes and methods; hides backend errors',async()=>{
 const server=createHttpServer(async()=>{throw Error('secret detail')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const url=`http://127.0.0.1:${server.address().port}`;let r=await fetch(url+'/health');assert.equal(r.status,200);r=await fetch(url+'/v1/invoices/0x'+'12'.repeat(32));assert.equal(r.status,503);assert.equal((await r.text()).includes('secret'),false);r=await fetch(url+'/v1/invoices/nope');assert.equal(r.status,404);r=await fetch(url+'/health',{method:'POST'});assert.equal(r.status,405)}finally{await new Promise(r=>server.close(r))}
});
test('curl RPC transport makes fixed JSON-RPC requests and rejects unsafe URLs',async()=>{
 const {createCurlRpc}=await import('../server/curl-rpc.js');const {createServer}=await import('node:http');
 assert.throws(()=>createCurlRpc('http://example.com'),/HTTPS/);assert.throws(()=>createCurlRpc('https://user:pass@example.com'),/credentials/);
 const s=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{const msg=JSON.parse(body);res.setHeader('content-type','application/json');res.end(JSON.stringify({jsonrpc:'2.0',id:msg.id,result:msg.method==='eth_chainId'?'0x190':'0x4'}))})});
 await new Promise(r=>s.listen(0,'127.0.0.1',r));try{const rpc=createCurlRpc(`http://127.0.0.1:${s.address().port}`);assert.equal((await rpc.getNetwork()).chainId,400n);assert.equal(await rpc.getBlockNumber(),4)}finally{await new Promise(r=>s.close(r))}
});
