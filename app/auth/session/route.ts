import {getChatGPTUser} from '../../chatgpt-auth';
export async function GET(request:Request){const user=await getChatGPTUser();return user?Response.redirect(new URL('/',request.url),302):new Response('ورود تأیید نشد. تنظیمات Cloudflare Access و ایمیل‌های مجاز را بررسی کنید.',{status:401})}
