import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireMeTestnet,ME_TESTNET_GENESIS} from '../src/network.js';
const p=(chain,hash)=>({getNetwork:async()=>({chainId:chain}),getBlock:async()=>hash?{hash}:null});
test('testnet identity requires both chain ID and expected genesis',async()=>{
 await requireMeTestnet(p(400n,ME_TESTNET_GENESIS.toUpperCase().replace('0X','0x')));
 await assert.rejects(requireMeTestnet(p(1n,ME_TESTNET_GENESIS)),/Switch/);
 await assert.rejects(requireMeTestnet(p(400n,'0x'+'11'.repeat(32))),/does not match/);
 await assert.rejects(requireMeTestnet(p(400n,null)),/does not match/);
});
