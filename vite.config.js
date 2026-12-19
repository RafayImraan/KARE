import { defineConfig } from 'vite';
// Set VITE_BASE_PATH for project subpaths such as GitHub Pages /KARE/.
export default defineConfig({base:process.env.VITE_BASE_PATH||'/',server:{host:'0.0.0.0',allowedHosts:true}});
