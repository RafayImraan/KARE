import { defineConfig } from 'vite';
// Set VITE_BASE_PATH only if the site is served from a subpath.
export default defineConfig({base:process.env.VITE_BASE_PATH||'/',server:{host:'0.0.0.0',allowedHosts:true}});
