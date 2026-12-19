import {randomBytes} from 'node:crypto';import {getAddress} from 'ethers';
// Testnet EIP-3009 authorization only. Caller supplies a preconfigured trusted signer.
// Does not transfer tokens; facilitator settles. Do not accept token domain from an untrusted server.
export function createEip3009Authorizer({signer,network,asset,tokenName,tokenVersion}){
 if(!signer||typeof signer.signTypedData!=='function'||typeof signer.getAddress!=='function'||!/^eip155:[1-9][0-9]*$/.test(network||'')||!/^0x[0-9a-f]{40}$/i.test(asset||'')||/^0x0{40}$/i.test(asset)||typeof tokenName!=='string'||!tokenName||tokenName.length>128||typeof tokenVersion!=='string'||!tokenVersion||tokenVersion.length>32)throw Error('Invalid EIP-3009 policy.');
 const chain=BigInt(network.split(':')[1]);if(chain>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Invalid chain ID.');
 return async function authorize({requirement:r}){
  if(r.scheme!=='exact'||r.network!==network||typeof r.asset!=='string'||r.asset.toLowerCase()!==asset.toLowerCase()||r.extra?.name!==tokenName||r.extra?.version!==tokenVersion||(r.extra?.assetTransferMethod&&r.extra.assetTransferMethod!=='eip3009')||(r.extra?.paymentFlow&&r.extra.paymentFlow!=='authorization')||!/^0x[0-9a-f]{40}$/i.test(r.payTo||'')||!/^([1-9][0-9]{0,77})$/.test(r.amount||'')||BigInt(r.amount)>=(1n<<256n)||!Number.isInteger(r.maxTimeoutSeconds)||r.maxTimeoutSeconds<1||r.maxTimeoutSeconds>600)throw Error('Unapproved EIP-3009 requirement.');
  const from=getAddress(await signer.getAddress()),to=getAddress(r.payTo),now=Math.floor(Date.now()/1000);if(/^0x0{40}$/i.test(to))throw Error('Invalid recipient.');
  const authorization={from,to,value:r.amount,validAfter:String(now-5),validBefore:String(now+r.maxTimeoutSeconds),nonce:'0x'+randomBytes(32).toString('hex')};
  const domain={name:tokenName,version:tokenVersion,chainId:Number(chain),verifyingContract:getAddress(asset)};
  const types={TransferWithAuthorization:[{name:'from',type:'address'},{name:'to',type:'address'},{name:'value',type:'uint256'},{name:'validAfter',type:'uint256'},{name:'validBefore',type:'uint256'},{name:'nonce',type:'bytes32'}]};
  return {signature:await signer.signTypedData(domain,types,authorization),authorization};
 };
}
