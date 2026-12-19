import {createHash} from 'node:crypto';
import {compareOrder} from './order-check.js';
import {signWebhook} from '../packages/kare-webhooks/index.js';

// Operator-configured URL and verifier only. Never accept a destination from an HTTP caller.
// Manual dispatch is at-least-once: recipients MUST deduplicate the stable event id.
export async function dispatchConfirmedOrder({order,verify,destination,secret,deliver=fetch,now=Math.floor(Date.now()/1000),timeoutMs=8000}){
 if(typeof verify!=='function'||typeof deliver!=='function')throw Error('Trusted verifier and delivery function required.');
 let url;try{url=new URL(destination)}catch{throw Error('Invalid webhook destination.')}
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port&&url.port!=='443'||url.hostname==='localhost'||!url.hostname.includes('.')||/^\d+[.]/.test(url.hostname)||url.hostname.includes(':'))throw Error('Destination must be an operator-controlled public HTTPS hostname on port 443.');
 if(typeof secret!=='string'||Buffer.byteLength(secret,'utf8')<32)throw Error('Webhook secret must be at least 32 bytes.');
 if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000)throw Error('Invalid webhook timeout.');
 // Validate expected fields before any network call, then read chain state through trusted verifier.
 compareOrder(order,null);const observed=await verify(order.id),match=compareOrder(order,observed);
 if(!match.match)throw Error('Order is not confirmed paid; no webhook sent.');
 const identity=`${order.chainId}:${order.contract.toLowerCase()}:${order.id.toLowerCase()}`;
 const eventId='evt_'+createHash('sha256').update(identity).digest('hex');
 const event={id:eventId,type:'payment.settled',livemode:false,data:{chainId:observed.chainId,contract:observed.contract,invoiceId:observed.id,merchant:observed.merchant,token:observed.token,amountBaseUnits:observed.amountBaseUnits,observedAt:observed.observedAt}};
 const body=JSON.stringify(event),signature=signWebhook(body,secret,{timestamp:now});
 let response;try{response=await deliver(url.href,{method:'POST',headers:{'content-type':'application/json','kare-signature':signature,'user-agent':'Kare-Testnet-Webhook/1'},body,redirect:'error',signal:AbortSignal.timeout(timeoutMs)})}catch{throw Error('Webhook delivery failed or timed out; delivery status is unknown. Retry using the same event ID after checking recipient.')}
 if(!response.ok)throw Error(`Webhook endpoint returned HTTP ${response.status}; delivery not acknowledged.`);
 return {eventId,status:response.status,observedAt:observed.observedAt};
}
