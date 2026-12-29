import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
// Exercise the real public templates while supporting the same extensionless
// TypeScript imports used by the worker. No temporary source writes or network.
const {outputFiles}=await build({
 entryPoints:[fileURLToPath(new URL('../../lib/public-pages.ts',import.meta.url))],
 bundle:true,platform:'node',format:'esm',write:false,
});
const mod=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
export const {publicPage}=mod;
