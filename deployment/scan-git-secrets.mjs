import {execFileSync} from 'node:child_process';
const git=(...args)=>execFileSync('git',args,{maxBuffer:20*1024*1024});
const entries=git('rev-list','--objects','--all').toString().trim().split('\n');
for(const entry of git('ls-files','--stage','-z').toString().split('\0')){
 const match=entry.match(/^\d+ ([a-f\d]+) 0\t([\s\S]+)$/);
 if(match)entries.push(`${match[1]} ${match[2]}`);
}
const findings=[];
const patterns=[
 ['Cloudflare token',/cfut_[A-Za-z0-9_-]{20,}/g],
 ['GitHub token',/(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})/g],
 ['Private key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
 ['Telegram bot token',/\b[0-9]{8,12}:[A-Za-z0-9_-]{30,}\b/g],
 ['Provider key',/\b(?:sk_live_|re_|GOCSPX-)[A-Za-z0-9_-]{20,}\b/g],
 ['Literal secret assignment',/\b(?:CLOUDFLARE_API_TOKEN|MAIL_API_KEY|TELEGRAM_BOT_TOKEN|TELEGRAM_WEBHOOK_SECRET|SESSION_SECRET|GOOGLE_CLIENT_SECRET|GOOGLE_TOKEN_ENCRYPTION_KEY|DELETION_LEDGER_ENCRYPTION_KEY|DELETION_LEDGER_DATA_KEYS)\s*[:=]\s*["'][A-Za-z0-9_+,\/-]{24,}["']/g]
];
const checked=new Set();
for(const entry of entries){
 const [sha,...parts]=entry.split(' '),path=parts.join(' ');
 if(!path||checked.has(sha))continue;
 checked.add(sha);
 if(/(?:^|\/)\.env(?:\.|$)|(?:^|\/)\.dev\.vars$|\.(?:sqlite|sqlite3|db|pem|p12|pfx)$/.test(path))findings.push({path,type:'Sensitive file path'});
 if(git('cat-file','-t',sha).toString().trim()!=='blob')continue;
 const bytes=git('cat-file','blob',sha);
 if(bytes.includes(0))continue;
 let source=bytes.toString();
 // Explicit synthetic legacy test fixture, never used by deployment.
 if(path==='tests/internal-auth.test.mjs')source=source.replace(/SESSION_SECRET:\s*'(?:test-only-secret|changed-secret)-abcdefghijklmnopqrstuvwxyz'/g,'SESSION_SECRET: testFixture');
 for(const [type,pattern] of patterns){pattern.lastIndex=0;if(pattern.test(source))findings.push({path,type})}
}
console.log(JSON.stringify({objectsChecked:checked.size,findings},null,2));
if(findings.length)process.exit(1);
