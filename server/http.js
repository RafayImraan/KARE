import {createServer} from 'node:http';

export function createHttpServer(verify) {
  return createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    function reply(status,data){res.writeHead(status);res.end(JSON.stringify(data))}
    if(req.method!=='GET') return reply(405,{error:'Method not allowed'});
    const path=(req.url||'').split('?')[0];
    if(path==='/health') return reply(200,{ok:true,service:'Kare testnet verifier'});
    const match=/^\/v1\/invoices\/(0x[0-9a-fA-F]{64})$/.exec(path);
    if(!match) return reply(404,{error:'Not found'});
    try {return reply(200,await verify(match[1]))}
    catch(err){return reply(err.status===404?404:err.status===400?400:503,{error:err.status===404?'Invoice not found for this merchant.':err.status===400?'Invalid invoice ID.':'Verification unavailable. Do not fulfill the order.'})}
  });
}
