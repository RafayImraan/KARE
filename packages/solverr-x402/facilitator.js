// HTTP adapter for an operator-configured, trusted x402 facilitator. No discovery from clients.
export function createFacilitator({url,fetchFn=fetch,timeoutMs=8000}){
 let root;try{root=new URL(url)}catch{throw Error('Invalid facilitator URL.')}
 if(root.username||root.password||root.search||root.hash||!(root.protocol==='https:'||(root.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(root.hostname))))throw Error('Facilitator must use HTTPS or localhost.');
 if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000||typeof fetchFn!=='function')throw Error('Invalid facilitator configuration.');if(!root.pathname.endsWith('/'))root.pathname+='/';
 async function call(method,path,packet){const target=new URL(path,root);let response;try{response=await fetchFn(target.href,{method,headers:{accept:'application/json',...(packet?{'content-type':'application/json'}:{})},...(packet?{body:JSON.stringify(packet)}:{}),redirect:'error',signal:AbortSignal.timeout(timeoutMs)})}catch{throw Error('Facilitator unavailable; settlement status may be unknown.')}
 if(!response.ok)throw Error('Facilitator returned an error.');const reader=response.body?.getReader();if(!reader)throw Error('Facilitator response missing.');let chunks=[],total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>32768){await reader.cancel();throw Error('Facilitator response too large.')}chunks.push(value)}}finally{reader.releaseLock()}
 let body;try{body=JSON.parse(Buffer.concat(chunks.map(x=>Buffer.from(x))).toString('utf8'))}catch{throw Error('Invalid facilitator response.')};if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid facilitator response.');return body;}
 return Object.freeze({supported:()=>call('GET','supported'),verify:packet=>call('POST','verify',packet),settle:packet=>call('POST','settle',packet)});
}
