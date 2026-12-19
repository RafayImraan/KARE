import {Interface, getAddress, isAddress, ZeroAddress} from 'ethers';
import artifact from '../src/settlement-artifact.json' with { type: 'json' };

// Observations come from the configured RPC, not from the checkout or browser.
// A merchant must compare these values with an independently stored order.
export function createVerifier({provider, contractAddress, merchantAddress, genesisHash, confirmations = 3}) {
  if (!isAddress(contractAddress) || !isAddress(merchantAddress)) throw Error('Configure valid trusted contract and merchant addresses.');
  const trustedContract=getAddress(contractAddress), trustedMerchant=getAddress(merchantAddress);
  if (typeof genesisHash!=='string' || !/^0x[0-9a-fA-F]{64}$/.test(genesisHash)) throw Error('Configure a trusted genesis block hash.');
  if (trustedContract===ZeroAddress || trustedMerchant===ZeroAddress) throw Error('Zero address is not allowed.');
  if (!Number.isSafeInteger(confirmations) || confirmations<1 || confirmations>1000) throw Error('Confirmations must be between 1 and 1000.');
  return async function verify(id) {
    if (typeof id!=='string' || !/^0x[0-9a-fA-F]{64}$/.test(id) || /^0x0{64}$/.test(id)) throw Object.assign(new Error('Invalid invoice ID.'),{status:400});
    if ((await provider.getNetwork()).chainId!==400n) throw Error('RPC is not configured for chain ID 400.');
    const genesis=await provider.getBlock(0);
    if (!genesis || genesis.hash?.toLowerCase()!==genesisHash.toLowerCase()) throw Error('RPC genesis hash does not match the configured network.');
    const latest=await provider.getBlockNumber();
    const blockNumber=latest-confirmations+1;
    if (blockNumber<0) throw Error('Insufficient chain history.');
    const block=await provider.getBlock(blockNumber);
    if (!block || !block.hash) throw Error('Confirmed block unavailable.');
    const code=await provider.getCode(trustedContract,blockNumber);
    if (code.toLowerCase()!==artifact.deployedBytecode.toLowerCase()) throw Error('Trusted contract bytecode does not match this Kare build.');
    const iface=new Interface(artifact.abi);
    const result=await provider.call({to:trustedContract,data:iface.encodeFunctionData('invoices',[id]),blockTag:blockNumber});
    const i=iface.decodeFunctionResult('invoices',result);
    if (i.merchant===ZeroAddress) throw Object.assign(new Error('Invoice not found at the confirmed block.'),{status:404});
    if (getAddress(i.merchant)!==trustedMerchant) throw Object.assign(new Error('Invoice does not belong to the configured merchant.'),{status:404});
    const check=await provider.getBlock(blockNumber);
    if (!check || check.hash!==block.hash) throw Error('Chain reorganized during verification.');
    // The block hash pins the result to a block which can later be checked for reorgs.
    const status=i.paid?'paid':i.cancelled?'cancelled':BigInt(block.timestamp)>i.expiry?'expired':'unpaid';
    return {chainId:400,contract:trustedContract,id:id.toLowerCase(),merchant:trustedMerchant,token:getAddress(i.token),amountBaseUnits:i.amount.toString(),expiry:Number(i.expiry),status,observedAt:{blockNumber,blockHash:block.hash,latestBlockNumber:latest,confirmations},warning:'Testnet only. Match invoice ID, merchant, token and exact base-unit amount against your own order. RPC and confirmation assumptions apply.'};
  };
}
