import {validateAndStripImage} from './feedback-validation';

export async function decodeCampaignImage(value:unknown){
 if(typeof value!=='string'||value.length>175000||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 try{
  const attachment=await validateAndStripImage(Uint8Array.from(atob(value),c=>c.charCodeAt(0)));
  return attachment.cleanBytes.byteLength<=131072?attachment:null;
 }catch{return null}
}
export function imageResponse(row:{mime:string;data:ArrayBuffer|number[]}|null){
 if(!row)return new Response(null,{status:404});
 const bytes=row.data instanceof ArrayBuffer?new Uint8Array(row.data):Uint8Array.from(row.data);
 return new Response(bytes,{headers:{
  'Content-Type':row.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'",'Cross-Origin-Resource-Policy':'same-origin'
 }});
}
