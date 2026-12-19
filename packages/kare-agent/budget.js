import {randomUUID} from 'node:crypto';
const amount=v=>{if(typeof v!=='string'||! /^(0|[1-9][0-9]*)$/.test(v)||v.length>78)throw Error('Amount must be an unsigned base-unit integer string.');const n=BigInt(v);if(n>=(1n<<256n))throw Error('Amount exceeds uint256.');return n};
// Process-local guard, not a wallet, signer, x402 client or persistent accounting system.
// Never release an ambiguous broadcast/settlement; reconcile externally first.
export function createBudget({network,asset,maxPerPayment,maxTotal}){
 if(typeof network!=='string'||!/^eip155:[1-9][0-9]*$/.test(network)||typeof asset!=='string'||!/^0x[0-9a-f]{40}$/i.test(asset)||/^0x0{40}$/i.test(asset))throw Error('Configure one EVM network and token.');
 const single=amount(maxPerPayment),total=amount(maxTotal);if(single===0n||total===0n||single>total)throw Error('Invalid spending limits.');
 let settled=0n;const pending=new Map();const sum=()=>[...pending.values()].reduce((a,v)=>a+v,0n);
 return Object.freeze({
  reserve(req){if(!req||req.network!==network||typeof req.asset!=='string'||req.asset.toLowerCase()!==asset.toLowerCase())throw Error('Network or asset not permitted.');const n=amount(req.amount);if(n===0n||n>single||settled+sum()+n>total)throw Error('Spending limit exceeded.');const id=randomUUID();pending.set(id,n);return id;},
  commit(id){if(!pending.has(id))throw Error('Unknown or resolved reservation.');settled+=pending.get(id);pending.delete(id);},
  releaseBeforeBroadcast(id){if(!pending.has(id))throw Error('Unknown or resolved reservation.');pending.delete(id);},
  snapshot(){return {network,asset,maxPerPayment:single.toString(),maxTotal:total.toString(),settled:settled.toString(),reserved:sum().toString()}}
 });
}
