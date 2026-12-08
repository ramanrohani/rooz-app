import { createInterface } from 'node:readline/promises';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { build } from 'esbuild';

const [handle, role, output] = process.argv.slice(2);
const key = process.env.ADMIN_TOTP_KEY;
if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(handle ?? '') ||
 !['super','support','read'].includes(role) || !output || !/^[a-f0-9]{64}$/.test(key ?? '')) {
 throw Error('Usage: node deployment/admin-provision.mjs HANDLE super|support|read OUTPUT.sql (set ADMIN_TOTP_KEY securely first)');
}
if (!process.stdout.isTTY || !process.stdin.isTTY) throw Error('Run interactively in a private terminal.');

const bundled = await build({
 stdin:{contents:`export {passwordHash} from './lib/multiuser-auth.ts'; export {decodeTotpSeed,sealTotp,totp} from './lib/admin/totp.ts';`,resolveDir:process.cwd(),loader:'ts'},
 platform:'node',format:'esm',bundle:true,write:false,
});
const { passwordHash, decodeTotpSeed, sealTotp, totp } = await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const sink = new Writable({write(_chunk,_encoding,done){done();}});
const rl = createInterface({input:process.stdin,output:sink,terminal:true});

async function readPrivate(prompt) {
 process.stdout.write(prompt);
 try { return await rl.question(''); }
 finally { process.stdout.write('\n'); }
}

try {
 const password = await readPrivate('Password from your password manager (24–128 characters): ');
 if (password.length < 24 || password.length > 128 || password !== await readPrivate('Confirm password: ')) {
  throw Error('Password requirements or confirmation failed.');
 }
 const seed = decodeTotpSeed((await readPrivate('Enrolled 32-character Base32 authenticator key: ')).trim().toUpperCase());
 const code = (await readPrivate('Current authenticator code: ')).trim();
 const step = Math.floor(Date.now()/30000);
 const codes = await Promise.all([step-1,step,step+1].map(counter=>totp(seed,counter)));
 if (!codes.includes(code)) throw Error('Authenticator verification failed.');

 const id = randomUUID();
 const now = Date.now();
 const [hash,envelope] = await Promise.all([passwordHash(password),sealTotp(seed,key,id)]);
 await writeFile(output,
  `INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES('${id}','${handle}','${role}','${hash}','${envelope}',${now});\n` +
  `INSERT INTO ops_audit(actor_id,action,target_id,happened_at,outcome) VALUES(NULL,'operator_provision','${id}',${now},'ok');\n`,
  {flag:'wx',mode:0o600});
 process.stdout.write('Provisioning SQL written. Apply it only to the approved Staging database.\n');
} finally { rl.close(); }
