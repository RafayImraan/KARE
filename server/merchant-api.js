import {createServer} from 'node:http';
import {getAddress,verifyMessage} from 'ethers';
import {compareOrder} from './order-check.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import {orderMessage} from '../src/order-message.js';
export function createMerchantApi({origin,authenticate,db,allowedContract}){
 if(typeof authenticate!=='function'||!db||!/^https?:\/\//.test(origin)||new URL(origin).origin!==origin)throw Error('Invalid API configuration.');const contract=getAddress(allowedContract).toLowerCase();
 const fail=(res,code,msg)=>{res.writeHead(code);res.end(JSON.stringify({error:msg}))};
 return createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(req.headers.origin!==origin)return fail(res,403,'Origin not allowed.');res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
  if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','authorization, content-type');res.writeHead(204);return res.end()}
  if(req.method!=='POST'||!['/v1/orders/challenge','/v1/orders/commit'].includes(req.url))return fail(res,404,'Not found.');
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return fail(res,415,'JSON required.');
  let data='';try{for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>8192)return fail(res,413,'Request too large.')}}catch{return fail(res,400,'Invalid request.')}
  let body;try{body=JSON.parse(data);if(!body||Array.isArray(body)||typeof body!=='object')throw Error()}catch{return fail(res,400,'Invalid JSON.')}
  const bearer=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(req.headers.authorization||'');if(!bearer)return fail(res,401,'Authentication required.');
  let user;try{user=await authenticate(bearer[1])}catch{return fail(res,503,'Authentication unavailable.')}if(!user||!uuid.test(user.id))return fail(res,401,'Authentication required.');
  try{
   if(req.url==='/v1/orders/challenge'){
    const x={chainId:body.chainId,contract:body.contract,id:body.id,merchant:body.merchant,token:body.token,amountBaseUnits:body.amountBaseUnits};compareOrder(x,null);if(getAddress(x.contract).toLowerCase()!==contract)throw Error('unsupported');
    const c=await db.createChallenge({merchant_id:user.id,chain_id:400,contract_address:contract,invoice_id:x.id.toLowerCase(),merchant_address:getAddress(x.merchant).toLowerCase(),token_address:getAddress(x.token).toLowerCase(),amount_base_units:x.amountBaseUnits});
    if(!uuid.test(c.id)||c.merchant_id!==user.id||typeof c.expires_at!=='string')throw Error('bad challenge');res.writeHead(201);return res.end(JSON.stringify({challengeId:c.id,message:orderMessage(c,origin),expiresAt:c.expires_at}));
   }
   if(!uuid.test(body.challengeId||'')||typeof body.signature!=='string'||!/^0x[0-9a-f]{130}$/i.test(body.signature))return fail(res,400,'Invalid signature or challenge.');
   const c=await db.getChallenge(body.challengeId);if(!c||c.merchant_id!==user.id||c.consumed_at||Date.parse(c.expires_at)<=Date.now())return fail(res,400,'Challenge invalid or expired.');
   let recovered;try{recovered=getAddress(verifyMessage(orderMessage(c,origin),body.signature)).toLowerCase()}catch{return fail(res,400,'Invalid signature.')}
   if(recovered!==c.merchant_address)return fail(res,403,'Wallet signature does not match payout address.');
   const orderId=await db.consumeChallenge(c.id,user.id);res.writeHead(201);return res.end(JSON.stringify({orderId,status:'pending'}));
  }catch{return fail(res,400,'Order request failed. Check the account, invoice, signature and network.')}
 });
}
