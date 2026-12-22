const accountImages = ["account1.jpg"];
const demoListings = [
	{ id: "northstar", name: "Northstar XI", platform: "PlayStation", rating: 3168, price: 145, tag: "Top rated", players: ["Messi", "Mbappé", "Bellingham"], description: "A high-tempo attack with a balanced, possession-ready midfield.", images: accountImages, record: "League-ready", condition: "Well-built squad" },
	{ id: "blueprint", name: "The Blueprint", platform: "Mobile", rating: 3094, price: 89, tag: "Great value", players: ["Neymar Jr", "Kane", "Rodri"], description: "A versatile lineup with options to change shape and tempo.", images: accountImages, record: "Flexible setup", condition: "Balanced squad" },
	{ id: "lastdance", name: "Last Dance", platform: "Xbox", rating: 3201, price: 175, tag: "Featured", players: ["Ronaldo", "Vinícius Jr", "De Bruyne"], description: "A deep roster built around explosive wide play and sharp finishing.", images: accountImages, record: "Attacking setup", condition: "Premium squad" },
	{ id: "greenroom", name: "The Green Room", platform: "PC", rating: 3012, price: 72, tag: "Entry pick", players: ["Salah", "Son", "Valverde"], description: "A lively starting point with a creative front line and room to grow.", images: accountImages, record: "Room to grow", condition: "Starter squad" },
	{ id: "nightshift", name: "Night Shift", platform: "PlayStation", rating: 3127, price: 119, tag: "Fan favorite", players: ["Lewandowski", "Foden", "Kimmich"], description: "A composed, technical squad for patient build-up and smart pressing.", images: accountImages, record: "Possession play", condition: "Well-built squad" },
	{ id: "dayone", name: "Day One Club", platform: "Mobile", rating: 2978, price: 58, tag: "Under $60", players: ["Griezmann", "Rashford", "Pedri"], description: "A budget-friendly roster with a strong core and exciting upside.", images: accountImages, record: "Smart budget", condition: "Starter squad" }
].map((listing, index) => ({
	...listing,
	price: Number(listing.price) * 1000,
	currency: "NGN",
	status: "active",
	view_count: [131, 84, 206, 57, 118, 93][index],
	seller_name: "Touchline seller",
	seller_reply_time: "< 1h",
	includes: ["Account access details to be confirmed", "Current squad screenshots"],
	questions: ["Is it still available?", "Can you share current screenshots?"],
	is_new_today: index < 2,
	isDemo: true
}));
const config = window.TOUCHLINE_SUPABASE_CONFIG || {};
const supabaseClient = config.url && config.publishableKey && window.supabase?.createClient
	? window.supabase.createClient(config.url, config.publishableKey)
	: null;
let listings = supabaseClient ? [] : config.url ? [] : demoListings;

const listingGrid = document.querySelector("#listing-grid");
const searchInput = document.querySelector("#search-input");
const platformFilter = document.querySelector("#platform-filter");
const sortSelect = document.querySelector("#sort-select");
const emptyState = document.querySelector("#empty-state");
const modalBackdrop = document.querySelector("#modal-backdrop");
const dialog = document.querySelector("#dialog");
const dialogContent = document.querySelector("#dialog-content");
const shortlist = new Set();
const storedShortlist = (() => {
	try {
		const stored = JSON.parse(localStorage.getItem("touchline-shortlist") || "[]");
		return Array.isArray(stored) ? stored : [];
	} catch { return []; }
})();
storedShortlist.forEach((id) => shortlist.add(id));
let recentlyViewed = (() => {
	try {
		const stored = JSON.parse(localStorage.getItem("touchline-recently-viewed") || "[]");
		return Array.isArray(stored) ? stored : [];
	} catch { return []; }
})();
let activeBudget = "all";
const ownerWhatsAppNumber = "2348119825949";
let marketplaceSettings = { contact_target: "seller", owner_whatsapp_number: ownerWhatsAppNumber };
let lastFocusedElement = null;

function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function isVideoUrl(url) {
	try { return /\.(mp4|webm|mov)$/i.test(new URL(url, window.location.href).pathname); } catch { return false; }
}

function createWhatsAppUrl(chosen, isShortlist = false, customMessage = "") {
	const summary = chosen.map((listing) => `- ${listing.name} | ${listing.platform} | Squad rating ${listing.rating ? Number(listing.rating).toLocaleString() : "not provided"} | ${formatPrice(listing)}`).join("\n");
	const opening = isShortlist ? "Hello, I'm interested in these eFootball accounts:" : "Hello, I'm interested in this eFootball account:";
	const message = customMessage || `${opening}\n${summary}\n\nCould you please confirm availability and share more details?`;
	const recipients = [...new Set(chosen.map((listing) => normalizeWhatsAppNumber(listing.whatsapp_number || marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber)))];
	const phone = marketplaceSettings.contact_target === "owner"
		? normalizeWhatsAppNumber(marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber)
		: recipients.length === 1 ? recipients[0] : normalizeWhatsAppNumber(marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber);
	return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function normalizeWhatsAppNumber(value) {
	const digits = String(value).replace(/\D/g, "");
	if (digits.startsWith("00")) return digits.slice(2);
	if (digits.startsWith("0")) return `234${digits.slice(1)}`;
	return digits;
}

function formatPrice(listing) {
	const currency = listing.currency || "USD";
	const locale = currency === "NGN" ? "en-NG" : "en";
	return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(listing.price));
}

function formatViewCount(value) {
	const count = Number(value || 0);
	return `${count.toLocaleString()} ${count === 1 ? "view" : "views"}`;
}

function formatListingUpdate(listing) {
	if (listing.isDemo) return "Sample listing";
	if (!listing.updated_at) return "Update time unavailable";
	const date = new Date(listing.updated_at);
	return Number.isNaN(date.getTime()) ? "Update time unavailable" : `Updated ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date)}`;
}

function statusLabel(status) {
	return ({ active: "Available", reserved: "Reserved", sold: "Sold", draft: "Draft" })[status] || "Available";
}

function isNewToday(listing) {
	if (listing.isDemo && listing.is_new_today === true) return true;
	const stamp = listing.is_new_today ? listing.updated_at : listing.created_at;
	if (!stamp) return false;
	const created = new Date(stamp);
	return !Number.isNaN(created.getTime()) && created.toDateString() === new Date().toDateString();
}

function getValueScore(listing) {
	const price = Number(listing.price);
	if (!price || !Number(listing.rating) || (listing.currency || "NGN") !== "NGN") return null;
	return Number(listing.rating) / (price / 1000);
}

function getPriceAssessment(listing) {
	if (!listing.rating || (listing.currency || "NGN") !== "NGN") return null;
	const comparablePrices = listings
		.filter((candidate) => candidate.id !== listing.id
			&& candidate.status === "active"
			&& candidate.platform === listing.platform
			&& (candidate.currency || "NGN") === "NGN"
			&& Number(candidate.rating) > 0
			&& Math.abs(Number(candidate.rating) - Number(listing.rating)) / Number(listing.rating) <= 0.05)
		.map((candidate) => Number(candidate.price))
		.filter((price) => Number.isFinite(price) && price > 0)
		.sort((left, right) => left - right);
	if (comparablePrices.length < 3) return null;
	const middle = Math.floor(comparablePrices.length / 2);
	const median = comparablePrices.length % 2
		? comparablePrices[middle]
		: (comparablePrices[middle - 1] + comparablePrices[middle]) / 2;
	const ratio = Number(listing.price) / median;
	const label = ratio <= 0.85 ? "Low" : ratio <= 1.15 ? "Fair" : "High";
	return { median, ratio, label, position: Math.max(0, Math.min(100, ratio * 50)) };
}

function renderValueMeter(listing) {
	const assessment = getPriceAssessment(listing);
	if (!assessment) return `<p class="value-meter-unavailable">Price comparison needs at least 3 similar active NGN accounts.</p>`;
	return `<div class="value-meter" role="img" aria-label="${assessment.label} price compared with similar ${escapeHtml(listing.platform)} squads">
		<div class="value-meter-heading"><span>Account value meter</span><strong class="value-${assessment.label.toLowerCase()}">${assessment.label} price</strong></div>
		<div class="value-meter-track"><span style="width:${assessment.position}%"></span></div>
		<p>Compared with a ${formatPrice({ price: assessment.median, currency: "NGN" })} median for similar squads</p>
	</div>`;
}

function renderSquadOfWeek() {
	const section = document.querySelector("#squad-of-week");
	if (!section) return;
	const featured = listings.filter((listing) => listing.status === "active" && Number(listing.rating) > 0)
		.sort((left, right) => Number(right.rating) - Number(left.rating))[0];
	if (!featured) {
		section.hidden = true;
		return;
	}
	section.hidden = false;
	document.querySelector("#squad-week-name").textContent = featured.name;
	document.querySelector("#squad-week-meta").textContent = `${featured.platform} · ${Number(featured.rating).toLocaleString()} squad rating · ${formatPrice(featured)}`;
	document.querySelector("#squad-week-view").dataset.id = featured.id;
}

function getListingWhatsAppNumber(listing) {
	return normalizeWhatsAppNumber(marketplaceSettings.contact_target === "owner"
		? marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber
		: listing.whatsapp_number || marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber);
}

function recordWhatsAppTap(listingId) {
	if (!supabaseClient || !listingId) return;
	void supabaseClient.rpc("increment_listing_whatsapp_tap", { p_listing_id: listingId }).then(({ error }) => {
		if (error) console.error("Could not record listing WhatsApp interest:", error.message);
	});
}

function renderRecentlyViewed() {
	const section = document.querySelector("#recently-viewed-section");
	const container = document.querySelector("#recently-viewed");
	if (!section || !container) return;
	const recent = recentlyViewed.map((id) => listings.find((listing) => listing.id === id)).filter(Boolean);
	section.hidden = recent.length === 0;
	container.innerHTML = recent.map((listing) => `<button class="recent-item" type="button" data-action="details" data-id="${escapeHtml(listing.id)}">${listing.images[0] && isVideoUrl(listing.images[0]) ? `<video src="${escapeHtml(listing.images[0])}" muted playsinline preload="metadata" aria-label="Video preview"></video>` : `<img src="${escapeHtml(listing.images[0] || "")}" alt="">`}<span><strong>${escapeHtml(listing.name)}</strong><small>${formatPrice(listing)}</small></span></button>`).join("");
}

async function shareListing(id) {
	const listing = listings.find((item) => item.id === id);
	if (!listing) return;
	const url = new URL("api/share", window.location.href);
	url.searchParams.set("id", listing.id);
	try {
		if (navigator.share) {
			await navigator.share({ title: `${listing.name} | Touchline Market`, text: `${listing.name} · ${formatPrice(listing)}`, url: url.href });
			setMarketStatus("Listing shared with its preview.", "success");
			return;
		}
		await navigator.clipboard.writeText(url.href);
		setMarketStatus("Share link copied with its listing preview.", "success");
	} catch {
		if (await navigator.clipboard?.writeText?.(url.href).then(() => true).catch(() => false)) {
			setMarketStatus("Share link copied with its listing preview.", "success");
		} else {
			window.prompt("Copy this listing preview link", url.href);
		}
	}
}

async function incrementListingView(listing) {
	listing.view_count = Number(listing.view_count || 0) + 1;
	if (!listing.isDemo && supabaseClient) {
		const { data, error } = await supabaseClient.rpc("increment_listing_view", { listing_id_input: listing.id });
		if (!error && Number.isFinite(Number(data))) listing.view_count = Number(data);
	}
}

function setMarketStatus(message, kind = "") {
	const status = document.querySelector("#market-status");
	if (!status) return;
	status.textContent = message;
	status.dataset.kind = kind;
	status.hidden = !message;
}

async function loadMarketplaceStats() {
	const deals = document.querySelector("#completed-deals");
	const rating = document.querySelector("#buyer-rating");
	if (!deals || !rating || !supabaseClient) return;
	const { data, error } = await supabaseClient.from("marketplace_stats").select("completed_deals, buyer_rating, buyer_rating_count").eq("id", "main").maybeSingle();
	if (error || !data) return;
	deals.textContent = data.completed_deals == null ? "—" : Number(data.completed_deals).toLocaleString();
	rating.textContent = data.buyer_rating == null ? "—" : Number(data.buyer_rating).toFixed(1);
	document.querySelector("#buyer-rating-count").textContent = Number(data.buyer_rating_count || 0) ? `Based on ${Number(data.buyer_rating_count).toLocaleString()} ratings` : "No ratings entered";
}

async function loadMarketplaceContactSettings() {
	if (!supabaseClient) return;
	const { data, error } = await supabaseClient.from("marketplace_settings")
		.select("contact_target, owner_whatsapp_number")
		.eq("id", "main")
		.maybeSingle();
	if (error) {
		console.error("Could not load marketplace contact settings:", error.message);
		return;
	}
	if (data) {
		marketplaceSettings = { ...marketplaceSettings, ...data };
		renderListings();
	}
}

function openDeepLinkedListing() {
	const listingId = new URLSearchParams(window.location.search).get("listing");
	if (!listingId || !listings.some((listing) => listing.id === listingId)) return;
	window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
	renderDetails(listingId);
}

async function loadLiveListings() {
	const { data, error } = await supabaseClient.from("listings").select("*").in("status", ["active", "reserved", "sold"]).order("sort_order", { ascending: true }).order("created_at", { ascending: false });
	if (error) {
		listings = [];
		renderListings();
		setMarketStatus(`Live listings could not be loaded: ${error.message}`, "error");
		if (window.location.hash === "#saved") renderShortlist();
		return;
	}
	listings = (data || []).map((listing) => ({ ...listing, images: listing.images || [], players: listing.players || [], includes: listing.includes || [], isDemo: false }));
	renderListings();
	void loadMarketplaceStats();
	void loadMarketplaceContactSettings();
	openDeepLinkedListing();
	if (window.location.hash === "#saved") renderShortlist();
	document.querySelector("#market-note").textContent = "Listings and images are provided by sellers and are not independently verified. This site does not process payments or guarantee transfers. Account transfers may be restricted by the game's terms and can carry a risk of losing access; check applicable rules and confirm details before proceeding.";
	setMarketStatus("Listings are live and update automatically.", "success");
}

function getFilteredListings() {
	const query = searchInput.value.trim().toLowerCase();
	const platform = platformFilter.value;
	const status = document.querySelector("#status-filter").value;
	const filtered = listings.filter((listing) => {
		const searchable = [listing.name, listing.platform, listing.players.join(" "), listing.description, listing.tag].join(" ").toLowerCase();
		const price = Number(listing.price);
		const budgetMatch = activeBudget === "all" || ((listing.currency || "NGN") === "NGN" && (activeBudget === "under-30" ? price < 30000 : activeBudget === "30-100" ? price >= 30000 && price < 100000 : price >= 100000));
		const statusMatch = status === "all" || (status === "new-today" ? isNewToday(listing) : listing.status === status);
		return (platform === "all" || listing.platform === platform) && statusMatch && budgetMatch && (!query || searchable.includes(query));
	});
	if (sortSelect.value === "price-low") filtered.sort((left, right) => left.price - right.price);
	if (sortSelect.value === "price-high") filtered.sort((left, right) => right.price - left.price);
	if (sortSelect.value === "rating") filtered.sort((left, right) => Number(right.rating || 0) - Number(left.rating || 0));
	if (sortSelect.value === "newest") filtered.sort((left, right) => new Date(right.created_at || 0) - new Date(left.created_at || 0));
	return filtered;
}

function renderSoldArchive(archiveListings) {
	const row = document.querySelector("#sold-archive-row");
	row.innerHTML = archiveListings.length
		? archiveListings.map((listing) => `<article class="sold-archive-card">${listing.images[0] && isVideoUrl(listing.images[0]) ? `<video src="${escapeHtml(listing.images[0])}" muted playsinline preload="metadata" aria-label="Video preview"></video>` : `<img src="${escapeHtml(listing.images[0] || "")}" alt="">`}<div><span>COMPLETED</span><h3>${escapeHtml(listing.name)}</h3><p>${escapeHtml(listing.platform)} · ${listing.rating ? `${Number(listing.rating).toLocaleString()} rating` : "Rating not provided"}</p><strong>${formatPrice(listing)}</strong></div><button type="button" data-action="details" data-id="${escapeHtml(listing.id)}">Details</button></article>`).join("")
		: `<p class="sold-archive-empty">No completed listings have been recorded yet.</p>`;
}

function renderListings() {
	const filtered = getFilteredListings();
	const selectedStatus = document.querySelector("#status-filter").value;
	const archiveListings = selectedStatus === "sold" ? filtered : listings.filter((listing) => listing.status === "sold");
	const marketListings = selectedStatus === "sold" ? [] : filtered.filter((listing) => listing.status !== "sold");
	document.querySelector("#result-count").textContent = selectedStatus === "sold" ? archiveListings.length : marketListings.length;
	renderSquadOfWeek();
	listingGrid.innerHTML = marketListings.map((listing, index) => `
		<article class="listing-card${listing.status === "sold" ? " is-sold" : ""}" style="animation-delay:${Math.min(index * 55, 220)}ms">
			<div class="card-image">
				<div class="card-image-track" aria-label="${listing.isDemo ? "Sample " : ""}account squad image for ${escapeHtml(listing.name)}">
					${listing.images.slice(0, 3).map((media, mediaIndex) => isVideoUrl(media) ? `<video class="card-video" src="${escapeHtml(media)}" controls muted playsinline preload="metadata" aria-label="Account video ${mediaIndex + 1} for ${escapeHtml(listing.name)}"></video>` : `<button class="image-preview-trigger" type="button" data-action="preview" data-id="${listing.id}" data-image-index="${mediaIndex}" aria-label="View account image ${mediaIndex + 1} for ${escapeHtml(listing.name)}"><img src="${escapeHtml(media)}" alt="${listing.isDemo ? "Sample " : ""}eFootball account squad lineup" loading="lazy"></button>`).join("")}
				</div>
				${listing.images.length > 1 ? `<span class="image-swipe-hint">Swipe ↔</span>` : ""}
				<span class="card-tag">${escapeHtml(listing.tag || statusLabel(listing.status))}</span>
				<span class="listing-status status-${escapeHtml(listing.status || "active")}">${escapeHtml(statusLabel(listing.status || "active"))}</span>
				${isNewToday(listing) ? `<span class="new-today-badge">New today</span>` : ""}
				<button class="favorite-button" type="button" data-action="toggle" data-id="${listing.id}" aria-label="${shortlist.has(listing.id) ? "Remove" : "Add"} ${escapeHtml(listing.name)} ${shortlist.has(listing.id) ? "from" : "to"} shortlist" aria-pressed="${shortlist.has(listing.id)}">${shortlist.has(listing.id) ? "♥" : "♡"}</button>
				<span class="card-rating">${listing.rating ? `<span>★</span>${Number(listing.rating).toLocaleString()} squad rating` : "Squad rating not provided"}</span>
				<span class="card-views">👁️ ${formatViewCount(listing.view_count)}</span>
			</div>
			<div class="card-body">
				<div class="card-kicker"><span>${escapeHtml(listing.platform)}</span><span>${escapeHtml(listing.condition)}</span></div>
				<h3>${escapeHtml(listing.name)}</h3>
				${Number(listing.previous_price) > Number(listing.price) ? `<span class="price-dropped-badge">PRICE DROPPED ↓ was ${formatPrice({ price: listing.previous_price, currency: listing.currency })}</span>` : ""}
				<p class="card-description">${escapeHtml(listing.description)}</p>
				<div class="player-list">${listing.players.map((player) => `<span class="player-chip">${escapeHtml(player)}</span>`).join("")}</div>
				<div class="listing-signals">${renderValueMeter(listing)}<span>${escapeHtml(listing.seller_name || "Independent seller")}${listing.is_verified ? ` <span class="verified-seller">✔️ Verified</span>` : ""} · replies ${escapeHtml(listing.seller_reply_time || "time varies")}</span></div>
				<div class="card-footer">
					<div><span class="price-label">ASKING PRICE</span><strong class="card-price">${formatPrice(listing)}</strong></div>
					<div class="card-actions">
						<button class="details-button" type="button" data-action="details" data-id="${listing.id}">Details</button>
						<button class="share-button" type="button" data-action="share" data-id="${listing.id}" aria-label="Share ${escapeHtml(listing.name)}" title="Copy listing link">🔗</button>
						${listing.status === "sold" ? `<span class="whatsapp-button is-disabled" aria-disabled="true">Sold</span>` : `<a class="whatsapp-button" data-whatsapp-listing-id="${escapeHtml(listing.id)}" href="${createWhatsAppUrl([listing])}" target="_blank" rel="noopener noreferrer" aria-label="Message the owner about ${escapeHtml(listing.name)} on WhatsApp">WhatsApp <span aria-hidden="true">↗</span></a>`}
					</div>
				</div>
			</div>
		</article>`).join("");
	listingGrid.hidden = marketListings.length === 0;
	renderSoldArchive(archiveListings);
	emptyState.hidden = marketListings.length > 0 || archiveListings.length > 0;
	renderRecentlyViewed();
	updateShortlistCount();
}

function updateShortlistCount() {
	const count = shortlist.size;
	document.querySelector("#shortlist-count").textContent = count;
	document.querySelector("#bar-count").textContent = count;
	document.querySelector("#bar-label").textContent = count === 1 ? "account shortlisted" : "accounts shortlisted";
	document.querySelector("#shortlist-bar").hidden = count === 0;
	document.querySelector("#shortlist-open").setAttribute("aria-label", `Shortlist, ${count} ${count === 1 ? "account" : "accounts"}`);
}

function showDialog(content) {
	lastFocusedElement = document.activeElement;
	dialogContent.innerHTML = content;
	modalBackdrop.hidden = false;
	document.body.style.overflow = "hidden";
	dialog.focus();
}

function closeDialog() {
	modalBackdrop.hidden = true;
	document.body.style.overflow = "";
	dialogContent.innerHTML = "";
	dialog.classList.remove("image-preview-dialog");
	if (window.location.hash === "#saved") window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
	if (lastFocusedElement && typeof lastFocusedElement.focus === "function") lastFocusedElement.focus();
}

function renderMediaPreview(listing, imageIndex = 0) {
	if (!listing) return;
	const index = ((imageIndex % listing.images.length) + listing.images.length) % listing.images.length;
	const media = listing.images[index];
	const video = isVideoUrl(media);
	dialog.classList.add("image-preview-dialog");
	const imageDescription = `${listing.isDemo ? "Sample " : ""}eFootball account squad lineup for ${escapeHtml(listing.name)}`;
	const mediaCaption = video ? "Seller-provided video" : listing.isDemo ? "Sample squad image" : "Seller-provided screenshot";
	const mediaElement = video ? `<video class="image-preview-video" src="${escapeHtml(media)}" controls autoplay playsinline preload="metadata" aria-label="Account video for ${escapeHtml(listing.name)}"></video>` : `<img class="image-preview-full" src="${escapeHtml(media)}" alt="${imageDescription}">`;
	showDialog(`<h2 id="dialog-title" class="sr-only">${escapeHtml(listing.name)} account media</h2><div class="image-preview-viewer">${listing.images.length > 1 ? `<button class="image-preview-nav image-preview-previous" type="button" data-action="image-step" data-step="-1" aria-label="Previous media">‹</button>` : ""}${mediaElement}${listing.images.length > 1 ? `<button class="image-preview-nav image-preview-next" type="button" data-action="image-step" data-step="1" aria-label="Next media">›</button>` : ""}</div><p class="image-preview-caption">${escapeHtml(listing.name)} · ${mediaCaption} · ${index + 1} of ${listing.images.length}</p>`);
	dialog.dataset.previewListingId = listing.id;
	dialog.dataset.previewIndex = String(index);
}

function renderDetails(id) {
	const listing = listings.find((item) => item.id === id);
	if (!listing) return;
	recentlyViewed = [id, ...recentlyViewed.filter((item) => item !== id)].slice(0, 6);
	localStorage.setItem("touchline-recently-viewed", JSON.stringify(recentlyViewed));
	renderRecentlyViewed();
	void incrementListingView(listing).then(renderListings);
	const images = listing.images || [];
	const includedItems = listing.includes?.length ? listing.includes : ["Account access details to be confirmed with seller", "Current squad and platform to be verified"];
	const questions = listing.questions?.length ? listing.questions : ["Is it still available?", "Can you share current screenshots?"];
	showDialog(`
		<p class="eyebrow eyebrow-dark">LISTING DETAILS <span class="heading-line"></span></p>
		<h2 id="dialog-title">${escapeHtml(listing.name)}<em>.</em></h2>
		<div class="detail-hero"><div class="detail-image-track" aria-label="${listing.isDemo ? "Sample " : "Seller-provided "}account photos and videos for ${escapeHtml(listing.name)}">${images.map((media, index) => isVideoUrl(media) ? `<video class="detail-video" src="${escapeHtml(media)}" controls playsinline preload="metadata" aria-label="Account video ${index + 1} for ${escapeHtml(listing.name)}"></video>` : `<button class="image-preview-trigger" type="button" data-action="preview" data-id="${escapeHtml(listing.id)}" data-image-index="${index}" aria-label="View image ${index + 1} for ${escapeHtml(listing.name)}"><img src="${escapeHtml(media)}" alt="${listing.isDemo ? "Sample " : "Seller-provided "}eFootball account squad lineup" loading="lazy"></button>`).join("") || `<p class="detail-no-image">No account media provided.</p>`}</div><span class="detail-score">${listing.rating ? `★ ${Number(listing.rating).toLocaleString()} SQUAD RATING` : "SQUAD RATING NOT PROVIDED"}</span></div>
		<p class="dialog-lede">${escapeHtml(listing.description)}</p>
		<div class="detail-metrics"><div><span>Platform</span><strong>${escapeHtml(listing.platform)}</strong></div><div><span>Squad type</span><strong>${escapeHtml(listing.condition)}</strong></div><div><span>Profile</span><strong>${escapeHtml(listing.record)}</strong></div></div>
		${renderValueMeter(listing)}
		<p class="eyebrow eyebrow-dark">STANDOUT PLAYERS</p>
		<div class="detail-players">${listing.players.map((player) => `<span class="player-chip">${escapeHtml(player)}</span>`).join("")}</div>
		<p class="eyebrow eyebrow-dark">WHAT'S INCLUDED</p>
		<ul class="included-list">${includedItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
		<div class="seller-detail"><strong>${escapeHtml(listing.seller_name || "Independent seller")}${listing.is_verified ? ` <span class="verified-seller">✔️ Verified</span>` : ""}</strong><span>Replies ${escapeHtml(listing.seller_reply_time || "time varies")}</span><span>👁️ ${formatViewCount(listing.view_count)}</span></div>
		<div class="question-chips"><span>Quick question</span>${questions.map((question) => `<button type="button" data-action="ask" data-question="${escapeHtml(question)}">${escapeHtml(question)}</button>`).join("")}</div>
		<div class="detail-actions"><div><span class="price-label">ASKING PRICE</span><strong>${formatPrice(listing)}</strong></div>${listing.status === "sold" ? `<span class="sold-notice">Sold</span>` : `<a class="button button-lime" data-whatsapp-listing-id="${escapeHtml(listing.id)}" href="${createWhatsAppUrl([listing])}" target="_blank" rel="noopener noreferrer">Message owner on WhatsApp <span aria-hidden="true">↗</span></a>`}</div>
		<div class="detail-utilities"><button type="button" data-action="share" data-id="${escapeHtml(listing.id)}">🔗 Share listing</button><button type="button" data-action="channel-post" data-id="${escapeHtml(listing.id)}">📣 Create channel post</button><button type="button" data-action="report" data-id="${escapeHtml(listing.id)}">Report listing</button></div>
		<p class="listing-updated">${escapeHtml(formatListingUpdate(listing))} · ${listing.isDemo ? "Example content, not a verified offer" : "Images and details supplied by the seller"}</p>
		<p class="small-print">This site does not process payments or verify ownership. Account transfers may be restricted by the game's terms and can carry a risk of losing access. Confirm details and applicable rules with care; never share passwords or verification codes.</p>`);
	dialog.dataset.listingId = listing.id;
}

function renderChannelPost(id) {
	const listing = listings.find((item) => item.id === id);
	if (!listing) return;
	const phone = getListingWhatsAppNumber(listing);
	const contactUrl = `https://wa.me/${phone}`;
	const caption = [
		`⚽ ${listing.name} — eFootball account`,
		`${listing.platform}${listing.rating ? ` · Squad rating ${Number(listing.rating).toLocaleString()}` : ""}`,
		`Asking price: ${formatPrice(listing)}`,
		`Contact: ${contactUrl}`,
		"View details on Touchline Market:"
	].join("\n");
	const shareUrl = new URL("api/share", window.location.href);
	shareUrl.searchParams.set("id", listing.id);
	showDialog(`<p class="eyebrow eyebrow-dark">READY FOR YOUR CHANNEL</p><h2 id="dialog-title">Share the squad<em>.</em></h2>
		<div class="channel-post-card">${listing.images?.[0] && !isVideoUrl(listing.images[0]) ? `<img src="${escapeHtml(listing.images[0])}" alt="Preview image for ${escapeHtml(listing.name)}">` : ""}<div><span>TOUCHLINE MARKET · ACCOUNT SPOTLIGHT</span><h3>${escapeHtml(listing.name)}</h3><p>${escapeHtml(listing.platform)}${listing.rating ? ` · ★ ${Number(listing.rating).toLocaleString()}` : ""}</p><strong>${escapeHtml(formatPrice(listing))}</strong><a href="${escapeHtml(shareUrl.href)}" target="_blank" rel="noopener noreferrer">VIEW LISTING ↗</a></div></div>
		<label class="channel-caption-label">Caption<textarea readonly rows="6">${escapeHtml(`${caption}\n${shareUrl.href}`)}</textarea></label>
		<button class="button button-lime" type="button" data-action="copy-caption">Copy caption</button>
		<p class="small-print">This is a preview card. Screenshot it or use your Canva design for a channel image.</p>`);
	dialog.dataset.caption = `${caption}\n${shareUrl.href}`;
}

function renderReportForm(id) {
	showDialog(`<p class="eyebrow eyebrow-dark">MARKETPLACE SAFETY</p><h2 id="dialog-title">Report listing<em>.</em></h2><p class="dialog-lede">Tell us what seems wrong with this listing.</p><form class="report-form" data-listing-id="${escapeHtml(id)}"><label>Reason<select name="reason" required><option value="">Choose a reason</option><option>Suspicious or misleading details</option><option>Seller is unresponsive</option><option>Listing is already sold</option><option>Other</option></select></label><label>Additional details<textarea name="details" rows="3" maxlength="500"></textarea></label><button class="button button-dark" type="submit">Submit report</button><p class="report-status" role="status" aria-live="polite"></p></form>`);
}

async function submitReport(form) {
	const values = new FormData(form);
	const reason = [String(values.get("reason")), String(values.get("details") || "").trim()].filter(Boolean).join(": ");
	const status = form.querySelector(".report-status");
	try {
		if (supabaseClient) {
			const { error } = await supabaseClient.from("listing_reports").insert({ listing_id: form.dataset.listingId, reason });
			if (error) throw error;
			status.textContent = "Report submitted. Thank you.";
		} else {
			const listing = listings.find((item) => item.id === form.dataset.listingId);
			window.open(`https://wa.me/${ownerWhatsAppNumber}?text=${encodeURIComponent(`Listing report: ${listing?.name || form.dataset.listingId}\n${reason}`)}`, "_blank", "noopener,noreferrer");
			status.textContent = "WhatsApp opened to send your report.";
		}
	} catch (error) { status.textContent = `Could not submit report: ${error.message}`; }
}

function renderShortlist() {
	const chosen = listings.filter((listing) => shortlist.has(listing.id));
	const total = chosen.reduce((sum, listing) => sum + Number(listing.price), 0);
	const currencies = new Set(chosen.map((listing) => listing.currency || "USD"));
	const sellerGroups = [...chosen.reduce((groups, listing) => {
		if (listing.status === "sold") return groups;
		const phone = marketplaceSettings.contact_target === "owner"
			? marketplaceSettings.owner_whatsapp_number || ownerWhatsAppNumber
			: listing.whatsapp_number || ownerWhatsAppNumber;
		if (!groups.has(phone)) groups.set(phone, []);
		groups.get(phone).push(listing);
		return groups;
	}, new Map()).values()];
	const items = chosen.map((listing) => `
		<tr><th scope="row">${escapeHtml(listing.name)}<button class="remove-item" type="button" data-action="remove" data-id="${escapeHtml(listing.id)}" aria-label="Remove ${escapeHtml(listing.name)} from shortlist">×</button></th><td>${escapeHtml(listing.platform)}</td><td>${listing.rating ? Number(listing.rating).toLocaleString() : "—"}</td><td>${formatPrice(listing)}</td><td>${getValueScore(listing) === null ? "—" : `${getValueScore(listing).toFixed(1)} / ₦1k`}</td><td>${escapeHtml(statusLabel(listing.status))}</td></tr>`).join("");
	const sellerLinks = sellerGroups.map((group) => `<a class="button button-lime" href="${createWhatsAppUrl(group, true)}" target="_blank" rel="noopener noreferrer">Message seller about ${group.length} ${group.length === 1 ? "account" : "accounts"} <span aria-hidden="true">↗</span></a>`).join("");
	showDialog(`
		<p class="eyebrow eyebrow-dark">YOUR SAVED SQUADS <span class="heading-line"></span></p>
		<h2 id="dialog-title">The shortlist<em>.</em></h2>
		${chosen.length ? `<div class="compare-table-wrap"><table class="compare-table"><thead><tr><th>Listing</th><th>Platform</th><th>Rating</th><th>Price</th><th>Value</th><th>Status</th></tr></thead><tbody>${items}</tbody></table></div>${currencies.size === 1 ? `<div class="shortlist-total"><span>Combined asking prices</span><strong>${formatPrice({ price: total, currency: chosen[0].currency || "NGN" })}</strong></div>` : `<p class="shortlist-currency-note">Your shortlist includes multiple currencies; compare each asking price separately.</p>`}		<div class="shortlist-contact-links">${sellerLinks}</div><p class="small-print">Each message opens a WhatsApp conversation with the configured contact. No payment is processed on this site.</p>` : `<p class="shortlist-empty">Nothing saved just yet. Browse the market and tap the heart on any squad to keep it here.</p><a class="button button-dark" href="#market" data-action="close-and-browse">Browse accounts <span aria-hidden="true">↘</span></a>`}`);
}

function toggleShortlist(id) {
	if (shortlist.has(id)) shortlist.delete(id);
	else shortlist.add(id);
	localStorage.setItem("touchline-shortlist", JSON.stringify([...shortlist]));
	renderListings();
	if (!modalBackdrop.hidden && dialogContent.querySelector(".compare-table-wrap, .shortlist-empty")) renderShortlist();
}

if (listingGrid) {
window.addEventListener("hashchange", () => {
	if (window.location.hash === "#saved") renderShortlist();
});
listingGrid.addEventListener("click", (event) => {
	const button = event.target.closest("[data-action]");
	if (!button) return;
	if (button.dataset.action === "toggle") toggleShortlist(button.dataset.id);
	if (button.dataset.action === "details") renderDetails(button.dataset.id);
	if (button.dataset.action === "share") shareListing(button.dataset.id);
	if (button.dataset.action === "channel-post") renderChannelPost(button.dataset.id);
	if (button.dataset.action === "preview") renderMediaPreview(listings.find((listing) => listing.id === button.dataset.id), Number(button.dataset.imageIndex || 0));
});

document.querySelector("#sold-archive-row").addEventListener("click", (event) => {
	const button = event.target.closest('[data-action="details"]');
	if (button) renderDetails(button.dataset.id);
});

dialogContent.addEventListener("click", async (event) => {
	const button = event.target.closest("[data-action]");
	if (!button) return;
	if (button.dataset.action === "remove") toggleShortlist(button.dataset.id);
	if (button.dataset.action === "share") shareListing(button.dataset.id);
	if (button.dataset.action === "channel-post") renderChannelPost(button.dataset.id);
	if (button.dataset.action === "copy-caption") {
		try {
			await navigator.clipboard.writeText(dialog.dataset.caption || "");
			button.textContent = "Caption copied";
		} catch (error) {
			setMarketStatus(`Could not copy caption: ${error.message}`, "error");
		}
	}
	if (button.dataset.action === "ask") {
		const listing = listings.find((item) => item.id === dialog.dataset.listingId);
		if (listing && listing.status !== "sold") window.open(createWhatsAppUrl([listing], false, `${button.dataset.question}\n\nListing: ${listing.name} (${listing.platform})`), "_blank", "noopener,noreferrer");
	}
	if (button.dataset.action === "report") renderReportForm(button.dataset.id);
	if (button.dataset.action === "close-and-browse") closeDialog();
	if (button.dataset.action === "preview") renderMediaPreview(listings.find((listing) => listing.id === button.dataset.id), Number(button.dataset.imageIndex || 0));
	if (button.dataset.action === "image-step") {
		const listing = listings.find((item) => item.id === dialog.dataset.previewListingId);
		if (listing) renderMediaPreview(listing, Number(dialog.dataset.previewIndex) + Number(button.dataset.step));
	}
});

document.addEventListener("click", (event) => {
	const contactLink = event.target.closest("[data-whatsapp-listing-id]");
	if (contactLink) recordWhatsAppTap(contactLink.dataset.whatsappListingId);
});

dialogContent.addEventListener("submit", (event) => {
	if (!event.target.matches(".report-form")) return;
	event.preventDefault();
	void submitReport(event.target);
});

document.querySelector("#shortlist-open").addEventListener("click", renderShortlist);
document.querySelector("#bar-review").addEventListener("click", renderShortlist);
document.querySelector("#dialog-close").addEventListener("click", closeDialog);
modalBackdrop.addEventListener("click", (event) => { if (event.target === modalBackdrop) closeDialog(); });
document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && !modalBackdrop.hidden) closeDialog();
	if (event.key === "/" && modalBackdrop.hidden && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
		event.preventDefault();
		searchInput.focus();
	}
});

searchInput.addEventListener("input", renderListings);
platformFilter.addEventListener("change", renderListings);
document.querySelector("#status-filter").addEventListener("change", renderListings);
sortSelect.addEventListener("change", renderListings);
document.querySelector("#budget-filters").addEventListener("click", (event) => {
	const button = event.target.closest("[data-budget]");
	if (!button) return;
	activeBudget = button.dataset.budget;
	document.querySelectorAll("#budget-filters [data-budget]").forEach((chip) => chip.setAttribute("aria-pressed", String(chip === button)));
	renderListings();
});
document.querySelector("#recently-viewed").addEventListener("click", (event) => {
	const button = event.target.closest('[data-action="details"]');
	if (button) renderDetails(button.dataset.id);
});
document.querySelector("#clear-recent").addEventListener("click", () => {
	recentlyViewed = [];
	localStorage.removeItem("touchline-recently-viewed");
	renderRecentlyViewed();
});

document.querySelector("#request-form").addEventListener("submit", async (event) => {
	event.preventDefault();
	const form = event.currentTarget;
	const values = new FormData(form);
	const requestText = String(values.get("request_text")).trim();
	const contact = String(values.get("contact")).trim();
	const status = document.querySelector("#request-status");
	try {
		if (supabaseClient) {
			const { error } = await supabaseClient.from("squad_requests").insert({ request_text: requestText, contact });
			if (error) throw error;
			status.textContent = "Sent. Thank you.";
		} else {
			window.open(`https://wa.me/${ownerWhatsAppNumber}?text=${encodeURIComponent(`Squad request: ${requestText}\nContact: ${contact}`)}`, "_blank", "noopener,noreferrer");
			status.textContent = "WhatsApp opened to send your request.";
		}
		form.reset();
	} catch (error) { status.textContent = `Could not send request: ${error.message}`; }
});

function resetFilters() {
	searchInput.value = "";
	platformFilter.value = "all";
	document.querySelector("#status-filter").value = "all";
	sortSelect.value = "featured";
	activeBudget = "all";
	document.querySelectorAll("#budget-filters [data-budget]").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.budget === "all")));
	renderListings();
}
document.querySelector("#reset-filters").addEventListener("click", resetFilters);
document.querySelector("#empty-reset").addEventListener("click", resetFilters);
renderListings();
openDeepLinkedListing();
if (supabaseClient) {
	setMarketStatus("Connecting to live listings...");
	loadLiveListings();
	supabaseClient.channel("live-listings").on("postgres_changes", { event: "*", schema: "public", table: "listings" }, loadLiveListings).subscribe();
} else {
	if (config.url) {
		setMarketStatus("Listings could not be loaded. Check your connection and try again.", "error");
	} else {
		setMarketStatus("Demo listings are shown. Configure Supabase to publish live listings.", "demo");
		if (window.location.hash === "#saved") renderShortlist();
	}
}
}
