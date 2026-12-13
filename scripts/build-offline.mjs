import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';

// Generate a self-contained public entry. Never precache an authenticated navigation.
export async function buildOffline(){
 await build({
  stdin:{contents:"import {createRoot} from 'react-dom/client';import CalendarApp from './app/calendar-app';if(window.top===window)createRoot(document.getElementById('root')).render(<CalendarApp/>);",resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,jsx:'automatic',minify:true,target:'safari16',outfile:'public/offline-app.js',
  define:{'process.env.NODE_ENV':'"production"'}
 });
 const styles=await readFile('app/globals.css','utf8');
 await writeFile('public/offline-app.css',styles.replace(/^@import[^\n]*\n/,''));
}
