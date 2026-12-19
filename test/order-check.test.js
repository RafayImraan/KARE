import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareOrder} from '../server/order-check.js';
const expected={chainId:400,contract:'0x88Cfedd5cf32C777025353126ACd67cDB1214F4e',merchant:'0xda24d0425dAc6De9Cc5485282473e7F2bF005303',token:'0x0000000000000000000000000000000000000000',id:'0x'+'11'.repeat(32),amountBaseUnits:'100'};
const paid={...expected,status:'paid',observedAt:{blockNumber:20,blockHash:'0x'+'ab'.repeat(32)}};
test('independent merchant order must match all fields and paid status',()=>{
 assert.equal(compareOrder(expected,paid).match,true);
 for(const [field,val] of Object.entries({chainId:401,contract:'0x0000000000000000000000000000000000000001',merchant:'0x0000000000000000000000000000000000000001',token:'0x0000000000000000000000000000000000000001',id:'0x'+'22'.repeat(32),amountBaseUnits:'101',status:'unpaid'}))assert.equal(compareOrder(expected,{...paid,[field]:val}).match,false,field);
 assert.equal(compareOrder(expected,null).match,false);
});
test('rejects invalid expected orders rather than approving them',()=>{
 for(const patch of [{amountBaseUnits:'0'},{amountBaseUnits:'01'},{amountBaseUnits:'1e3'},{amountBaseUnits:(1n<<256n).toString()},{id:'0x'+'00'.repeat(32)},{merchant:'junk'},{contract:'0x0000000000000000000000000000000000000000'}])assert.throws(()=>compareOrder({...expected,...patch},paid),/Invalid/);
});
