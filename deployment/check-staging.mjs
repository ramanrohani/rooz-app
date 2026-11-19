import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.staging.json',import.meta.url),'utf8'));
const failures=[];
if(config.name!=='rooz-staging')failures.push('Worker must be rooz-staging');
if(config.routes?.length)failures.push('Custom routes are forbidden');
if(config.vars?.APP_ENV!=='staging')failures.push('APP_ENV must be staging');
if(config.vars?.AUTH_MODE!=='multiuser')failures.push('AUTH_MODE must be multiuser');
const bindings=config.d1_databases||[];
if(bindings.length!==1||bindings[0].database_name!=='rooz-staging')failures.push('Independent staging D1 is required');
if(!/^[a-f0-9-]{36}$/i.test(bindings[0]?.database_id||''))failures.push('A real independent staging database ID is required');
if(config.r2_buckets?.some(bucket=>!bucket.bucket_name.startsWith('rooz-staging')))failures.push('Non-staging R2 binding forbidden');
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Static configuration checks passed. Independently verify resource ownership before remote operations.');
