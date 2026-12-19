import {mkdir,open,link,unlink,readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {getAddress} from 'ethers';
import {compareOrder} from './order-check.js';

// Operator-local immutable order records. Not an authenticated, multi-tenant API.
// Atomic hard-link publication prevents two processes from silently overwriting an order.
export function createOrderStore(root){
 if(typeof root!=='string'||!root.trim())throw Error('Order store directory is required.');const dir=resolve(root);
 const canonical=o=>{compareOrder(o,null);return {chainId:o.chainId,contract:getAddress(o.contract),id:o.id.toLowerCase(),merchant:getAddress(o.merchant),token:getAddress(o.token),amountBaseUnits:o.amountBaseUnits}};
 const filename=o=>createHash('sha256').update(`${o.chainId}:${o.contract.toLowerCase()}:${o.id.toLowerCase()}`).digest('hex')+'.json';
 async function load(path){const stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)throw Error('Invalid stored order file.');const record=JSON.parse(await readFile(path,'utf8'));const order=canonical(record.order);if(record.version!==1||!Number.isSafeInteger(record.createdAt)||record.createdAt<1)throw Error('Invalid stored order record.');return {version:1,createdAt:record.createdAt,order};}
 return Object.freeze({
  async create(input){const order=canonical(input);await mkdir(dir,{recursive:true,mode:0o700});const dest=join(dir,filename(order)),tmp=join(dir,`.${randomUUID()}.tmp`);const record={version:1,createdAt:Date.now(),order};
   try{const f=await open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(record)+'\n','utf8');await f.sync()}finally{await f.close()}try{await link(tmp,dest);return {created:true,record}}catch(e){if(e.code!=='EEXIST')throw e;const prior=await load(dest);if(JSON.stringify(prior.order)!==JSON.stringify(order))throw Error('Invoice is already bound to different expected order fields.');return {created:false,record:prior}}}finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e})}
  },
  async get(identity){const order=canonical(identity);const record=await load(join(dir,filename(order)));if(JSON.stringify(record.order)!==JSON.stringify(order))throw Error('Stored order differs from expected fields.');return record;}
 });
}
