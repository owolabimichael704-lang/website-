const response = (res, status, body) => {
	res.status(status)
		.setHeader("Content-Type", "application/json; charset=utf-8")
		.setHeader("Cache-Control", "no-store")
		.end(JSON.stringify(body));
};

function getConfig() {
	const baseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
	const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	const publicKey = process.env.VAPID_PUBLIC_KEY;
	const privateKey = process.env.VAPID_PRIVATE_KEY;
	const subject = process.env.VAPID_SUBJECT;
	if (!baseUrl || !serviceKey) throw new Error("Push service is not configured.");
	return { baseUrl, serviceKey, publicKey, privateKey, subject };
}

async function supabaseFetch(path, options = {}, accessToken = null) {
	const { baseUrl, serviceKey } = getConfig();
	const response = await fetch(`${baseUrl}${path}`, {
		...options,
		headers: {
			apikey: serviceKey,
			Authorization: `Bearer ${accessToken || serviceKey}`,
			...(options.body ? { "Content-Type": "application/json" } : {}),
			...options.headers
		}
	});
	const text = await response.text();
	let data;
	try { data = text ? JSON.parse(text) : null; } catch { data = null; }
	if (!response.ok) throw new Error(data?.message || data?.error || `Supabase request failed (${response.status}).`);
	return data;
}

function normalizeSubscription(value) {
	const endpoint = String(value?.endpoint || "");
	const p256dh = String(value?.keys?.p256dh || "");
	const auth = String(value?.keys?.auth || "");
	let parsedEndpoint;
	try { parsedEndpoint = new URL(endpoint); } catch { throw new Error("The browser returned an invalid push subscription."); }
	const allowedHost = parsedEndpoint.hostname === "fcm.googleapis.com"
		|| parsedEndpoint.hostname === "updates.push.services.mozilla.com"
		|| parsedEndpoint.hostname === "web.push.apple.com"
		|| parsedEndpoint.hostname.endsWith(".notify.windows.com");
	if (parsedEndpoint.protocol !== "https:" || !allowedHost || parsedEndpoint.username || parsedEndpoint.password || endpoint.length > 2048
		|| !/^[A-Za-z0-9_-]{20,200}$/.test(p256dh)
		|| !/^[A-Za-z0-9_-]{10,100}$/.test(auth)) {
		throw new Error("The browser returned an invalid push subscription.");
	}
	return { endpoint: parsedEndpoint.href, keys: { p256dh, auth } };
}

async function requireAdmin(req) {
	const authorization = req.headers.authorization || "";
	const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
	if (!token) {
		const error = new Error("Administrator sign-in is required to send notifications.");
		error.statusCode = 401;
		throw error;
	}
	const userResponse = await fetch(`${getConfig().baseUrl}/auth/v1/user`, {
		headers: { apikey: getConfig().serviceKey, Authorization: `Bearer ${token}` }
	});
	if (!userResponse.ok) {
		const error = new Error("Your admin session is invalid or expired.");
		error.statusCode = 401;
		throw error;
	}
	const allowed = await supabaseFetch("/rest/v1/rpc/is_touchline_admin", { method: "POST", body: "{}" }, token);
	if (allowed !== true) {
		const error = new Error("Administrator access is required.");
		error.statusCode = 403;
		throw error;
	}
}

async function notifyNewListing(listingId) {
	const { publicKey, privateKey, subject } = getConfig();
	if (!publicKey || !privateKey || !subject) throw new Error("Push delivery is not configured. Set the VAPID environment variables.");
	const rows = await supabaseFetch(`/rest/v1/listings?id=eq.${encodeURIComponent(listingId)}&status=eq.active&select=id,name,platform,rating,price,currency,images`);
	const listing = rows?.[0];
	if (!listing) {
		const error = new Error("Only an active listing can trigger a notification.");
		error.statusCode = 404;
		throw error;
	}
	const subscriptions = await supabaseFetch("/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth");
	const webpushModule = await import("web-push");
	const webpush = webpushModule.default || webpushModule;
	webpush.setVapidDetails(subject, publicKey, privateKey);
	const payload = JSON.stringify({
		title: "A new squad is on the market",
		body: `${listing.name} · ${listing.platform} · ${new Intl.NumberFormat("en-NG", { style: "currency", currency: listing.currency || "NGN", maximumFractionDigits: 0 }).format(Number(listing.price))}`,
		listingId: listing.id,
		image: (listing.images || []).find((image) => !/\.(mp4|webm|mov)(?:[?#]|$)/i.test(image)) || ""
	});
	const outcomes = await Promise.allSettled((subscriptions || []).map(async (subscription) => {
		try {
			await webpush.sendNotification({
				endpoint: subscription.endpoint,
				keys: { p256dh: subscription.p256dh, auth: subscription.auth }
			}, payload);
			return true;
		} catch (error) {
			if (error.statusCode === 404 || error.statusCode === 410) {
				await supabaseFetch(`/rest/v1/push_subscriptions?id=eq.${encodeURIComponent(subscription.id)}`, { method: "DELETE" });
				return false;
			}
			throw error;
		}
	}));
	const sent = outcomes.filter((result) => result.status === "fulfilled" && result.value).length;
	const failed = outcomes.filter((result) => result.status === "rejected");
	return { sent, failed: failed.length };
}

module.exports = async function handler(req, res) {
	try {
		const config = getConfig();
		if (req.method === "GET") {
			if (!config.publicKey) return response(res, 503, { error: "Push notifications are not configured yet." });
			return response(res, 200, { publicKey: config.publicKey });
		}
		if (req.method !== "POST") return response(res, 405, { error: "Method not allowed." });
		const body = req.body && typeof req.body === "object" ? req.body : {};

		if (body.action === "subscribe") {
			const subscription = normalizeSubscription(body.subscription);
			await supabaseFetch("/rest/v1/push_subscriptions?on_conflict=endpoint", {
				method: "POST",
				headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
				body: JSON.stringify({
					endpoint: subscription.endpoint,
					p256dh: subscription.keys.p256dh,
					auth: subscription.keys.auth,
					user_agent: String(req.headers["user-agent"] || "").slice(0, 500),
					updated_at: new Date().toISOString()
				})
			});
			return response(res, 200, { ok: true });
		}
		if (body.action === "unsubscribe") {
			const subscription = normalizeSubscription(body.subscription);
			await supabaseFetch(`/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(subscription.endpoint)}`, { method: "DELETE" });
			return response(res, 200, { ok: true });
		}
		if (body.action === "notify-listing") {
			await requireAdmin(req);
			const result = await notifyNewListing(String(body.listingId || ""));
			return response(res, 200, { ok: true, ...result });
		}
		return response(res, 400, { error: "Choose a valid push action." });
	} catch (error) {
		const status = Number(error.statusCode) || (/not configured/i.test(error.message) ? 503 : 400);
		if (status >= 500) console.error("Push API failure:", error.message);
		return response(res, status, { error: error.message || "Could not process push request." });
	}
};
