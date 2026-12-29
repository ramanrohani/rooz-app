const version=new URL(self.location.href).searchParams.get('v');
const enabled=/^[a-f0-9]{40}$/.test(version);
const CACHE='rooz-static-v4-'+(enabled?version:'fallback');
const shell=['/offline-app.html','/offline-app.js','/offline-app.css','/rooz-pickers.css'];
// Optional public font. A missing font must not prevent the offline shell from installing.
const font='/fonts/vazirmatn-v33.003.woff2';
const assets=['/offline.html','/icons/icon-192.png','/icons/icon-512.png',...(enabled?shell:[])];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await Promise.all([cache.addAll(assets.map(url=>new Request(url,{cache:'reload',credentials:'omit'}))),
  enabled?cache.add(new Request(font,{cache:'reload',credentials:'omit'})).catch(()=>{}):Promise.resolve()]);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('rooz-static-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
// Cloudflare can canonicalize .html URLs. A navigation response cannot carry
// a redirect chain. Bind the cached public shell to the current navigation.
async function documentResponse(response){
 if(!response)return Response.error();
 return new Response(await response.blob(),{headers:{
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
  'Content-Security-Policy':"frame-ancestors 'none'",
  'Referrer-Policy':'no-referrer'
 }});
}
async function navigate(request){
 // Passing a RequestInit to fetch reconstructs a navigation as a same-origin
 // subrequest. Keep the browser's original navigation and its cookie context.
 // A slow response may finish later, but is neither cached nor replayed.
 let timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Navigation unavailable')),10000)});
  return await Promise.race([fetch(request),deadline]);
 }
 catch{
  const cache=await caches.open(CACHE);
  if(enabled&&new URL(request.url).pathname==='/'){
   const entries=await Promise.all(shell.map(path=>cache.match(path)));
   if(entries.every(Boolean))return documentResponse(entries[0]);
  }
  return documentResponse(await cache.match('/offline.html'));
 }finally{clearTimeout(timer)}
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin)return;
 if(request.mode==='navigate'){
  // Account transitions must be native navigations, never cached offline pages.
  if(/^\/(?:account|auth|login|register|onboarding)(?:\/|$)/.test(url.pathname))return;
  event.respondWith(navigate(request));
 }
 else if(enabled&&(shell.includes(url.pathname)||url.pathname===font)&&!url.search){
  event.respondWith(caches.open(CACHE).then(async cache=>await cache.match(request)||fetch(request)));
 }
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const client=clients.find(c=>new URL(c.url).origin===self.location.origin);
  if(event.notification.tag==='roozama-inbox'){
   if(client){await client.focus();client.postMessage({type:'open-notifications'});return}
   return self.clients.openWindow('/?notifications=1');
  }
  return client?client.focus():self.clients.openWindow('/');
 })());
});


// A wake-up contains no private payload. Require the current login and device
// to still be eligible before showing the generic lock-screen notification.
self.addEventListener('push',event=>event.waitUntil((async()=>{
 const sub=await self.registration.pushManager.getSubscription();
 if(!sub)return;
 const response=await fetch('/api/notifications/devices',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'wake',endpoint:sub.endpoint})});
 if(!response.ok||!(await response.json()).show)return;
 const en=self.navigator.language.startsWith('en');
 await self.registration.showNotification(en?'Roozama':'روزاما',{body:en?'Open your notification center.':'مرکز اعلان‌ها را باز کن.',icon:'/icons/icon-192.png',tag:'roozama-inbox'});
})().catch(()=>{})));
