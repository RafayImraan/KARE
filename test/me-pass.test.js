import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMePassProbe} from '../src/me-pass.js';
const address='0x1234567890123456789012345678901234567890';
test('ME Pass read-only request correlates callback and discards sensitive fields', async()=>{
 let request; const host={jsToApp:{postMessage:raw=>{request=JSON.parse(raw)}}}; const probe=createMePassProbe(host);
 assert.equal(probe.available(),true);const result=probe.getAddress();
 assert.equal(request.method,'getUserInfo'); assert.equal(request.params.method,'getUserInfo');
 host.MeConnect({method:'getUserInfo',params:{methodId:'wrong',address}});
 host.MeConnect({method:'getUserInfo',params:{methodId:request.params.methodId,result:true,data:{address,token:'secret'}}});
 assert.deepEqual(await result,{address}); probe.dispose();
});
test('ME Pass rejects failures and malformed addresses; no signing API exposed',async()=>{
 let sent;const host={flutter_inappwebview:{callHandler:(_,p)=>{sent=JSON.parse(p)}}};const p=createMePassProbe(host);
 const first=p.getAddress();host.MeConnect({method:'getUserInfo',params:{methodId:sent.params.methodId,result:false}});await assert.rejects(first,/declined/);
 const second=p.getAddress();host.MeConnect({method:'getUserInfo',params:{methodId:sent.params.methodId,address:'<script>'}});await assert.rejects(second,/valid address/);
 assert.equal(p.sendAuthSign,undefined);p.dispose();
});
test('host absent, timeout, late replies and dispose are handled',async()=>{
 const absent=createMePassProbe({});assert.equal(absent.available(),false);await assert.rejects(absent.getAddress(),/not detected/);absent.dispose();
 let sent;let forwarded=0;const previous=()=>forwarded++;const host={MeConnect:previous,jsToApp:{postMessage:p=>sent=JSON.parse(p)}};const p=createMePassProbe(host,{timeoutMs:5});
 const waiting=p.getAddress();await assert.rejects(waiting,/did not respond/);host.MeConnect({method:'getUserInfo',params:{methodId:sent.params.methodId,address}});assert.equal(forwarded,1);
 const cancelled=p.getAddress();p.dispose();await assert.rejects(cancelled,/cancelled/);assert.equal(host.MeConnect,previous);
});
test('concurrent callbacks do not cross-wire',async()=>{let list=[];const host={jsToApp:{postMessage:p=>list.push(JSON.parse(p))}};const p=createMePassProbe(host);const a=p.getAddress(),b=p.getAddress();const other='0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';host.MeConnect({method:'getUserInfo',params:{methodId:list[1].params.methodId,address:other}});host.MeConnect({method:'getUserInfo',params:{methodId:list[0].params.methodId,address}});assert.equal((await a).address,address);assert.equal((await b).address,other);p.dispose()});
