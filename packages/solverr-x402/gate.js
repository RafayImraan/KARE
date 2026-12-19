import {createHash} from 'node:crypto';
import {paymentRequiredHeader} from './index.js';
const b64=o=>Buffer.from(JSON.stringify(o),'utf8').toString('base64');
const canonical=(x,depth=0)=>{if(depth>32)throw Error('Payment payload too deeply nested.');return Array.isArray(x)?'['+x.map(v=>canonical(v,depth+1)).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}':JSON.stringify(x)};
const encodeReq=x=>JSON.stringify([x.scheme,x.network,x.amount,x.asset?.toLowerCase(),x.payTo?.toLowerCase(),x.maxTimeoutSeconds,x.extra??null]);
function decodePayload(h){if(typeof h!=='string'||h.length>32768||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(h))throw Error('Malformed payment header.');const raw=Buffer.from(h,'base64');if(raw.toString('base64')!==h)throw Error('Malformed payment header.');return JSON.parse(raw.toString('utf8'));}
// Experimental GET-only authorization flow, with an explicitly injected trusted facilitator.
// Process-local replay protection is NOT safe for multiple workers or production.
export function createPaymentGate({challenge,facilitator,readResource,maxTracked=10000}){
 if(challenge?.x402Version!==2||challenge.accepts?.length!==1||!facilitator||typeof facilitator.verify!=='function'||typeof facilitator.settle!=='function'||typeof readResource!=='function'||!Number.isInteger(maxTracked)||maxTracked<1||maxTracked>100000)throw Error('Invalid gate configuration.');
 const pinned=JSON.parse(JSON.stringify(challenge)),requirement=pinned.accepts[0];if(requirement.scheme!=='exact'||(requirement.extra?.paymentFlow&&requirement.extra.paymentFlow!=='authorization'))throw Error('Only exact authorization flow is supported.');
 const tracked=new Map();
 return async function gate(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
  const reply=(status,body)=>{res.writeHead(status);res.end(JSON.stringify(body))};
  const required=()=>{res.setHeader('PAYMENT-REQUIRED',paymentRequiredHeader(pinned));reply(402,{error:'Payment required'})};
  if(req.method!=='GET')return reply(405,{error:'GET only'});
  const header=req.headers['payment-signature'];if(!header)return required();let payload;
  try{payload=decodePayload(header);if(payload.x402Version!==2||!payload.payload||encodeReq(payload.accepted)!==encodeReq(requirement)||payload.resource?.url!==pinned.resource.url)throw Error()}catch{return reply(400,{error:'Invalid payment payload'})}
  let fingerprint;try{fingerprint=createHash('sha256').update(canonical(payload.payload)).digest('hex')}catch{return reply(400,{error:'Invalid payment payload'})}if(tracked.has(fingerprint))return reply(409,{error:'Payment payload already used or pending.'});if(tracked.size>=maxTracked)return reply(503,{error:'Replay store full.'});tracked.set(fingerprint,'verifying');
  const packet={x402Version:2,paymentPayload:payload,paymentRequirements:requirement};let verification;
  try{verification=await facilitator.verify(packet)}catch{tracked.delete(fingerprint);return reply(503,{error:'Payment verification unavailable.'})}
  if(verification?.isValid!==true||typeof verification.payer!=='string'||!/^0x[0-9a-f]{40}$/i.test(verification.payer)){tracked.delete(fingerprint);return required()}
  let result;try{result=await readResource()}catch{tracked.delete(fingerprint);return reply(500,{error:'Resource unavailable; no settlement requested.'})}
  tracked.set(fingerprint,'settlement_pending');let settlement;
  try{settlement=await facilitator.settle(packet)}catch{return reply(503,{error:'Settlement outcome unknown; do not retry automatically.'})}
  if(settlement?.success!==true||settlement.network!==requirement.network||typeof settlement.transaction!=='string'||!settlement.transaction||typeof settlement.payer!=='string'||settlement.payer.toLowerCase()!==verification.payer.toLowerCase())return reply(503,{error:'Settlement not confirmed; reconciliation required.'});
  tracked.set(fingerprint,'used');res.setHeader('PAYMENT-RESPONSE',b64(settlement));reply(200,result);
 };
}
