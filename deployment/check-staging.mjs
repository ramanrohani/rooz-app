import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.staging.json',import.meta.url),'utf8'));
const failures=[];
if(config.name!=='rooz-staging')failures.push('Worker must be rooz-staging');
if(config.routes?.length)failures.push('Custom routes are forbidden');
if(config.workers_dev!==true)failures.push('Use workers.dev for staging');
if(config.vars?.APP_ENV!=='staging')failures.push('APP_ENV must be staging');
if(config.vars?.AUTH_MODE!=='multiuser')failures.push('AUTH_MODE must be multiuser');
const bindings=config.d1_databases||[];
if(bindings.length!==1||bindings[0].binding!=='DB'||bindings[0].database_name!=='rooz-staging')failures.push('Only the staging DB binding is allowed');
if(bindings[0]?.database_id!=='025e94e3-8371-4dd3-8d61-b5f32070f355')failures.push('D1 must match the approved staging database ID');
if(bindings[0]?.migrations_dir!=='../staging-migrations')failures.push('Only staging migrations are allowed');
if(config.r2_buckets?.length)failures.push('R2 is not configured for this staging release');
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Staging Worker, binding, pinned D1 ID and migration directory passed static checks.');
