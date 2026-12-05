const config = window.TOUCHLINE_SUPABASE_CONFIG || {};
const statusMessage = document.querySelector("#admin-status");
const loginPanel = document.querySelector("#login-panel");
const workspace = document.querySelector("#admin-workspace");
const inboxes = document.querySelector("#admin-inboxes");
const statsPanel = document.querySelector("#marketplace-stats-panel");
const statsForm = document.querySelector("#marketplace-settings-form");
const loginForm = document.querySelector("#login-form");
const listingForm = document.querySelector("#listing-form");
const rowsContainer = document.querySelector("#admin-listing-rows");
const editorTitle = document.querySelector("#editor-title");
const existingImages = document.querySelector("#existing-images");
const deleteButton = document.querySelector("#delete-listing-button");
const signoutButton = document.querySelector("#signout-button");
const inventorySearch = document.querySelector("#admin-listing-search");
const inventoryStatus = document.querySelector("#admin-status-filter");
const newListingButton = document.querySelector("#new-listing-button");
let client = null;
let currentListings = [];
let currentImages = [];
let originalImages = [];
let isSaving = false;

function setEditorBusy(busy) {
	listingForm.querySelectorAll("input, select, textarea, button").forEach((control) => {
		control.disabled = busy;
	});
	newListingButton.disabled = busy;
	rowsContainer.querySelectorAll("button").forEach((button) => {
		button.disabled = busy;
	});
}

function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function isVideoUrl(url) {
	try { return /\.(mp4|webm|mov)$/i.test(new URL(url, window.location.href).pathname); } catch { return false; }
}

function normalizeWhatsAppNumber(value) {
	const digits = String(value).replace(/\D/g, "");
	if (digits.startsWith("00")) return digits.slice(2);
	if (digits.startsWith("0")) return `234${digits.slice(1)}`;
	return digits;
}

function setStatus(message, kind = "") {
	statusMessage.textContent = message;
	statusMessage.dataset.kind = kind;
}

function showLogin(message = "") {
	workspace.hidden = true;
	inboxes.hidden = true;
	statsPanel.hidden = true;
	loginPanel.hidden = false;
	signoutButton.hidden = true;
	if (message) setStatus(message);
}

function showWorkspace() {
	loginPanel.hidden = true;
	workspace.hidden = false;
	inboxes.hidden = false;
	statsPanel.hidden = false;
	signoutButton.hidden = false;
}

function resetEditor() {
	listingForm.reset();
	listingForm.elements.id.value = "";
	listingForm.elements.sort_order.value = "0";
	currentImages = [];
	originalImages = [];
	existingImages.innerHTML = "";
	editorTitle.textContent = "Add an account";
	deleteButton.hidden = true;
}

function renderExistingImages() {
	existingImages.innerHTML = currentImages.length
		? `<p class="admin-help">Current media (${currentImages.length})</p><div class="admin-image-list">${currentImages.map((url, index) => `<div class="admin-image-item">${isVideoUrl(url) ? `<video src="${escapeHtml(url)}" muted playsinline preload="metadata" aria-label="Current account video ${index + 1}"></video>` : `<img src="${escapeHtml(url)}" alt="Current account screenshot ${index + 1}">`}<button type="button" data-remove-image="${index}" aria-label="Remove media ${index + 1}">Remove</button></div>`).join("")}</div>`
		: "";
}

function renderRows() {
	document.querySelector("#admin-listing-count").textContent = currentListings.length;
	const query = inventorySearch.value.trim().toLowerCase();
	const status = inventoryStatus.value;
	const filtered = currentListings.filter((listing) => {
		const matchesQuery = [listing.name, listing.platform, listing.status, listing.whatsapp_number].join(" ").toLowerCase().includes(query);
		return matchesQuery && (status === "all" || listing.status === status);
	});
	rowsContainer.innerHTML = filtered.length
		? filtered.map((listing) => `
			<article class="admin-listing-row">
				${listing.images?.[0] ? (isVideoUrl(listing.images[0]) ? `<video src="${escapeHtml(listing.images[0])}" muted playsinline preload="metadata" aria-label="Video preview"></video>` : `<img src="${escapeHtml(listing.images[0])}" alt="">`) : `<span class="admin-thumb-placeholder" aria-hidden="true">No image</span>`}
				<div class="admin-listing-info"><strong>${escapeHtml(listing.name)}</strong><span>${escapeHtml(listing.platform)} · ${escapeHtml(listing.currency)} ${Number(listing.price).toLocaleString()} · ${escapeHtml(listing.status)}</span></div>
				<button class="details-button" type="button" data-edit-id="${escapeHtml(listing.id)}">Edit</button>
			</article>`).join("")
		: `<p class="admin-empty">${currentListings.length ? "No listings match these filters." : "No listings yet. Add the first one using the form."}</p>`;
}

async function loadListings() {
	setStatus("Loading listings...");
	const { data, error } = await client.from("listings").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: false });
	if (error) {
		setStatus(`Could not load listings: ${error.message}`, "error");
		return;
	}
	currentListings = data || [];
	renderRows();
	const inboxLoaded = await loadInbox();
	if (!inboxLoaded) return;
	await loadMarketplaceStats();
	setStatus(`${currentListings.length} listing${currentListings.length === 1 ? "" : "s"} loaded.`, "success");
}

async function loadMarketplaceStats() {
	const { data, error } = await client.from("marketplace_stats").select("completed_deals, buyer_rating, buyer_rating_count").eq("id", "main").maybeSingle();
	if (error) {
		setStatus(`Could not load marketplace figures: ${error.message}`, "error");
		return;
	}
	statsForm.elements.completed_deals.value = data?.completed_deals ?? "";
	statsForm.elements.buyer_rating.value = data?.buyer_rating ?? "";
	statsForm.elements.buyer_rating_count.value = data?.buyer_rating_count ?? 0;
}

function readReview(values, index) {
	const name = String(values.get(`review${index}_name`)).trim();
	const text = String(values.get(`review${index}_text`)).trim();
	const ratingText = String(values.get(`review${index}_rating`)).trim();
	if (!name && !text && !ratingText) return null;
	if (!name || !text || !ratingText) throw new Error(`Complete all fields for buyer review ${index}, or leave them all blank.`);
	return { name, rating: Number(ratingText), text };
}

function renderInboxRows(container, messages, kind) {
	const options = kind === "request" ? ["new", "contacted", "closed"] : ["new", "reviewing", "resolved"];
	container.innerHTML = messages.length ? messages.map((message) => {
		const title = kind === "request" ? message.request_text : `${message.listings?.name || "Listing"}: ${message.reason}`;
		const contact = kind === "request" && message.contact ? `<a href="https://wa.me/${normalizeWhatsAppNumber(message.contact)}" target="_blank" rel="noopener noreferrer">${escapeHtml(message.contact)}</a>` : "";
		const date = new Date(message.created_at).toLocaleString();
		return `<article class="admin-message"><div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(date)}${contact ? ` · ${contact}` : ""}</span></div><div class="admin-message-actions"><select aria-label="Update ${kind} status" data-message-status="${kind}" data-message-id="${escapeHtml(message.id)}">${options.map((option) => `<option value="${option}" ${message.status === option ? "selected" : ""}>${option}</option>`).join("")}</select><button type="button" data-save-message="${kind}" data-message-id="${escapeHtml(message.id)}">Save</button></div></article>`;
	}).join("") : `<p class="admin-empty">No ${kind === "request" ? "squad requests" : "listing reports"} yet.</p>`;
}

async function loadInbox() {
	const [requestsResult, reportsResult] = await Promise.all([
		client.from("squad_requests").select("id, request_text, contact, status, created_at").order("created_at", { ascending: false }).limit(50),
		client.from("listing_reports").select("id, listing_id, reason, status, created_at, listings(name)").order("created_at", { ascending: false }).limit(50)
	]);
	if (requestsResult.error || reportsResult.error) {
		setStatus(`Could not load buyer inbox: ${(requestsResult.error || reportsResult.error).message}`, "error");
		return false;
	}
	const requests = requestsResult.data || [];
	const reports = reportsResult.data || [];
	document.querySelector("#request-count").textContent = requests.length;
	document.querySelector("#report-count").textContent = reports.length;
	renderInboxRows(document.querySelector("#squad-request-list"), requests, "request");
	renderInboxRows(document.querySelector("#listing-report-list"), reports, "report");
	return true;
}

function editListing(id) {
	const listing = currentListings.find((item) => item.id === id);
	if (!listing) return;
	listingForm.elements.id.value = listing.id;
	listingForm.elements.name.value = listing.name;
	listingForm.elements.platform.value = listing.platform;
	listingForm.elements.rating.value = listing.rating;
	listingForm.elements.price.value = listing.price;
	listingForm.elements.previous_price.value = listing.previous_price ?? "";
	listingForm.elements.currency.value = listing.currency;
	listingForm.elements.tag.value = listing.tag || "";
	listingForm.elements.seller_name.value = listing.seller_name || "";
	listingForm.elements.seller_reply_time.value = listing.seller_reply_time || "";
	listingForm.elements.view_count.value = listing.view_count || 0;
	listingForm.elements.condition.value = listing.condition || "";
	listingForm.elements.record.value = listing.record || "";
	listingForm.elements.players.value = (listing.players || []).join(", ");
	listingForm.elements.whatsapp_number.value = listing.whatsapp_number;
	listingForm.elements.description.value = listing.description || "";
	listingForm.elements.includes.value = (listing.includes || []).join("\n");
	listingForm.elements.questions.value = (listing.questions || ["Is it still available?", "Can you share current screenshots?"]).join("\n");
	const reviews = listing.reviews || [];
	[1, 2].forEach((index) => {
		const review = reviews[index - 1] || {};
		listingForm.elements[`review${index}_name`].value = review.name || "";
		listingForm.elements[`review${index}_rating`].value = review.rating ?? "";
		listingForm.elements[`review${index}_text`].value = review.text || "";
	});
	listingForm.elements.status.value = listing.status;
	listingForm.elements.is_new_today.checked = Boolean(listing.is_new_today);
	listingForm.elements.sort_order.value = listing.sort_order || 0;
	listingForm.elements.images.value = "";
	currentImages = listing.images || [];
	originalImages = [...currentImages];
	renderExistingImages();
	editorTitle.textContent = `Edit ${listing.name}`;
	deleteButton.hidden = false;
	window.scrollTo({ top: 0, behavior: "smooth" });
}

function publicMediaPath(url) {
	const marker = "/storage/v1/object/public/listing-images/";
	const index = url.indexOf(marker);
	return index < 0 ? null : decodeURIComponent(url.slice(index + marker.length).split("?")[0]);
}

async function uploadMedia(files, listingId) {
	const uploadedUrls = [];
	const uploadedPaths = [];
	try {
		for (const file of files) {
			const imageFile = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
			const videoFile = ["video/mp4", "video/webm", "video/quicktime"].includes(file.type);
			const maxSize = videoFile ? 50 * 1024 * 1024 : 8 * 1024 * 1024;
			if ((!imageFile && !videoFile) || file.size > maxSize) {
				throw new Error("Choose JPG, PNG, WebP, MP4, WebM, or MOV media within the listed size limits.");
			}
			const extension = file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "") || (file.type === "video/quicktime" ? "mov" : "jpg");
			const path = `${listingId}/${crypto.randomUUID()}.${extension}`;
			const { error } = await client.storage.from("listing-images").upload(path, file, { contentType: file.type, upsert: false });
			if (error) throw error;
			uploadedPaths.push(path);
			uploadedUrls.push(client.storage.from("listing-images").getPublicUrl(path).data.publicUrl);
		}
	} catch (error) {
		if (uploadedPaths.length) await client.storage.from("listing-images").remove(uploadedPaths);
		throw error;
	}
	return uploadedUrls;
}

async function verifyAdmin() {
	const { data: { session }, error: sessionError } = await client.auth.getSession();
	if (sessionError || !session) {
		showLogin();
		return false;
	}
	const { data, error } = await client.rpc("is_touchline_admin");
	if (error || !data) {
		await client.auth.signOut();
		showLogin("This user does not have admin access.");
		return false;
	}
	showWorkspace();
	await loadListings();
	return true;
}

if (!config.url || !config.publishableKey || !window.supabase?.createClient) {
	showLogin("Configure the Supabase project URL and publishable key in supabase-config.js, then run supabase/schema.sql.");
} else {
	client = window.supabase.createClient(config.url, config.publishableKey);
	verifyAdmin();
}

loginForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!client) return;
	const formData = new FormData(loginForm);
	setStatus("Signing in...");
	const { error } = await client.auth.signInWithPassword({ email: formData.get("email"), password: formData.get("password") });
	if (error) {
		setStatus(`Sign-in failed: ${error.message}`, "error");
		return;
	}
	await verifyAdmin();
});

signoutButton.addEventListener("click", async () => {
	await client.auth.signOut();
	showLogin("You have signed out.");
});

newListingButton.addEventListener("click", resetEditor);
rowsContainer.addEventListener("click", (event) => {
	const button = event.target.closest("[data-edit-id]");
	if (button) editListing(button.dataset.editId);
});

inventorySearch.addEventListener("input", renderRows);
inventoryStatus.addEventListener("change", renderRows);
inboxes.addEventListener("click", async (event) => {
	const button = event.target.closest("[data-save-message]");
	if (!button) return;
	const kind = button.dataset.saveMessage;
	const table = kind === "request" ? "squad_requests" : "listing_reports";
	const select = document.querySelector(`[data-message-status="${kind}"][data-message-id="${button.dataset.messageId}"]`);
	button.disabled = true;
	const { error } = await client.from(table).update({ status: select.value }).eq("id", button.dataset.messageId);
	button.disabled = false;
	if (error) setStatus(`Could not update ${kind}: ${error.message}`, "error");
	else {
		setStatus(`${kind === "request" ? "Request" : "Report"} status updated.`, "success");
		await loadInbox();
	}
});
existingImages.addEventListener("click", (event) => {
	const button = event.target.closest("[data-remove-image]");
	if (!button) return;
	currentImages.splice(Number(button.dataset.removeImage), 1);
	renderExistingImages();
});

statsForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!client) return;
	const values = new FormData(statsForm);
	const completedDeals = String(values.get("completed_deals")).trim();
	const buyerRating = String(values.get("buyer_rating")).trim();
	const status = document.querySelector("#marketplace-settings-status");
	status.textContent = "Saving figures...";
	const { error } = await client.from("marketplace_stats").upsert({
		id: "main",
		completed_deals: completedDeals ? Number(completedDeals) : null,
		buyer_rating: buyerRating ? Number(buyerRating) : null,
		buyer_rating_count: Math.max(0, Number(values.get("buyer_rating_count")) || 0),
		updated_at: new Date().toISOString()
	}, { onConflict: "id" });
	status.textContent = error ? `Could not save figures: ${error.message}` : "Marketplace figures saved.";
});

listingForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!client || isSaving) return;
	const values = new FormData(listingForm);
	const id = values.get("id") || crypto.randomUUID();
	const files = Array.from(values.getAll("images")).filter((value) => value instanceof File && value.size > 0);
	const previousImages = originalImages;
	if (files.length > 3) {
		setStatus("Choose no more than 3 photos or videos for one listing.", "error");
		listingForm.elements.images.focus();
		return;
	}
	if (["active", "reserved"].includes(values.get("status")) && files.length === 0 && previousImages.length === 0) {
		setStatus("Add at least one account screenshot before publishing or reserving this listing.", "error");
		listingForm.elements.images.focus();
		return;
	}
	isSaving = true;
	setEditorBusy(true);
	let uploadedUrls = [];
	setStatus("Saving listing...");
	try {
		const reviews = [readReview(values, 1), readReview(values, 2)].filter(Boolean);
		uploadedUrls = files.length ? await uploadMedia(files, id) : [];
		const listingImages = files.length ? uploadedUrls : currentImages;
		const listing = {
			name: String(values.get("name")).trim(),
			platform: values.get("platform"),
			rating: Number(values.get("rating")),
			price: Number(values.get("price")),
			previous_price: String(values.get("previous_price")).trim() ? Number(values.get("previous_price")) : null,
			currency: values.get("currency"),
			tag: String(values.get("tag")).trim() || "Available",
			seller_name: String(values.get("seller_name")).trim(),
			seller_reply_time: String(values.get("seller_reply_time")).trim(),
			view_count: Math.max(0, Number(values.get("view_count")) || 0),
			condition: String(values.get("condition")).trim() || "Account listing",
			record: String(values.get("record")).trim(),
			players: String(values.get("players")).split(",").map((player) => player.trim()).filter(Boolean),
			whatsapp_number: normalizeWhatsAppNumber(values.get("whatsapp_number")),
			description: String(values.get("description")).trim(),
			includes: String(values.get("includes")).split("\n").map((item) => item.trim()).filter(Boolean),
			questions: String(values.get("questions")).split("\n").map((item) => item.trim()).filter(Boolean),
			reviews,
			status: values.get("status"),
			is_new_today: values.get("is_new_today") === "on",
			sort_order: Number(values.get("sort_order")) || 0,
			images: listingImages,
			updated_at: new Date().toISOString()
		};
		const result = values.get("id")
			? await client.from("listings").update(listing).eq("id", id).select().single()
			: await client.from("listings").insert({ id, ...listing }).select().single();
		if (result.error) throw result.error;
		const removedImages = previousImages.filter((image) => files.length || !listingImages.includes(image));
		let imageCleanupWarning = false;
		const oldPaths = removedImages.map(publicMediaPath).filter(Boolean);
		if (oldPaths.length) {
			const { error } = await client.storage.from("listing-images").remove(oldPaths);
			imageCleanupWarning = Boolean(error);
		}
		resetEditor();
		await loadListings();
		setStatus(imageCleanupWarning ? "Listing saved, but old image files could not all be removed." : "Listing saved and market updated.", imageCleanupWarning ? "error" : "success");
	} catch (error) {
		const uploadedPaths = uploadedUrls.map(publicMediaPath).filter(Boolean);
		if (uploadedPaths.length) await client.storage.from("listing-images").remove(uploadedPaths);
		setStatus(`Could not save listing: ${error.message}`, "error");
	} finally {
		isSaving = false;
		setEditorBusy(false);
	}
});

deleteButton.addEventListener("click", async () => {
	const id = listingForm.elements.id.value;
	const listing = currentListings.find((item) => item.id === id);
	if (!listing || isSaving || !window.confirm(`Delete ${listing.name}? This cannot be undone.`)) return;
	isSaving = true;
	setEditorBusy(true);
	setStatus("Deleting listing...");
	try {
		const { error } = await client.from("listings").delete().eq("id", id);
		if (error) throw error;
		const paths = (listing.images || []).map(publicMediaPath).filter(Boolean);
		const cleanupResult = paths.length ? await client.storage.from("listing-images").remove(paths) : { error: null };
		resetEditor();
		await loadListings();
		setStatus(cleanupResult.error ? "Listing deleted, but some image files could not be removed." : "Listing deleted.", cleanupResult.error ? "error" : "success");
	} catch (error) {
		setStatus(`Could not delete listing: ${error.message}`, "error");
	} finally {
		isSaving = false;
		setEditorBusy(false);
	}
});
