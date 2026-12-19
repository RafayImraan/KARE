// Chain ID 400 is shared by other networks; verify the network genesis as well.
export const ME_TESTNET_GENESIS='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';
export async function requireMeTestnet(provider){
 if((await provider.getNetwork()).chainId!==400n)throw Error('Switch to ME Testnet.');
 const genesis=await provider.getBlock(0);
 if(!genesis?.hash||genesis.hash.toLowerCase()!==ME_TESTNET_GENESIS)throw Error('Network does not match ME Testnet. Check your wallet RPC before continuing.');
}
