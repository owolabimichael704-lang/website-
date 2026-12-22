function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, (character) => ({
		"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
	})[character]);
}

function formatPrice(listing) {
	try {
		return new Intl.NumberFormat("en-NG", {
			style: "currency",
			currency: listing.currency || "NGN",
			maximumFractionDigits: 0
		}).format(Number(listing.price));
	} catch {
		return `${listing.currency || "NGN"} ${Number(listing.price).toLocaleString("en-NG")}`;
	}
}

module.exports = async function handler(req, res) {
	if (req.method !== "GET") {
		return res.status(405).setHeader("Allow", "GET").end("Method not allowed.");
	}
	const id = String(req.query?.id || "");
	if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).end("Invalid listing.");

	const baseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
	const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!baseUrl || !serviceKey) return res.status(503).end("Share previews are not configured.");

	try {
		const result = await fetch(`${baseUrl}/rest/v1/listings?id=eq.${encodeURIComponent(id)}&status=in.(active,reserved,sold)&select=id,name,platform,rating,price,currency,description,images`, {
			headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
		});
		if (!result.ok) throw new Error(`Listing lookup failed (${result.status}).`);
		const listing = (await result.json())?.[0];
		if (!listing) return res.status(404).end("Listing not found.");

		const productionHost = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || "touchline-market.vercel.app").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
		const origin = `https://${productionHost}`;
		const marketUrl = `${origin}/market.html?listing=${encodeURIComponent(listing.id)}`;
		const image = (listing.images || []).find((url) => /^https:\/\//i.test(url) && !/\.(mp4|webm|mov)(?:[?#]|$)/i.test(url))
			|| `${origin}/touchline-icon.svg`;
		const title = `${listing.name} · ${listing.platform} eFootball account`;
		const description = `${listing.rating ? `Squad rating ${Number(listing.rating).toLocaleString("en-NG")} · ` : ""}${formatPrice(listing)}. ${String(listing.description || "View this account on Touchline Market.").slice(0, 180)}`;
		const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | Touchline Market</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(marketUrl)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="Touchline Market">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(marketUrl)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:image:alt" content="Seller-provided eFootball account image for ${escapeHtml(listing.name)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
<meta http-equiv="refresh" content="0;url=${escapeHtml(marketUrl)}">
</head>
<body><p>Opening <a href="${escapeHtml(marketUrl)}">${escapeHtml(title)}</a> on Touchline Market…</p>
<script>location.replace(${JSON.stringify(marketUrl)});</script>
</body>
</html>`;
		return res.status(200)
			.setHeader("Content-Type", "text/html; charset=utf-8")
			.setHeader("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=300")
			.end(html);
	} catch (error) {
		console.error("Share preview failed:", error.message);
		return res.status(502).setHeader("Content-Type", "text/plain; charset=utf-8").end("Share preview is temporarily unavailable.");
	}
};
