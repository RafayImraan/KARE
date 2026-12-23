// Load the local testnet settings when running the demo outside Vercel.
// Vercel supplies its environment variables directly; never override those.
if (process.env.NODE_ENV !== 'production' && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile('.env'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

import {createDemoServer} from '../server/demo-server.js';
const demo=await createDemoServer();
const port=Number(process.env.PORT||8788);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
await demo.listen(port,'0.0.0.0');
console.log(`Kare testnet demo running on port ${port}. No real funds should be used.`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{await demo.close();process.exit(0)});
