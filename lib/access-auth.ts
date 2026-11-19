// Cloudflare Access JWT validation. Never trust an email header alone.
export type AccessConfig={AUTH_MODE?:string;ACCESS_TEAM_DOMAIN?:string;ACCESS_AUD?:string;OWNER_EMAIL?:string;PARTNER_EMAIL?:string};
let cached:{issuer:string;keys:(JsonWebKey&{kid?:string})[];until:number}|null=null;
function bytes(s:string){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
export async function verifyAccess(token:string,config:AccessConfig){
 try{
 const domain=config.ACCESS_TEAM_DOMAIN||'';if(!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain)||!config.ACCESS_AUD)return null;
 const issuer='https://'+domain;const segments=token.split('.');if(segments.length!==3)return null;
 const h=JSON.parse(new TextDecoder().decode(bytes(segments[0]))),p=JSON.parse(new TextDecoder().decode(bytes(segments[1])));
 const now=Date.now()/1000;
 if(h.alg!=='RS256'||!h.kid||p.iss!==issuer||!Array.isArray(p.aud)||!p.aud.includes(config.ACCESS_AUD)||typeof p.exp!=='number'||p.exp<=now||typeof p.sub!=='string'||typeof p.email!=='string'||(p.nbf&&p.nbf>now+30))return null;
 const allowed=[config.OWNER_EMAIL,config.PARTNER_EMAIL].filter(Boolean).map(e=>e!.trim().toLowerCase());if(!allowed.includes(p.email.toLowerCase()))return null;
 if(!cached||cached.issuer!==issuer||cached.until<Date.now()||!cached.keys.some(k=>k.kid===h.kid)){
 const response=await fetch(issuer+'/cdn-cgi/access/certs',{signal:AbortSignal.timeout(8000)});if(!response.ok)return null;const j:any=await response.json();if(!Array.isArray(j.keys))return null;cached={issuer,keys:j.keys,until:Date.now()+3600000};}
 const jwk=cached.keys.find(k=>k.kid===h.kid);if(!jwk)return null;
 const publicKey=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',publicKey,bytes(segments[2]),new TextEncoder().encode(segments[0]+'.'+segments[1])))return null;
 return {userId:'access:'+p.sub,email:p.email,displayName:p.email,fullName:null};
 }catch{return null}
}
