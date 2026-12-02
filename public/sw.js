const CACHE_NAME = "tubwiggles-static-v1";
const PRECACHE_URLS = ["/offline.html", "/icons/icon-192.png"];
const MAX_STATIC_ENTRIES = 100;
const NAV_TIMEOUT_MS = 5000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function putWithFifoBound(cache, request, response) {
  const keys = await cache.keys();
  const staticKeys = keys.filter((k) => new URL(k.url).pathname.startsWith("/_next/static/"));
  if (staticKeys.length >= MAX_STATIC_ENTRIES) {
    const excess = staticKeys.length - MAX_STATIC_ENTRIES + 1;
    for (let i = 0; i < excess; i++) {
      await cache.delete(staticKeys[i]);
    }
  }
  await cache.put(request, response);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Network-only for cross-origin (Supabase, CARTO tiles), APIs, and auth endpoints
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/auth" ||
    url.pathname.startsWith("/auth/")
  ) {
    return;
  }

  // Content-hashed Next.js static chunks: cache-first with 100-entry FIFO bound
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          await putWithFifoBound(cache, request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Unhashed PWA icons: stale-while-revalidate
  if (url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Same-origin HTML navigations: network-first with 5-second timeout falling back to /offline.html
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
        try {
          const response = await fetch(request, { signal: controller.signal });
          clearTimeout(timer);
          return response;
        } catch {
          clearTimeout(timer);
          const cache = await caches.open(CACHE_NAME);
          const offline = await cache.match("/offline.html");
          return (
            offline ||
            new Response("Offline — please check your connection.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }
      })()
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Tubwiggles",
    body: "You have a new running update.",
    url: "/",
    tag: "tubwiggles-update",
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: typeof parsed.title === "string" ? parsed.title : payload.title,
        body: typeof parsed.body === "string" ? parsed.body : payload.body,
        url: typeof parsed.url === "string" ? parsed.url : "/",
        tag: typeof parsed.tag === "string" ? parsed.tag : payload.tag,
      };
    }
  } catch {
    // Keep default payload on malformed push JSON
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.tag,
      data: { url: payload.url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url;
  const targetUrl =
    typeof rawUrl === "string" &&
    rawUrl.startsWith("/") &&
    !rawUrl.startsWith("//") &&
    !rawUrl.startsWith("/\\")
      ? rawUrl
      : "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ("focus" in client) {
          client.navigate(targetUrl).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
