import fs from 'node:fs';
import solc from 'solc';
const source=fs.readFileSync('contracts/KareSettlement.sol','utf8');
const input={language:'Solidity',sources:{'KareSettlement.sol':{content:source}},settings:{evmVersion:'paris',optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}};
const output=JSON.parse(solc.compile(JSON.stringify(input)));
const errors=(output.errors||[]).filter(e=>e.severity==='error'); if(errors.length)throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
const artifact=output.contracts['KareSettlement.sol'].KareSettlement;
fs.writeFileSync('src/settlement-artifact.json',JSON.stringify({contractName:'KareSettlement',abi:artifact.abi,bytecode:'0x'+artifact.evm.bytecode.object,deployedBytecode:'0x'+artifact.evm.deployedBytecode.object,compiler:solc.version(),evmVersion:'paris'},null,2)+'\n');
console.log('Compiled KareSettlement (Paris target)');
