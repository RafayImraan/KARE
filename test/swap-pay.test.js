import {test} from 'node:test';
import assert from 'node:assert/strict';
import ganache from 'ganache';
import {BrowserProvider,ContractFactory,keccak256,toUtf8Bytes} from 'ethers';
import settlement from '../src/settlement-artifact.json' with {type:'json'};
import token from '../src/token-artifact.json' with {type:'json'};
import adapter from '../src/swap-pay-artifact.json' with {type:'json'};
import router from '../src/mock-router-artifact.json' with {type:'json'};
import {verifySwapConfig} from '../src/swap-checkout.js';
async function setup(){
 const chain=ganache.provider({logging:{quiet:true},chain:{chainId:400,hardfork:'shanghai'}});
 const p=new BrowserProvider(chain,undefined,{cacheTimeout:-1}),merchant=await p.getSigner(0),payer=await p.getSigner(1);
 async function deploy(a){const c=await new ContractFactory(a.abi,a.bytecode,merchant).deploy();await c.waitForDeployment();return c}
 const s=await deploy(settlement), input=await deploy(token),output=await deploy(token), r=await deploy(router);
 const a=await new ContractFactory(adapter.abi,adapter.bytecode,merchant).deploy(await s.getAddress(),await r.getAddress());await a.waitForDeployment();
 await(await input.connect(payer).faucet()).wait();await(await output.faucet()).wait();await(await output.transfer(await r.getAddress(),500_000_000n)).wait();
 const amount=10_000_000n,id=keccak256(toUtf8Bytes('swap-order'));const now=(await p.getBlock('latest')).timestamp;
 await(await s.createTokenInvoice(id,amount,now+3600,await output.getAddress())).wait();
 return {chain,p,merchant,payer,s,input,output,r,a,id,amount,now};
}
test('atomic swap pays exact invoice to merchant and attributes real payer',async()=>{const x=await setup();try{
 const {payer,merchant,s,input,output,r,a,id,amount,now}=x; const payerAddr=await payer.getAddress(),merchantAddr=await merchant.getAddress();
 const before=await output.balanceOf(merchantAddr), payerBefore=await input.balanceOf(payerAddr);
 await(await input.connect(payer).approve(await a.getAddress(),amount)).wait();
 const receipt=await(await a.connect(payer).swapAndPay(id,await input.getAddress(),amount,now+300)).wait();
 assert.equal(await output.balanceOf(merchantAddr),before+amount);assert.equal(await input.balanceOf(payerAddr),payerBefore-amount);
 assert.equal((await s.invoices(id)).paid,true);assert.equal(await input.balanceOf(await a.getAddress()),0n);assert.equal(await output.balanceOf(await a.getAddress()),0n);
 assert.equal(await input.allowance(await a.getAddress(),await r.getAddress()),0n);assert.equal(await output.allowance(await a.getAddress(),await s.getAddress()),0n);
 const event=receipt.logs.map(l=>{try{return a.interface.parseLog(l)}catch{return null}}).find(e=>e?.name==='SwapPayment');assert.equal(event.args.payer,payerAddr);assert.equal(event.args.merchant,merchantAddr);assert.equal(event.args.inputSpent,amount);
 await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,await input.getAddress(),amount,now+300));
 }finally{await x.chain.disconnect()}});
test('swap fails atomically on slippage, deadline, allowance, or insufficient liquidity',async()=>{const x=await setup();try{
 const {payer,s,input,output,r,a,id,amount,now,merchant}=x, inputAddr=await input.getAddress(), payerAddr=await payer.getAddress();
 const initial=await input.balanceOf(payerAddr), merchantBefore=await output.balanceOf(await merchant.getAddress());
 await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,inputAddr,amount-1n,now+300));
 await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,inputAddr,amount,now-1));
 await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,inputAddr,amount,now+300));
 await(await input.connect(payer).approve(await a.getAddress(),amount)).wait();
 const hugeId=keccak256(toUtf8Bytes('no-liquidity'));await(await s.createTokenInvoice(hugeId,900_000_000n,now+3600,await output.getAddress())).wait();
 await(await input.connect(payer).approve(await a.getAddress(),900_000_000n)).wait();
 await assert.rejects(a.connect(payer).swapAndPay(hugeId,inputAddr,900_000_000n,now+300,{gasLimit:2_000_000}).then(tx=>tx.wait()));
 assert.equal((await s.invoices(hugeId)).paid,false);assert.equal((await s.invoices(id)).paid,false);
 assert.equal(await input.balanceOf(payerAddr),initial);assert.equal(await output.balanceOf(await merchant.getAddress()),merchantBefore);
 assert.equal(await input.balanceOf(await a.getAddress()),0n);assert.equal(await output.balanceOf(await a.getAddress()),0n);assert.equal(await input.allowance(await a.getAddress(),await r.getAddress()),0n);
 }finally{await x.chain.disconnect()}});
test('adapter rejects same-token, cancelled and native invoices',async()=>{const x=await setup();try{
 const {payer,s,input,output,a,id,now,amount}=x;await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,await output.getAddress(),amount,now+300));
 await(await s.cancelInvoice(id)).wait();await assert.rejects(a.connect(payer).swapAndPay.staticCall(id,await input.getAddress(),amount,now+300));
 const native=keccak256(toUtf8Bytes('native'));await(await s.createInvoice(native,amount,now+3600)).wait();await assert.rejects(a.connect(payer).swapAndPay.staticCall(native,await input.getAddress(),amount,now+300));
 }finally{await x.chain.disconnect()}});

test('checkout verifies deployed adapter, immutable targets, token code and pinned router hash',async()=>{const x=await setup();try{
 const {p,s,input,output,r,a}=x;const cfg={adapter:await a.getAddress(),router:await r.getAddress(),inputToken:await input.getAddress(),routerCodeHash:keccak256(await p.getCode(await r.getAddress()))};
 const meView=new Proxy(p,{get(target,key){if(key==='getBlock')return async(n)=>n===0?{hash:'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a'}:target.getBlock(n);const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;}});
 await assert.rejects(verifySwapConfig(p,await s.getAddress(),await output.getAddress(),cfg),/genesis/);
 const route=await verifySwapConfig(meView,await s.getAddress(),await output.getAddress(),cfg);assert.equal(await route.router.getAmountIn(cfg.inputToken,await output.getAddress(),100n),100n);
 await assert.rejects(verifySwapConfig(meView,await s.getAddress(),await output.getAddress(),{...cfg,routerCodeHash:'0x'+'ab'.repeat(32)}),/router code/);
 await assert.rejects(verifySwapConfig(meView,await input.getAddress(),await output.getAddress(),cfg),/targets/);
 await assert.rejects(verifySwapConfig(meView,await s.getAddress(),await output.getAddress(),{...cfg,inputToken:await r.getAddress()}),/test tokens/);
 }finally{await x.chain.disconnect()}});
