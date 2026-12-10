export const dynamic="force-static";
export function GET(){return new Response(`// Network only: never cache management pages, customer information or credentials.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>event.respondWith(fetch(event.request)));
`,{headers:{"Content-Type":"application/javascript","Cache-Control":"no-cache","Service-Worker-Allowed":"/admin","X-Robots-Tag":"noindex"}});}
