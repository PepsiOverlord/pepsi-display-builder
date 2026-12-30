// Release number must match the app-build meta tag. Keep this line machine-readable.
const BUILD = 59;
const root = self.registration.scope;
const scoped = path => new URL(path, root).href;
const prefix = 'display-builder:' + new URL(root).pathname + ':';
const shell = prefix + 'v' + BUILD;
const images = prefix + 'artwork';
const index = scoped('index.html');
const manifest = scoped('manifest.webmanifest');
const library = scoped('display-library.json');
const release = url => url + '?v=' + BUILD;
const uncached = url => fetch(url, {cache:'no-store'});

async function documentVersion(response) {
  if (!response.ok || response.redirected) return 0;
  const text = await response.clone().text();
  const tag = text.slice(0,2048).match(/<meta name="app-build" content="(\d+)">/);
  return tag && text.trimEnd().endsWith('</html>') ? Number(tag[1]) : 0;
}

self.addEventListener('install', event => {
  // Do not displace a working offline copy during a partial Pages deployment.
  // A replacement waits for explicit acceptance or for all old clients to close.
  event.waitUntil((async()=>{
    const paths = [index,manifest,library];
    const responses = await Promise.all(paths.map(path=>uncached(release(path))));
    if (responses.some(r=>!r.ok) || await documentVersion(responses[0]) !== BUILD)
      throw Error('Display Builder release is not ready');
    await Promise.all(responses.slice(1).map(r=>r.clone().json()));
    const cache = await caches.open(shell);
    await Promise.all(paths.map((path,i)=>cache.put(path,responses[i])));
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'DB_BUILD') event.ports[0]?.postMessage(BUILD);
  if (event.data?.type === 'DB_RELOAD' && event.data.build === BUILD)
    event.waitUntil(self.skipWaiting());
});

async function cleanUp() {
  const names = await caches.keys();
  const art = await caches.open(images);
  for (const name of names) {
    if (name.startsWith(prefix) && /^v\d+$/.test(name.slice(prefix.length))) {
      if (Number(name.slice(prefix.length+1)) < BUILD) await caches.delete(name);
      continue;
    }
    // v55 and earlier mixed artwork with the shell. Carry just this
    // project's images forward, never another Pages project's entries.
    if (!/^display-builder-v\d+$/.test(name)) continue;
    const old = await caches.open(name);
    const keys = await old.keys();
    for (const key of keys) {
      if (!key.url.startsWith(scoped('assets/'))) continue;
      const url = key.url.split('?')[0];
      if (!await art.match(url)) {
        const image = await old.match(key);
        if (image) await art.put(url,image);
      }
    }
    if (keys.every(k=>k.url.startsWith(root))) await caches.delete(name);
    else for (const key of keys) if (key.url.startsWith(root)) await old.delete(key);
  }
}
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    await self.clients.claim();
    await cleanUp().catch(e=>console.warn('Retaining offline copies',e));
  })());
});

// Cache writes are best effort. A full disk must not break a successful fetch.
async function navigation() {
  const cache = await caches.open(shell);
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),8000);
  try {
    const response = await fetch(release(index), {cache:'no-store',signal:abort.signal});
    // Keep HTML and the controlling worker paired. If an edge serves an
    // older or newer deployment, boot the verified shell and check for updates.
    if (await documentVersion(response) === BUILD) {
      await cache.put(index,response.clone()).catch(()=>{});
      return response;
    }
  } catch {} finally {clearTimeout(timer)}
  return (await cache.match(index)) || Response.error();
}

async function resource(request,url,isArt) {
  const key = url.origin+url.pathname;
  const cache = await caches.open(isArt ? images : shell);
  let response;
  try {
    // Cache Storage provides an offline fallback only. Revalidate assets by
    // release, including requests from older tabs with legacy query strings.
    response = await fetch(release(key), {cache:isArt?'default':'no-store'});
    if (response.ok && response.status===200 && !response.redirected &&
        !response.headers.get('Content-Type')?.includes('text/html')) {
      await cache.put(key,response.clone()).catch(()=>{});
      return response;
    }
  } catch {}
  return (await cache.match(key)) || response || Response.error();
}

self.addEventListener('fetch',event=>{
  const request = event.request;
  if (request.method!=='GET' || !request.url.startsWith(root)) return;
  const url = new URL(request.url);
  const key = url.origin+url.pathname;
  if (key===index || key===root) event.respondWith(navigation());
  else if (key.startsWith(scoped('assets/'))) event.respondWith(resource(request,url,true));
  else if (key===manifest || key===library || /\.(css|m?js)$/.test(key) && key!==scoped('sw.js'))
    event.respondWith(resource(request,url,false));
});
