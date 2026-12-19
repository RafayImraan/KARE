// Wallet-derived state is advisory; the contract remains authoritative.
export function walletMessage({address,merchant,isToken,balance,amount}){
 if(!address)return {kind:'disconnected',text:'No wallet connected. Connect a wallet to pay.'};
 if(isToken&&merchant&&address.toLowerCase()===merchant.toLowerCase())return {kind:'same-wallet',text:'This is the merchant wallet. Select a different payer wallet for a kUSD payment.'};
 if(isToken&&balance!==null&&BigInt(balance)<BigInt(amount))return {kind:'insufficient',text:'This payer has insufficient test kUSD. Select the wallet with test kUSD or mint test tokens.'};
 return {kind:'ready',text:'Wallet ready. Check the payer and merchant before confirming.'};
}
export function sameAccount(a,b){return Boolean(a&&b&&a.toLowerCase()===b.toLowerCase())}
