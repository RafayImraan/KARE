// Optional RPC transport for environments where Node's native HTTP stack is blocked.
// Requires curl. No shell is used; the endpoint is fixed by the operator at startup.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execFileAsync=promisify(execFile);
export function createCurlRpc(endpoint) {
  const u=new URL(endpoint);
  if(u.username || u.password || (u.protocol!=='https:' && !(['localhost','127.0.0.1'].includes(u.hostname) && u.protocol==='http:'))) throw Error('curl RPC requires HTTPS or local HTTP, without URL credentials.');
  let seq=0;
  async function request(method,params){
    const data=JSON.stringify({jsonrpc:'2.0',id:++seq,method,params});
    const {stdout}=await execFileAsync('curl',['--fail','--silent','--show-error','--max-time','15','-H','content-type: application/json','--data',data,endpoint],{timeout:17000,maxBuffer:1024*1024});
    const response=JSON.parse(stdout);if(response.error || !Object.hasOwn(response,'result')) throw Error('RPC request failed.');return response.result;
  }
  const tag=n=>typeof n==='number'?'0x'+n.toString(16):n;
  return {
    async getNetwork(){return {chainId:BigInt(await request('eth_chainId',[]))}},
    async getBlockNumber(){return Number(BigInt(await request('eth_blockNumber',[])))},
    async getBlock(n){const b=await request('eth_getBlockByNumber',[tag(n),false]);return b?{hash:b.hash,timestamp:Number(BigInt(b.timestamp))}:null},
    getCode(address,n){return request('eth_getCode',[address,tag(n)])},
    call({to,data,blockTag}){return request('eth_call',[{to,data},tag(blockTag)])}
  };
}
