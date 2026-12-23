if (process.env.NODE_ENV !== 'production' && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
import { readFile } from 'node:fs/promises';
import { JsonRpcProvider, Wallet, ContractFactory } from 'ethers';

const readArtifact = async name => JSON.parse(await readFile(new URL(`../src/${name}-artifact.json`, import.meta.url), 'utf8'));
const settlementArtifact = await readArtifact('intent-settlement');
const resolverArtifact = await readArtifact('intent-resolver');
const networks = [
  { label: 'META_EARTH', chainId: 400n, rpc: process.env.ME_RPC_URL || 'http://118.175.0.249:8545', key: process.env.KARE_RELAYER_PRIVATE_KEY },
  { label: 'ARBITRUM_SEPOLIA', chainId: 421614n, rpc: process.env.ARBITRUM_SEPOLIA_RPC_URL || 'https://sepolia-rollup.arbitrum.io/rpc', key: process.env.KARE_RELAYER_ARBITRUM_SEPOLIA_PRIVATE_KEY }
];

let deployed = 0;
for (const network of networks) {
  if (!network.key) {
    console.log(`${network.label}: skipped (relayer private key not configured)`);
    continue;
  }
  const provider = new JsonRpcProvider(network.rpc);
  const actual = await provider.getNetwork();
  if (actual.chainId !== network.chainId) throw Error(`${network.label} RPC chain mismatch: expected ${network.chainId}, received ${actual.chainId}.`);
  const signer = new Wallet(network.key, provider);
  const settlement = await new ContractFactory(settlementArtifact.abi, settlementArtifact.bytecode, signer).deploy();
  await settlement.waitForDeployment();
  const resolver = await new ContractFactory(resolverArtifact.abi, resolverArtifact.bytecode, signer).deploy();
  await resolver.waitForDeployment();
  const suffix = network.label === 'META_EARTH' ? 'META_EARTH' : 'ARBITRUM_SEPOLIA';
  console.log(`KARE_INTENT_SETTLEMENT_${suffix}=${await settlement.getAddress()}`);
  console.log(`KARE_INTENT_RESOLVER_${suffix}=${await resolver.getAddress()}`);
  console.log(`${network.label} deployer/authorized filler: ${await signer.getAddress()}`);
  deployed++;
}
if (!deployed) throw Error('No destination relayer key is configured; nothing was deployed.');
