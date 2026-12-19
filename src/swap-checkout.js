import {Contract, getAddress, isAddress, keccak256} from 'ethers';
import swapArtifact from './swap-pay-artifact.json' with {type:'json'};
import tokenArtifact from './token-artifact.json' with {type:'json'};
const routerAbi=['function getAmountIn(address,address,uint256) view returns (uint256)'];

// Mask only compiler-reported immutable offsets, then verify getters separately.
export function matchesImmutableRuntime(code, artifact=swapArtifact){
 if(typeof code!=='string'||!/^0x[0-9a-f]*$/i.test(code)||code.length!==artifact.deployedBytecode.length)return false;
 const actual=code.slice(2).toLowerCase().split(''),expected=artifact.deployedBytecode.slice(2).toLowerCase().split('');
 for(const group of Object.values(artifact.immutableReferences||{}))for(const {start,length} of group){
  if(!Number.isInteger(start)||!Number.isInteger(length)||start<0||length<1||(start+length)*2>actual.length)return false;
  actual.fill('0',start*2,(start+length)*2);expected.fill('0',start*2,(start+length)*2);
 }
 return actual.join('')===expected.join('');
}
export function validSwapConfig(c){return !!(c && isAddress(c.adapter)&&isAddress(c.router)&&isAddress(c.inputToken)&&/^0x[0-9a-f]{64}$/i.test(c.routerCodeHash||''));}
export async function verifySwapConfig(provider,settlementAddress,outputToken,c){
 if(!validSwapConfig(c))throw Error('Test swap is not configured.');
 if((await provider.getNetwork()).chainId!==400n)throw Error('Switch to ME Testnet.');
 const genesis=await provider.getBlock(0);const expectedGenesis='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';
 if(!genesis?.hash || genesis.hash.toLowerCase()!==expectedGenesis.toLowerCase())throw Error('Network genesis does not match ME Testnet.');
 if(!isAddress(settlementAddress)||!isAddress(outputToken)||getAddress(c.inputToken)===getAddress(outputToken))throw Error('Swap asset or settlement configuration is invalid.');
 const [adapterCode,routerCode,inputCode,outputCode]=await Promise.all([provider.getCode(c.adapter),provider.getCode(c.router),provider.getCode(c.inputToken),provider.getCode(outputToken)]);
 if(!matchesImmutableRuntime(adapterCode))throw Error('Swap adapter code does not match the Kare build.');
 if(routerCode==='0x'||keccak256(routerCode).toLowerCase()!==c.routerCodeHash.toLowerCase())throw Error('Swap router code does not match the configured router.');
 if(inputCode.toLowerCase()!==tokenArtifact.deployedBytecode.toLowerCase()||outputCode.toLowerCase()!==tokenArtifact.deployedBytecode.toLowerCase())throw Error('Only Kare valueless test tokens are supported.');
 const adapter=new Contract(c.adapter,swapArtifact.abi,provider);
 if(getAddress(await adapter.settlement())!==getAddress(settlementAddress)||getAddress(await adapter.router())!==getAddress(c.router))throw Error('Swap adapter targets do not match the configured route.');
 return {adapter,router:new Contract(c.router,routerAbi,provider),input:new Contract(c.inputToken,tokenArtifact.abi,provider)};
}
