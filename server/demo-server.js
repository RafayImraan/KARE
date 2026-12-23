// Local demo HTTP server: static SPA + shared demo API (same handlers as Vercel functions).
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createDemoApi, SOURCE_CHAINS, LOGIN_OPTIONS, ASSETS} from './demo-api.js';

export {SOURCE_CHAINS, LOGIN_OPTIONS, ASSETS};

const root=resolve('dist');
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY'};
const json=(res,status,data,extra={})=>{res.writeHead(status,{...headers,...extra,'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};

export async function createDemoServer(env=process.env){
  const api=createDemoApi(env);
  const server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,'http://localhost');
      if(u.pathname.startsWith('/api/')){
        let raw='';
        for await(const c of req){raw+=c; if(Buffer.byteLength(raw)>120000) return json(res,413,{error:'Request too large.'});}
        const out=await api.handle({method:req.method,pathname:u.pathname,body:raw,headers:req.headers,query:Object.fromEntries(u.searchParams)});
        return json(res,out.status,out.body,out.headers);
      }
      if(req.method!=='GET'&&req.method!=='HEAD') return json(res,405,{error:'Method not allowed'});
      let path; try{path=decodeURIComponent(u.pathname)}catch{return json(res,400,{error:'Bad path'})}
      if(path==='/') path='/index.html';
      const file=resolve(root,'.'+path);
      if(file!==root && !file.startsWith(root+sep)) return json(res,403,{error:'Forbidden'});
      let stt=null; try{stt=await stat(file)}catch{}
      const f=stt && stt.isFile() ? file : resolve(root,'index.html'); // SPA fallback
      const data=await readFile(f).catch(()=>null); if(!data) return json(res,404,{error:'Not found'});
      const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'}[extname(f).toLowerCase()]||'application/octet-stream';
      res.writeHead(200,{...headers,'content-type':type}); res.end(req.method==='HEAD'?undefined:data);
    }catch(e){ return json(res,400,{error:e.message||'Bad request'}); }
  });
  return {server,async listen(port=8788,host='127.0.0.1'){await new Promise((ok,err)=>server.listen(port,host,ok).on('error',err)); return server.address();},close:()=>new Promise(r=>server.close(r)),_internal:{secret:api.secret,mode:api.mode}};
}
