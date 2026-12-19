// Experimental ME testnet only. Keep the service role key server-side.
import {createClient} from 'npm:@supabase/supabase-js@2.99.0';
import {getAddress,isAddress,verifyMessage,ZeroAddress} from 'npm:ethers@6.16.0';
const allowedOrigins=new Set(['http://localhost:5173','http://127.0.0.1:5173']);
const contract='0x88cfedd5cf32c777025353126acd67cdb1214f4e';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const supabase=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
function message(c,origin){return `Kare testnet order authorization\nOrigin: ${origin}\nAccount: ${c.merchant_id}\nChallenge: ${c.id}\nExpires: ${c.expires_at}\nChain ID: ${c.chain_id}\nContract: ${c.contract_address}\nInvoice: ${c.invoice_id}\nPayout wallet: ${c.merchant_address}\nToken: ${c.token_address}\nAmount base units: ${c.amount_base_units}\n\nThis signature creates a testnet expected order. It does not move funds.`}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'',allowed=allowedOrigins.has(origin);const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin',...(allowed?{'access-control-allow-origin':origin}:{})};
 const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});if(!allowed)return reply(403,{error:'Origin not allowed.'});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type, apikey, x-client-info'}});
 const path=new URL(req.url).pathname;if(req.method!=='POST'||!['/kare-merchant/v1/orders/challenge','/kare-merchant/v1/orders/commit','/functions/v1/kare-merchant/v1/orders/challenge','/functions/v1/kare-merchant/v1/orders/commit'].includes(path))return reply(404,{error:'Not found.'});
 if(!supabase)return reply(503,{error:'Backend configuration unavailable.'});if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return reply(415,{error:'JSON required.'});
 const bearer=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(req.headers.get('authorization')||'');if(!bearer)return reply(401,{error:'Authentication required.'});
 let body;try{const reader=req.body?.getReader();if(!reader)throw Error();let parts=[],length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>8192){await reader.cancel();return reply(413,{error:'Request too large.'})}parts.push(value)}const raw=new Uint8Array(length);let off=0;for(const p of parts){raw.set(p,off);off+=p.length}body=JSON.parse(new TextDecoder().decode(raw));if(!body||Array.isArray(body)||typeof body!=='object')throw Error()}catch{return reply(400,{error:'Invalid JSON.'})}
 const {data:userData,error:authError}=await supabase.auth.getUser(bearer[1]);const user=userData?.user;if(authError||!user||!uuid.test(user.id))return reply(401,{error:'Authentication required.'});
 const db=supabase.schema('kare');try{
  if(path.endsWith('/challenge')){
   const {chainId,id,merchant,token,amountBaseUnits}=body;if(chainId!==400||!isAddress(body.contract)||getAddress(body.contract).toLowerCase()!==contract||typeof id!=='string'||!/^0x[0-9a-f]{64}$/i.test(id)||/^0x0{64}$/i.test(id)||!isAddress(merchant)||getAddress(merchant)===ZeroAddress||!isAddress(token)||typeof amountBaseUnits!=='string'||!/^[1-9][0-9]{0,77}$/.test(amountBaseUnits)||BigInt(amountBaseUnits)>=(1n<<256n))return reply(400,{error:'Invalid testnet order.'});
   const {data:c,error}=await db.from('order_challenges').insert({merchant_id:user.id,chain_id:400,contract_address:contract,invoice_id:id.toLowerCase(),merchant_address:getAddress(merchant).toLowerCase(),token_address:getAddress(token).toLowerCase(),amount_base_units:amountBaseUnits}).select().single();if(error||!c)throw Error();return reply(201,{challengeId:c.id,message:message(c,origin),expiresAt:c.expires_at});
  }
  if(!uuid.test(body.challengeId||'')||typeof body.signature!=='string'||!/^0x[0-9a-f]{130}$/i.test(body.signature))return reply(400,{error:'Invalid signature or challenge.'});
  const {data:c,error}=await db.from('order_challenges').select('*').eq('id',body.challengeId).maybeSingle();if(error||!c||c.merchant_id!==user.id||c.consumed_at||Date.parse(c.expires_at)<=Date.now())return reply(400,{error:'Challenge invalid or expired.'});
  let recovered;try{recovered=getAddress(verifyMessage(message(c,origin),body.signature)).toLowerCase()}catch{return reply(400,{error:'Invalid signature.'})}if(recovered!==c.merchant_address)return reply(403,{error:'Wallet signature does not match payout address.'});
  const result=await db.rpc('consume_order_challenge',{p_challenge:c.id,p_user:user.id});if(result.error)throw Error();return reply(201,{orderId:result.data,status:'pending'});
 }catch{return reply(400,{error:'Order request failed. Check the account, invoice, signature and network.'})}
});
