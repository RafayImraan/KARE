// x402 V2 402 challenge helper only. Does not verify, settle or grant access.
// Payment authorization and settlement must use an independently reviewed facilitator.
export function createPaymentRequired({resourceUrl,description='Protected resource',network,asset,payTo,amount,maxTimeoutSeconds=60}){
 let url;try{url=new URL(resourceUrl)}catch{throw Error('Invalid resource URL.')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.hash||url.href.length>2048)throw Error('Invalid resource URL.');
 if(typeof description!=='string'||description.length>240||/[\r\n]/.test(description))throw Error('Invalid resource description.');
 if(typeof network!=='string'||!/^eip155:[1-9][0-9]*$/.test(network)||typeof amount!=='string'||!/^[1-9][0-9]*$/.test(amount)||amount.length>78||BigInt(amount)>=(1n<<256n))throw Error('Invalid payment requirement.');
 if(!/^0x[0-9a-f]{40}$/i.test(asset||'')||!/^0x[0-9a-f]{40}$/i.test(payTo||'')||/^0x0{40}$/i.test(asset)||/^0x0{40}$/i.test(payTo)||!Number.isInteger(maxTimeoutSeconds)||maxTimeoutSeconds<1||maxTimeoutSeconds>3600)throw Error('Invalid asset, recipient or timeout.');
 return {x402Version:2,resource:{url:url.href,description,mimeType:'application/json'},accepts:[{scheme:'exact',network,amount,asset,payTo,maxTimeoutSeconds}]};
}
export function paymentRequiredHeader(challenge){if(!challenge||challenge.x402Version!==2||!Array.isArray(challenge.accepts)||challenge.accepts.length!==1)throw Error('Invalid x402 challenge.');return Buffer.from(JSON.stringify(challenge),'utf8').toString('base64');}
export function sendPaymentRequired(res,challenge){const header=paymentRequiredHeader(challenge);res.writeHead(402,{'PAYMENT-REQUIRED':header,'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'Payment required. Payment verification and settlement are not enabled in this prototype.'}));}
