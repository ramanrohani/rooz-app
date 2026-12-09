const CACHE='rooz-static-v3';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/offline.html','/icons/icon-192.png','/icons/icon-512.png'])).then(()=>self.skipWaiting()))});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('rooz-static-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
// Private HTML and API data are never cached. The offline page holds no account data.
self.addEventListener('fetch',event=>{if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')))}});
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
