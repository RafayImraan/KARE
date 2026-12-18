// This index is convenience data on this browser only. The blockchain is the source of truth.
const KEY='kare.testnet.invoices.v1';
const hex32=/^0x[0-9a-fA-F]{64}$/;
const address=/^0x[0-9a-fA-F]{40}$/;
export function readHistory(storage){try{const value=JSON.parse(storage.getItem(KEY)||'[]');if(!Array.isArray(value))return [];return value.filter(x=>x&&hex32.test(x.id)&&hex32.test(x.transactionHash)&&address.test(x.contract)&&address.test(x.merchant)).slice(0,50)}catch{return []}}
export function addHistory(storage,item){if(!hex32.test(item.id)||!hex32.test(item.transactionHash)||!address.test(item.contract)||!address.test(item.merchant))throw Error('Invalid invoice record');const existing=readHistory(storage).filter(x=>!(x.id.toLowerCase()===item.id.toLowerCase()&&x.contract.toLowerCase()===item.contract.toLowerCase()));storage.setItem(KEY,JSON.stringify([item,...existing].slice(0,50)))}
export function deriveStatus(invoice,receipt,now){if(!receipt)return 'Transaction pending';if(Number(receipt.status)!==1)return 'Creation failed';if(!invoice||/^0x0{40}$/i.test(invoice.merchant))return 'Not found on chain';if(invoice.paid)return 'Paid';if(invoice.cancelled)return 'Cancelled';if(BigInt(now)>BigInt(invoice.expiry))return 'Expired';return 'Awaiting payment'}
export function receiptInvoiceId(receipt,contractAddress,iface){
 if(!receipt||Number(receipt.status)!==1)throw Error('Transaction is not confirmed successfully.');
 const matches=[];
 for(const log of receipt.logs||[]){
  if((log.address||'').toLowerCase()!==contractAddress.toLowerCase())continue;
  try{const parsed=iface.parseLog(log);if(parsed?.name==='InvoiceCreated')matches.push({id:parsed.args.id,merchant:parsed.args.merchant})}catch{}
 }
 if(matches.length!==1)throw Error('No unique invoice creation event found for this contract.');
 return matches[0];
}
