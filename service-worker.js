const CACHE_NAME = "touchline-market-shell-v3";
const APP_SHELL = [
	"./",
	"./index.html",
	"./market.html",
	"./sell.html",
	"./reviews.html",
	"./offline.html",
	"./style.css",
	"./script.js",
	"./sell.js",
	"./reviews.js",
	"./pwa.js",
	"./theme.js",
	"./supabase-config.js",
	"./manifest.webmanifest",
	"./touchline-icon.svg",
	"./touchline-icon-192.svg",
	"./images efootball ccover.jpg"
];
const SHELL_PATHS = new Set([
	"/",
	"/index.html",
	"/market.html",
	"/sell.html",
	"/reviews.html",
	"/offline.html"
]);
const ASSET_PATHS = new Set([
	"/style.css",
	"/script.js",
	"/sell.js",
	"/reviews.js",
	"/pwa.js",
	"/theme.js",
	"/supabase-config.js",
	"/manifest.webmanifest",
	"/touchline-icon.svg",
	"/touchline-icon-192.svg",
	"/images%20efootball%20ccover.jpg"
]);

self.addEventListener("install", (event) => {
	event.waitUntil(caches.open(CACHE_NAME)
		.then((cache) => cache.addAll(APP_SHELL))
		.then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(caches.keys()
		.then((keys) => Promise.all(keys.filter((key) => key.startsWith("touchline-market-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
		.then(() => self.clients.claim()));
});

async function networkFirstNavigation(request, url) {
	try {
		const response = await fetch(request);
		if (response.ok && SHELL_PATHS.has(url.pathname) && !url.search) {
			const cache = await caches.open(CACHE_NAME);
			await cache.put(request, response.clone());
		}
		return response;
	} catch (error) {
		if (SHELL_PATHS.has(url.pathname)) {
			const cached = await caches.match(request, { ignoreSearch: true });
			if (cached) return cached;
			if (url.pathname === "/" || url.pathname === "/index.html") {
				const home = await caches.match(new URL("./index.html", self.registration.scope).href);
				if (home) return home;
			}
		}
		const offline = await caches.match(new URL("./offline.html", self.registration.scope).href);
		if (offline) return offline;
		console.error("Offline fallback is unavailable:", error);
		return Response.error();
	}
}

async function cacheFirstAsset(request) {
	const cached = await caches.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok) {
		const cache = await caches.open(CACHE_NAME);
		await cache.put(request, response.clone());
	}
	return response;
}

async function cacheableFont(request) {
	const cached = await caches.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok || response.type === "opaque") {
		const cache = await caches.open(CACHE_NAME);
		await cache.put(request, response.clone());
	}
	return response;
}

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET") return;
	const url = new URL(request.url);

	if (url.origin === self.location.origin) {
		if (url.pathname.startsWith("/api/")) return;
		if (request.mode === "navigate") {
			event.respondWith(networkFirstNavigation(request, url));
			return;
		}
		if (!url.search && ASSET_PATHS.has(url.pathname)) {
			event.respondWith(cacheFirstAsset(request));
		}
		return;
	}

	if (request.destination === "style" && url.hostname === "fonts.googleapis.com") {
		event.respondWith(cacheableFont(request));
	} else if (request.destination === "font" && url.hostname === "fonts.gstatic.com") {
		event.respondWith(cacheableFont(request));
	}
});

self.addEventListener("push", (event) => {
	let payload = {};
	try {
		payload = event.data ? event.data.json() : {};
	} catch (error) {
		console.error("Push notification payload could not be read:", error);
	}
	const listingId = String(payload.listingId || "");
	const options = {
		body: String(payload.body || "A new account is available on Touchline Market."),
		icon: "./touchline-icon-192.svg",
		badge: "./touchline-icon-192.svg",
		data: { listingId },
		...(payload.image ? { image: payload.image } : {})
	};
	event.waitUntil(self.registration.showNotification(String(payload.title || "New Touchline listing"), options));
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const listingId = String(event.notification.data?.listingId || "");
	const target = new URL("./market.html", self.registration.scope);
	if (listingId) target.searchParams.set("listing", listingId);
	event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
		const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
		if (existing) return existing.navigate(target.href).then(() => existing.focus());
		return self.clients.openWindow(target.href);
	}));
});
