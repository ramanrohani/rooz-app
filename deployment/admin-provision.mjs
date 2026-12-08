import { createInterface } from 'node:readline/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const [handle, role, output] = process.argv.slice(2);
const key = process.env.ADMIN_TOTP_KEY;
if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(handle ?? '') ||
 !['super','support','read'].includes(role) || !output || !/^[a-f0-9]{64}$/.test(key ?? '')) {
 throw Error('Usage: node deployment/admin-provision.mjs HANDLE super|support|read OUTPUT.sql (set ADMIN_TOTP_KEY securely first)');
}
const bundled = await build({
 stdin:{contents:`export {passwordHash} from './lib/multiuser-auth.ts'; export {base32,sealTotp} from './lib/admin/totp.ts';`,resolveDir:process.cwd(),loader:'ts'},
 platform:'node',format:'esm',bundle:true,write:false,
});
const { passwordHash, base32, sealTotp } = await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const id = randomUUID();
const password = randomBytes(27).toString('base64url');
const seed = Uint8Array.from(randomBytes(20));
const envelope = await sealTotp(seed,key,id);
const hash = await passwordHash(password);
const now = Date.now();
const rl = createInterface({input:process.stdin,output:process.stdout});
if (!process.stdout.isTTY || !process.stdin.isTTY) {
 rl.close();
 throw Error('Run interactively in a private terminal.');
}
try {
 console.log('Admin ID: '+id+'\nPassword: '+password+'\nAuthenticator setup key: '+base32(seed));
 if (await rl.question('Save the password and enroll the key, then type READY to write the provisioning SQL: ') !== 'READY') process.exitCode=1;
 else await writeFile(output,
  `INSERT INTO ops_admins(id,handle,role,password_hash,totp_envelope,created_at) VALUES('${id}','${handle}','${role}','${hash}','${envelope}',${now});\n` +
  `INSERT INTO ops_audit(actor_id,action,target_id,happened_at,outcome) VALUES(NULL,'operator_provision','${id}',${now},'ok');\n`,
  {flag:'wx',mode:0o600});
} finally { rl.close(); }
