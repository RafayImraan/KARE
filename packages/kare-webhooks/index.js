import {createHmac,timingSafeEqual} from 'node:crypto';
// Signing primitives only: caller must establish confirmed settlement and delivery persistence.
function validSecret(secret){if(typeof secret!=='string'||Buffer.byteLength(secret,'utf8')<32)throw Error('Webhook secret must be at least 32 bytes.');}
export function signWebhook(rawBody,secret,{timestamp=Math.floor(Date.now()/1000)}={}){
 validSecret(secret);if(typeof rawBody!=='string'||!Number.isSafeInteger(timestamp)||timestamp<=0)throw Error('Invalid webhook body or timestamp.');
 const digest=createHmac('sha256',secret).update(String(timestamp)+'.','utf8').update(rawBody,'utf8').digest('hex');
 return `t=${timestamp},v1=${digest}`;
}
export function verifyWebhook(rawBody,header,secret,{now=Math.floor(Date.now()/1000),toleranceSeconds=300}={}){
 try{validSecret(secret);if(typeof rawBody!=='string'||typeof header!=='string'||!Number.isSafeInteger(now)||!Number.isSafeInteger(toleranceSeconds)||toleranceSeconds<0||toleranceSeconds>900)return false;
 const match=/^t=([1-9][0-9]{0,15}),v1=([0-9a-f]{64})$/.exec(header);if(!match)return false;
 const timestamp=Number(match[1]);if(!Number.isSafeInteger(timestamp)||Math.abs(now-timestamp)>toleranceSeconds)return false;
 const expected=signWebhook(rawBody,secret,{timestamp}).split('v1=')[1];return timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(match[2],'hex'));
 }catch{return false}
}
