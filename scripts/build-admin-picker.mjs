import {build} from 'esbuild';
export async function buildAdminPicker(){
 await build({entryPoints:['components/admin-range.tsx'],bundle:true,format:'esm',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},outfile:'public/rooz-admin-picker.js'});
}
