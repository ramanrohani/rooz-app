import {getChatGPTUser} from '../../../chatgpt-auth';
import {env} from 'cloudflare:workers';
import {COOKIE} from '../../../../lib/internal-auth';
export const dynamic='force-dynamic';
export async function GET(req:Request){const user=await getChatGPTUser();return Response.json({authenticated:!!user,account:user?.userId.startsWith('internal:')?user.userId.slice(9):null,code:user?'SESSION_OK':(req.headers.get('cookie')||'').split(';').some(c=>c.trim().startsWith(COOKIE+'='))?'SESSION_REJECTED':'SESSION_COOKIE_MISSING'},{headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie'}})}
