/* Horse Ranch 3D — offline cache: the whole game is kept on the device after the first visit.
   Everything is served from the cache of this version, so a page never mixes files of two versions;
   a new version is fetched in the background and used from the next visit. */
const VERSION = 'hr3d-.';
const FILES = [
 "./",
 "LICENSES.txt",
 "css/style.css",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "index.html",
 "js/audio.js",
 "js/avatars.js",
 "js/compete.js",
 "js/data.js",
 "js/foals.js",
 "js/fx.js",
 "js/game.js",
 "js/gfx.js",
 "js/horse.js",
 "js/horseglb.js",
 "js/humans.js",
 "js/humans/LICENSE-Rocketbox.txt",
 "js/humans/anims.js",
 "js/humans/f01.js",
 "js/humans/f03.js",
 "js/humans/f08.js",
 "js/humans/fs2.js",
 "js/humans/m02.js",
 "js/humans/m05.js",
 "js/humans/m08.js",
 "js/humans/m12.js",
 "js/input.js",
 "js/mqtt.js",
 "js/net.js",
 "js/netmode.js",
 "js/obstacles.js",
 "js/particles.js",
 "js/people.js",
 "js/photo.js",
 "js/photoassets.js",
 "js/props.js",
 "js/riding.js",
 "js/showground.js",
 "js/showprops.js",
 "js/spotted.js",
 "js/statue.js",
 "js/textures.js",
 "js/trailmode.js",
 "js/trails.js",
 "js/trees.js",
 "js/util.js",
 "js/view.js",
 "js/world.js",
 "js/xr.js",
 "manifest.webmanifest",
 "vendor/THREE_LICENSE.txt",
 "vendor/three.js"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
