import fs from 'node:fs';
import solc from 'solc';
const names=['KareSettlement','KareTestToken','KareTestUSDT','KareSwapPay','KareMockRouter','KareAuthorizationTestToken','KareIntentResolver','KareIntentSettlement'];
const artifactNames={KareSettlement:'settlement',KareTestToken:'token',KareTestUSDT:'arbitrum-test-usdt',KareSwapPay:'swap-pay',KareMockRouter:'mock-router',KareAuthorizationTestToken:'authorization-token',KareIntentResolver:'intent-resolver',KareIntentSettlement:'intent-settlement'};
const sourceFiles={...Object.fromEntries(names.slice(0,6).map(name=>[name,name+'.sol'])),KareIntentResolver:'KareIntentResolver.sol',KareIntentSettlement:'KareIntentResolver.sol'};
const sources=Object.fromEntries([...new Set(Object.values(sourceFiles))].map(file=>[file,{content:fs.readFileSync('contracts/'+file,'utf8')} ]));
const input={language:'Solidity',sources,settings:{evmVersion:'paris',optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}}};
const output=JSON.parse(solc.compile(JSON.stringify(input),{import:(path)=>{try{return {contents:fs.readFileSync('node_modules/'+path,'utf8')}}catch{return {error:'Import not found: '+path}}}}));
const errors=(output.errors||[]).filter(e=>e.severity==='error'); if(errors.length)throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
for(const name of names){const artifact=output.contracts[sourceFiles[name]][name];fs.writeFileSync('src/'+artifactNames[name]+'-artifact.json',JSON.stringify({contractName:name,abi:artifact.abi,bytecode:'0x'+artifact.evm.bytecode.object,deployedBytecode:'0x'+artifact.evm.deployedBytecode.object,immutableReferences:artifact.evm.deployedBytecode.immutableReferences||{},compiler:solc.version(),evmVersion:'paris'},null,2)+'\n');}
console.log('Compiled settlement, intent resolver, test tokens, swap adapter and local mock router (Paris target)');
