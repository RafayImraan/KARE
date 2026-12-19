const decode=h=>{if(typeof h!=='string'||h.length>32768||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(h))throw Error('Malformed payment header.');return JSON.parse(Buffer.from(h,'base64').toString('utf8'))};
const encode=o=>Buffer.from(JSON.stringify(o),'utf8').toString('base64');
// Explicitly restricted GET-only demonstration client. Signer must not broadcast.
// Budget is in-memory only and cannot secure real funds.
export async function paidGet(url,{allowedUrl,allowedPayTo,budget,authorize,fetchFn=fetch}){
 const u=new URL(url);if(u.href!==allowedUrl||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))||u.username||u.password||u.hash)throw Error('URL is not allowlisted.');
 if(!/^0x[0-9a-f]{40}$/i.test(allowedPayTo||'')||!budget||typeof authorize!=='function')throw Error('Invalid agent policy.');
 const first=await fetchFn(u.href,{method:'GET',redirect:'error'});if(first.status!==402)return {response:first,paid:false};
 const challenge=decode(first.headers.get('payment-required'));if(challenge.x402Version!==2||challenge.resource?.url!==u.href||!Array.isArray(challenge.accepts)||challenge.accepts.length!==1)throw Error('Unexpected payment challenge.');
 const req=challenge.accepts[0];if(req.scheme!=='exact'||(req.extra?.paymentFlow&&req.extra.paymentFlow!=='authorization')||(req.extra?.assetTransferMethod&&req.extra.assetTransferMethod!=='eip3009')||!Number.isInteger(req.maxTimeoutSeconds)||req.maxTimeoutSeconds<1||req.maxTimeoutSeconds>600||typeof req.payTo!=='string'||req.payTo.toLowerCase()!==allowedPayTo.toLowerCase())throw Error('Unapproved payment requirement.');
 const reservation=await budget.reserve({network:req.network,asset:req.asset,amount:req.amount});let signed;
 try{signed=await authorize({resource:challenge.resource,requirement:req})}catch(e){await budget.releaseBeforeBroadcast(reservation);throw e}
 if(!signed||typeof signed!=='object'||Array.isArray(signed)){await budget.releaseBeforeBroadcast(reservation);throw Error('Signer returned invalid authorization.');}
 const payload={x402Version:2,resource:challenge.resource,accepted:req,payload:signed};let response;
 try{response=await fetchFn(u.href,{method:'GET',redirect:'error',headers:{'PAYMENT-SIGNATURE':encode(payload)}})}catch{throw Error('Payment outcome unknown; budget reservation retained for reconciliation.')}
 if(response.status!==200)throw Error('Payment not confirmed; budget reservation retained for reconciliation.');
 let receipt;try{receipt=decode(response.headers.get('payment-response'))}catch{throw Error('Missing payment receipt; budget reservation retained for reconciliation.')}
 if(receipt.success!==true||receipt.network!==req.network||typeof receipt.transaction!=='string'||!receipt.transaction)throw Error('Invalid payment receipt; budget reservation retained for reconciliation.');
 await budget.commit(reservation);return {response,paid:true,receipt};
}
