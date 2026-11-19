import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('./wrangler.staging.json',import.meta.url),'utf8'));
const failures=[];
if(config.name!=='rooz-staging')failures.push('Worker must be rooz-staging');
const routes=config.routes;
if(!Array.isArray(routes)||routes.length!==1||routes[0]?.pattern!=='therealraman.shop'||routes[0]?.custom_domain!==true||Object.keys(routes[0]).some(key=>!['pattern','custom_domain'].includes(key)))failures.push('Only the approved therealraman.shop Custom Domain is allowed');
if(config.route!==undefined||config.env!==undefined)failures.push('Route aliases and environment overrides are forbidden');
if(config.workers_dev!==true)failures.push('Keep the existing workers.dev staging endpoint');
if(config.vars?.APP_ORIGIN!=='https://therealraman.shop')failures.push('APP_ORIGIN must match the approved staging domain');
if(config.vars?.APP_ENV!=='staging')failures.push('APP_ENV must be staging');
if(config.vars?.AUTH_MODE!=='multiuser')failures.push('AUTH_MODE must be multiuser');
const bindings=config.d1_databases||[];
if(bindings.length!==1||bindings[0].binding!=='DB'||bindings[0].database_name!=='rooz-staging')failures.push('Only the staging DB binding is allowed');
if(bindings[0]?.database_id!=='025e94e3-8371-4dd3-8d61-b5f32070f355')failures.push('D1 must match the approved staging database ID');
if(bindings[0]?.migrations_dir!=='../staging-migrations')failures.push('Only staging migrations are allowed');
if(config.r2_buckets?.length)failures.push('R2 is not configured for this staging release');
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log('Staging Worker, approved domain, origin, pinned D1 ID and migration directory passed static checks.');
