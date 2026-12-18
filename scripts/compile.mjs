import fs from 'node:fs';
import solc from 'solc';
const names=['KareSettlement','KareTestToken'];
const sources=Object.fromEntries(names.map(name=>[name+'.sol',{content:fs.readFileSync('contracts/'+name+'.sol','utf8')} ]));
const input={language:'Solidity',sources,settings:{evmVersion:'paris',optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}};
const output=JSON.parse(solc.compile(JSON.stringify(input)));
const errors=(output.errors||[]).filter(e=>e.severity==='error'); if(errors.length)throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
for(const name of names){const artifact=output.contracts[name+'.sol'][name];fs.writeFileSync('src/'+(name==='KareSettlement'?'settlement':'token')+'-artifact.json',JSON.stringify({contractName:name,abi:artifact.abi,bytecode:'0x'+artifact.evm.bytecode.object,deployedBytecode:'0x'+artifact.evm.deployedBytecode.object,compiler:solc.version(),evmVersion:'paris'},null,2)+'\n');}
console.log('Compiled settlement and valueless test token (Paris target)');
