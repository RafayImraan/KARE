import {mkdir,readdir,readFile,writeFile,rename,rm,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createOrderStore} from './order-store.js';
import {dispatchConfirmedOrder} from './webhook-dispatch.js';

// Single host / single worker only; directories must be private and operator-controlled.
// Delivered markers give at-least-once delivery, not exactly-once: recipients MUST deduplicate.
export async function createWebhookWorker({orderDir,stateDir,verifyForOrder,destination,secret,deliver=fetch,intervalMs=30000,log=()=>{}}){
 if(!orderDir||!stateDir||resolve(orderDir)===resolve(stateDir)||typeof verifyForOrder!=='function'||typeof log!=='function'||!Number.isInteger(intervalMs)||intervalMs<1000)throw Error('Invalid worker configuration.');
 const orders=resolve(orderDir),state=resolve(stateDir);await mkdir(orders,{recursive:true,mode:0o700});await mkdir(state,{recursive:true,mode:0o700});
 const lock=join(state,'worker.lock');try{await mkdir(lock,{mode:0o700})}catch(e){if(e.code==='EEXIST')throw Error('Worker lock exists. Stop the other worker; after a crash, inspect and manually remove worker.lock.');throw e}
 let closed=false,running=false,timer;const store=createOrderStore(orders);
 async function tick(){if(closed||running)return;running=true;try{
  const entries=(await readdir(orders)).filter(x=>/^[a-f0-9]{64}\.json$/.test(x)).sort();
  for(const name of entries){if(closed)break;const marker=join(state,name);try{await lstat(marker);continue}catch(e){if(e.code!=='ENOENT')throw e}
   try{const file=join(orders,name),info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||info.size>4096)throw Error('Invalid order file.');const record=JSON.parse(await readFile(file,'utf8'));const verifiedRecord=await store.get(record.order);
    // Refuse renamed or mismatched entries, and reuse existing order-store validation.
    const o=verifiedRecord.order;const expected=createHash('sha256').update(`${o.chainId}:${o.contract.toLowerCase()}:${o.id.toLowerCase()}`).digest('hex')+'.json';if(name!==expected)throw Error('Order filename mismatch.');
    const result=await dispatchConfirmedOrder({order:o,verify:verifyForOrder(o),destination,secret,deliver});
    const tmp=join(state,`.${randomUUID()}.tmp`);try{await writeFile(tmp,JSON.stringify({version:1,eventId:result.eventId,deliveredAt:Date.now()})+'\n',{flag:'wx',mode:0o600});await rename(tmp,marker)}finally{await rm(tmp,{force:true})}
    log({type:'delivered',eventId:result.eventId});
   }catch(e){log({type:'pending',orderFile:name,reason:e.message})}
  }
 }finally{running=false}}
 function start(){if(closed||timer)throw Error('Worker is closed or already started.');const loop=async()=>{try{await tick()}catch(e){log({type:'worker-error',reason:e.message})}if(!closed)timer=setTimeout(loop,intervalMs)};timer=setTimeout(loop,0)}
 async function close(){if(closed)return;closed=true;if(timer)clearTimeout(timer);while(running)await new Promise(r=>setTimeout(r,10));await rm(lock,{recursive:true,force:true})}
 return {tick,start,close};
}
