const config = window.TOUCHLINE_SUPABASE_CONFIG || {};
const statusMessage = document.querySelector("#admin-status");
const loginPanel = document.querySelector("#login-panel");
const workspace = document.querySelector("#admin-workspace");
const inboxes = document.querySelector("#admin-inboxes");
const statsPanel = document.querySelector("#marketplace-stats-panel");
const moderationPanel = document.querySelector("#admin-moderation");
const analyticsPanel = document.querySelector("#admin-analytics");
const statsForm = document.querySelector("#marketplace-settings-form");
const submissionsList = document.querySelector("#submission-list");
const submissionFilter = document.querySelector("#submission-status-filter");
const reviewForm = document.querySelector("#review-form");
const reviewRows = document.querySelector("#admin-review-rows");
const reviewPreview = document.querySelector("#review-screenshot-preview");
const contactSettingsForm = document.querySelector("#contact-settings-form");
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
let currentSubmissions = [];
let currentReviews = [];
let currentAnalytics = [];
let currentImages = [];
let originalImages = [];
let isSaving = false;
let isReviewSaving = false;
let reviewPreviewObjectUrl = null;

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

async function notifySubscribersOfListing(listingId) {
	const { data: { session }, error: sessionError } = await client.auth.getSession();
	if (sessionError) throw sessionError;
	if (!session?.access_token) throw new Error("Admin session is missing. Sign in again before sending notifications.");
	const response = await fetch("./api/push", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${session.access_token}`
		},
		body: JSON.stringify({ action: "notify-listing", listingId })
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.error || "Push notification could not be sent.");
	return result;
}

function setStatus(message, kind = "") {
	statusMessage.textContent = message;
	statusMessage.dataset.kind = kind;
}

function formatAdminPrice(value) {
	return `₦${Number(value).toLocaleString("en-NG")}`;
}

function showLogin(message = "") {
	workspace.hidden = true;
	inboxes.hidden = true;
	statsPanel.hidden = true;
	moderationPanel.hidden = true;
	analyticsPanel.hidden = true;
	loginPanel.hidden = false;
	signoutButton.hidden = true;
	if (message) setStatus(message);
}

function showWorkspace() {
	loginPanel.hidden = true;
	workspace.hidden = false;
	inboxes.hidden = false;
	statsPanel.hidden = false;
	moderationPanel.hidden = false;
	analyticsPanel.hidden = false;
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
	const auxiliaryLoads = await Promise.all([
		loadInbox(),
		loadMarketplaceStats(),
		loadAdminAnalytics(),
		loadContactSettings(),
		loadSubmissions(),
		loadAdminReviews()
	]);
	if (auxiliaryLoads.every(Boolean)) setStatus(`${currentListings.length} listing${currentListings.length === 1 ? "" : "s"} loaded.`, "success");
}

async function loadMarketplaceStats() {
	const { data, error } = await client.from("marketplace_stats").select("completed_deals, buyer_rating, buyer_rating_count").eq("id", "main").maybeSingle();
	if (error) {
		setStatus(`Could not load marketplace figures: ${error.message}`, "error");
		return false;
	}
	statsForm.elements.completed_deals.value = data?.completed_deals ?? "";
	statsForm.elements.buyer_rating.value = data?.buyer_rating ?? "";
	statsForm.elements.buyer_rating_count.value = data?.buyer_rating_count ?? 0;
	return true;
}

async function loadContactSettings() {
	const { data, error } = await client.from("marketplace_settings")
		.select("contact_target, owner_whatsapp_number")
		.eq("id", "main")
		.maybeSingle();
	if (error) {
		setStatus(`Could not load WhatsApp settings: ${error.message}`, "error");
		return false;
	}
	contactSettingsForm.elements.contact_target.value = data?.contact_target || "seller";
	contactSettingsForm.elements.owner_whatsapp_number.value = data?.owner_whatsapp_number || "2348119825949";
	return true;
}

function renderSubmissions() {
	const counts = {
		pending: currentSubmissions.filter((submission) => submission.status === "pending").length,
		approved: currentSubmissions.filter((submission) => submission.status === "approved").length,
		rejected: currentSubmissions.filter((submission) => submission.status === "rejected").length
	};
	document.querySelector("#submission-pending-count").textContent = counts.pending;
	document.querySelector("#submission-approved-count").textContent = counts.approved;
	document.querySelector("#submission-rejected-count").textContent = counts.rejected;
	const selectedStatus = submissionFilter.value;
	const submissions = currentSubmissions.filter((submission) => selectedStatus === "all" || submission.status === selectedStatus);
	submissionsList.innerHTML = submissions.length ? submissions.map((submission) => {
		const images = (submission.signedImages || []).map((url, index) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(url)}" alt="Submission image ${index + 1} for ${escapeHtml(submission.name)}" loading="lazy"></a>`).join("");
		const video = submission.signedVideo ? `<video controls playsinline preload="metadata" aria-label="Submitted account video for ${escapeHtml(submission.name)}" src="${escapeHtml(submission.signedVideo)}"></video>` : "";
		const editForm = submission.status === "pending" ? `<form class="submission-edit-form" data-submission-edit="${escapeHtml(submission.id)}" hidden>
			<label>Account name<input name="name" maxlength="90" value="${escapeHtml(submission.name)}" required></label>
			<label>Platform<select name="platform" required>${["Mobile", "PlayStation", "Xbox", "PC"].map((platform) => `<option ${submission.platform === platform ? "selected" : ""}>${platform}</option>`).join("")}</select></label>
			<label>Squad rating (optional)<input name="rating" type="number" min="1" max="9999" step="1" value="${submission.rating ?? ""}"></label>
			<label>Asking price (NGN)<input name="price" type="number" min="0" step="0.01" value="${escapeHtml(submission.price)}" required></label>
			<label class="admin-field-wide">Description<textarea name="description" rows="3" maxlength="500">${escapeHtml(submission.description || "")}</textarea></label>
			<div class="admin-form-actions admin-field-wide"><button class="button button-lime" type="submit">Approve with edits</button><button class="button button-dark" type="button" data-cancel-submission-edit="${escapeHtml(submission.id)}">Cancel</button></div>
		</form>` : "";
		const actions = submission.status === "pending"
			? `<button type="button" data-submission-action="approve" data-submission-id="${escapeHtml(submission.id)}">Approve</button><button type="button" data-submission-action="edit" data-submission-id="${escapeHtml(submission.id)}">Edit then approve</button><button type="button" data-submission-action="reject" data-submission-id="${escapeHtml(submission.id)}">Reject</button>`
			: "";
		const rejection = submission.rejection_reason ? `<p class="submission-rejection"><strong>Rejection reason:</strong> ${escapeHtml(submission.rejection_reason)}</p>` : "";
		return `<article class="submission-card" data-submission-id="${escapeHtml(submission.id)}">
			<div class="submission-card-heading"><div><p class="eyebrow eyebrow-dark">${escapeHtml(submission.status)}</p><h3>${escapeHtml(submission.name)}${Number(submission.duplicate_image_count) ? ` <span class="duplicate-warning">Duplicate screenshot match</span>` : ""}</h3><span>${escapeHtml(submission.platform)} · ${formatAdminPrice(submission.price)} · ${submission.rating ? `${Number(submission.rating).toLocaleString()} squad rating` : "Rating not provided"}</span>${Number(submission.duplicate_image_count) ? `<p class="duplicate-warning-copy">${Number(submission.duplicate_image_count)} screenshot${Number(submission.duplicate_image_count) === 1 ? "" : "s"} exactly match an earlier submission${submission.duplicate_of ? ` (${escapeHtml(String(submission.duplicate_of).slice(0, 8))})` : ""}. Review the seller carefully; matching files alone do not prove fraud.</p>` : ""}</div><time datetime="${escapeHtml(submission.created_at)}">${escapeHtml(new Date(submission.created_at).toLocaleString())}</time></div>
			<p>${escapeHtml(submission.description || "No description provided.")}</p>
			<div class="submission-private-contact"><strong>${escapeHtml(submission.seller_name)}</strong><a href="mailto:${escapeHtml(submission.seller_email)}">${escapeHtml(submission.seller_email)}</a><a href="https://wa.me/${escapeHtml(normalizeWhatsAppNumber(submission.seller_whatsapp))}" target="_blank" rel="noopener noreferrer">${escapeHtml(submission.seller_whatsapp)}</a></div>
			<div class="submission-media-gallery">${images}${video}</div>${rejection}
			<div class="submission-actions">${actions}<button type="button" class="danger-action" data-submission-action="delete" data-submission-id="${escapeHtml(submission.id)}">Delete</button></div>
			${editForm}
		</article>`;
	}).join("") : `<p class="admin-empty">No ${selectedStatus === "all" ? "" : `${escapeHtml(selectedStatus)} `}submissions found.</p>`;
}

async function loadSubmissions() {
	const { data, error } = await client.from("account_submissions")
		.select("id, name, platform, rating, description, price, seller_name, seller_email, seller_whatsapp, images, video_path, status, rejection_reason, created_at, listing_id, duplicate_of, duplicate_image_count")
		.in("status", ["pending", "approved", "rejected"])
		.order("created_at", { ascending: false })
		.limit(200);
	if (error) {
		setStatus(`Could not load account submissions: ${error.message}`, "error");
		return false;
	}
	currentSubmissions = data || [];
	const paths = [...new Set(currentSubmissions.flatMap((submission) => [...(submission.images || []), ...(submission.video_path ? [submission.video_path] : [])]))];
	const mediaUrls = new Map();
	if (paths.length) {
		const { data: signed, error: signedError } = await client.storage.from("submission-media").createSignedUrls(paths, 3600);
		if (signedError) {
			setStatus(`Could not load private submission media: ${signedError.message}`, "error");
			return false;
		}
		(signed || []).forEach((item) => {
			if (item.signedUrl) mediaUrls.set(item.path, item.signedUrl);
		});
		const failedMedia = (signed || []).find((item) => item.error);
		if (failedMedia) {
			setStatus(`Could not open private submission media: ${failedMedia.error.message}`, "error");
			return false;
		}
	}
	currentSubmissions = currentSubmissions.map((submission) => ({
		...submission,
		signedImages: (submission.images || []).map((path) => mediaUrls.get(path)).filter(Boolean),
		signedVideo: submission.video_path ? mediaUrls.get(submission.video_path) || "" : ""
	}));
	renderSubmissions();
	return true;
}

function renderAdminAnalytics() {
	const totalViews = currentAnalytics.reduce((total, item) => total + Number(item.view_count || 0), 0);
	const totalTaps = currentAnalytics.reduce((total, item) => total + Number(item.whatsapp_taps || 0), 0);
	document.querySelector("#analytics-total-views").textContent = totalViews.toLocaleString();
	document.querySelector("#analytics-total-taps").textContent = totalTaps.toLocaleString();
	const renderLeaders = (sortKey) => {
		const leaders = [...currentAnalytics].sort((left, right) => Number(right[sortKey] || 0) - Number(left[sortKey] || 0)).filter((item) => Number(item[sortKey] || 0) > 0).slice(0, 5);
		return leaders.length ? leaders.map((item) => {
			const listing = currentListings.find((candidate) => candidate.id === item.listing_id);
			return listing ? `<p><strong>${escapeHtml(listing.name)}</strong><span>${Number(item[sortKey]).toLocaleString()} ${sortKey === "view_count" ? "views" : "taps"}</span></p>` : "";
		}).join("") : `<p class="admin-help">No interest recorded yet.</p>`;
	};
	document.querySelector("#analytics-most-viewed").innerHTML = renderLeaders("view_count");
	document.querySelector("#analytics-most-contacted").innerHTML = renderLeaders("whatsapp_taps");
}

async function loadAdminAnalytics() {
	const { data, error } = await client.rpc("get_listing_interest_stats");
	if (error) {
		setStatus(`Could not load sales interest stats: ${error.message}`, "error");
		return false;
	}
	currentAnalytics = data || [];
	renderAdminAnalytics();
	return true;
}

function resetReviewEditor() {
	reviewForm.reset();
	reviewForm.elements.id.value = "";
	reviewForm.elements.is_visible.checked = true;
	reviewForm.elements.review_date.value = new Date().toISOString().slice(0, 10);
	if (reviewPreviewObjectUrl) URL.revokeObjectURL(reviewPreviewObjectUrl);
	reviewPreviewObjectUrl = null;
	reviewPreview.replaceChildren();
}

function renderAdminReviews() {
	document.querySelector("#admin-review-count").textContent = currentReviews.length;
	reviewRows.innerHTML = currentReviews.length ? currentReviews.map((review) => `<article class="admin-review-row">
		<div>${review.screenshot_url ? `<img src="${escapeHtml(review.screenshot_url)}" alt="Screenshot for review by ${escapeHtml(review.name)}">` : `<span class="admin-thumb-placeholder" aria-hidden="true">No image</span>`}</div>
		<div class="admin-review-row-content"><strong>${escapeHtml(review.name)}${review.rating ? ` · ${"★".repeat(Number(review.rating))}` : ""}</strong><p>${escapeHtml(review.review_text)}</p><span>${escapeHtml(review.review_date)} · ${review.is_visible ? "Visible" : "Hidden"}</span></div>
		<div class="admin-review-row-actions"><button type="button" data-review-action="edit" data-review-id="${escapeHtml(review.id)}">Edit</button><button type="button" data-review-action="toggle" data-review-id="${escapeHtml(review.id)}">${review.is_visible ? "Hide" : "Publish"}</button><button type="button" class="danger-action" data-review-action="delete" data-review-id="${escapeHtml(review.id)}">Delete</button></div>
	</article>`).join("") : `<p class="admin-empty">No buyer reviews yet.</p>`;
}

async function loadAdminReviews() {
	const { data, error } = await client.from("buyer_reviews").select("*").order("review_date", { ascending: false }).order("created_at", { ascending: false });
	if (error) {
		setStatus(`Could not load buyer reviews: ${error.message}`, "error");
		return false;
	}
	currentReviews = data || [];
	renderAdminReviews();
	resetReviewEditor();
	return true;
}

function editReview(id) {
	const review = currentReviews.find((item) => item.id === id);
	if (!review) return;
	reviewForm.elements.id.value = review.id;
	reviewForm.elements.name.value = review.name;
	reviewForm.elements.rating.value = review.rating ?? "";
	reviewForm.elements.review_text.value = review.review_text;
	reviewForm.elements.review_date.value = review.review_date;
	reviewForm.elements.is_visible.checked = Boolean(review.is_visible);
	reviewForm.elements.screenshot.value = "";
	if (reviewPreviewObjectUrl) URL.revokeObjectURL(reviewPreviewObjectUrl);
	reviewPreviewObjectUrl = null;
	reviewPreview.innerHTML = review.screenshot_url ? `<img class="admin-review-screenshot-preview" src="${escapeHtml(review.screenshot_url)}" alt="Current review screenshot">` : "";
	window.scrollTo({ top: reviewForm.getBoundingClientRect().top + window.scrollY, behavior: "smooth" });
}

async function uploadReviewScreenshot(file, id) {
	if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
		throw new Error("Choose a JPG, PNG, or WebP screenshot up to 5 MB.");
	}
	const extension = file.type.split("/")[1].replace("jpeg", "jpg");
	const path = `reviews/${id}/${crypto.randomUUID()}.${extension}`;
	const { error } = await client.storage.from("listing-images").upload(path, file, { contentType: file.type, upsert: false });
	if (error) throw error;
	return client.storage.from("listing-images").getPublicUrl(path).data.publicUrl;
}

async function approveSubmission(submission, values = null) {
	const listingId = crypto.randomUUID();
	const publicPaths = [];
	const privatePaths = [...(submission.images || []), ...(submission.video_path ? [submission.video_path] : [])];
	setStatus("Copying private media and approving submission...");
	try {
		const imageUrls = [];
		for (const [index, sourcePath] of privatePaths.entries()) {
			const extension = sourcePath.split(".").pop().replace(/[^a-z0-9]/gi, "") || "bin";
			const destinationPath = `${listingId}/${index + 1}-${crypto.randomUUID()}.${extension}`;
			const { error } = await client.storage.from("submission-media").copy(sourcePath, destinationPath, { destinationBucket: "listing-images" });
			if (error) throw error;
			publicPaths.push(destinationPath);
			imageUrls.push(client.storage.from("listing-images").getPublicUrl(destinationPath).data.publicUrl);
		}
		const name = values ? String(values.get("name")).trim() : submission.name;
		const platform = values ? String(values.get("platform")) : submission.platform;
		const ratingText = values ? String(values.get("rating") || "").trim() : String(submission.rating ?? "");
		const description = values ? String(values.get("description") || "").trim() : submission.description || "";
		const priceText = values ? String(values.get("price") || "").trim() : String(submission.price);
		if (!name || !["Mobile", "PlayStation", "Xbox", "PC"].includes(platform) || !/^\d+(?:\.\d{1,2})?$/.test(priceText)) {
			throw new Error("Enter a valid listing name, platform, and NGN price before approving.");
		}
		const rating = ratingText ? Number(ratingText) : null;
		if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 9999)) throw new Error("Enter a valid squad rating or leave it blank.");
		const { error } = await client.rpc("approve_account_submission", {
			p_submission_id: submission.id,
			p_listing: {
				id: listingId,
				name,
				platform,
				rating,
				price: Number(priceText),
				description,
				images: imageUrls,
				players: [],
				includes: [],
				questions: ["Is it still available?", "Can you share current screenshots?"],
				whatsapp_number: submission.seller_whatsapp,
				seller_name: submission.seller_name
			}
		});
		if (error) throw error;
	} catch (error) {
		if (publicPaths.length) {
			const { error: cleanupError } = await client.storage.from("listing-images").remove(publicPaths);
			if (cleanupError) setStatus(`Approval failed and copied media could not be cleaned up: ${cleanupError.message}`, "error");
		}
		throw error;
	}
	await loadListings();
	try {
		const notification = await notifySubscribersOfListing(listingId);
		setStatus(`Submission approved. Sent notifications to ${notification.sent} subscriber${notification.sent === 1 ? "" : "s"}${notification.failed ? `; ${notification.failed} delivery${notification.failed === 1 ? "" : "ies"} failed` : ""}.`, notification.failed ? "error" : "success");
	} catch (error) {
		setStatus(`Submission approved and added to the market, but push notifications failed: ${error.message}`, "error");
	}
}

async function rejectSubmission(submission) {
	const reason = window.prompt("Optional rejection reason:", submission.rejection_reason || "");
	if (reason === null) return;
	const { error } = await client.from("account_submissions").update({
		status: "rejected",
		rejection_reason: reason.trim().slice(0, 500) || null,
		reviewed_at: new Date().toISOString()
	}).eq("id", submission.id).eq("status", "pending");
	if (error) throw error;
	await loadSubmissions();
	setStatus("Submission rejected.", "success");
}

async function deleteSubmission(submission) {
	if (!window.confirm(`Delete the submission for "${submission.name}"? This cannot be undone.`)) return;
	const { error } = await client.from("account_submissions").delete().eq("id", submission.id);
	if (error) throw error;
	const paths = [...(submission.images || []), ...(submission.video_path ? [submission.video_path] : [])];
	const cleanup = paths.length ? await client.storage.from("submission-media").remove(paths) : { error: null };
	await loadSubmissions();
	setStatus(cleanup.error ? `Submission deleted, but private media cleanup failed: ${cleanup.error.message}` : "Submission deleted.", cleanup.error ? "error" : "success");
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
	listingForm.elements.status.value = listing.status;
	listingForm.elements.is_new_today.checked = Boolean(listing.is_new_today);
	listingForm.elements.is_verified.checked = Boolean(listing.is_verified);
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
submissionFilter.addEventListener("change", renderSubmissions);
submissionsList.addEventListener("click", async (event) => {
	const button = event.target.closest("[data-submission-action], [data-cancel-submission-edit]");
	if (!button || isSaving) return;
	const cancelId = button.dataset.cancelSubmissionEdit;
	if (cancelId) {
		const form = submissionsList.querySelector(`[data-submission-edit="${cancelId}"]`);
		if (form) form.hidden = true;
		return;
	}
	const submission = currentSubmissions.find((item) => item.id === button.dataset.submissionId);
	if (!submission) return;
	const action = button.dataset.submissionAction;
	if (action === "edit") {
		const form = submissionsList.querySelector(`[data-submission-edit="${submission.id}"]`);
		if (form) form.hidden = !form.hidden;
		return;
	}
	if (action === "reject" && !window.confirm(`Reject "${submission.name}"?`)) return;
	isSaving = true;
	button.disabled = true;
	try {
		if (action === "approve") await approveSubmission(submission);
		if (action === "reject") await rejectSubmission(submission);
		if (action === "delete") await deleteSubmission(submission);
	} catch (error) {
		setStatus(`Could not ${action} submission: ${error.message}`, "error");
	} finally {
		isSaving = false;
		button.disabled = false;
	}
});
submissionsList.addEventListener("submit", async (event) => {
	const form = event.target.closest("[data-submission-edit]");
	if (!form) return;
	event.preventDefault();
	if (!form.reportValidity() || isSaving) return;
	const submission = currentSubmissions.find((item) => item.id === form.dataset.submissionEdit);
	if (!submission) return;
	isSaving = true;
	const button = form.querySelector('button[type="submit"]');
	button.disabled = true;
	button.textContent = "Approving...";
	try {
		await approveSubmission(submission, new FormData(form));
	} catch (error) {
		setStatus(`Could not approve submission: ${error.message}`, "error");
	} finally {
		isSaving = false;
		button.disabled = false;
		button.textContent = "Approve with edits";
	}
});
contactSettingsForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	const values = new FormData(contactSettingsForm);
	const ownerNumber = normalizeWhatsAppNumber(values.get("owner_whatsapp_number"));
	const status = document.querySelector("#contact-settings-status");
	if (!/^[0-9]{8,15}$/.test(ownerNumber)) {
		status.textContent = "Enter a valid owner WhatsApp number.";
		return;
	}
	status.textContent = "Saving...";
	const { error } = await client.from("marketplace_settings").upsert({
		id: "main",
		contact_target: values.get("contact_target"),
		owner_whatsapp_number: ownerNumber,
		updated_at: new Date().toISOString()
	}, { onConflict: "id" });
	status.textContent = error ? `Could not save setting: ${error.message}` : "WhatsApp contact setting saved.";
	if (error) status.dataset.kind = "error";
	else {
		status.dataset.kind = "success";
		await loadContactSettings();
	}
});
document.querySelector("#review-reset-button").addEventListener("click", resetReviewEditor);
reviewForm.elements.screenshot.addEventListener("change", () => {
	const file = reviewForm.elements.screenshot.files[0];
	if (!file) return;
	if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
		setStatus("Choose a JPG, PNG, or WebP screenshot up to 5 MB.", "error");
		reviewForm.elements.screenshot.value = "";
		return;
	}
	const previewUrl = URL.createObjectURL(file);
	if (reviewPreviewObjectUrl) URL.revokeObjectURL(reviewPreviewObjectUrl);
	reviewPreviewObjectUrl = previewUrl;
	reviewPreview.innerHTML = `<img class="admin-review-screenshot-preview" src="${previewUrl}" alt="Selected review screenshot">`;
});
reviewForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (!client || isReviewSaving || !reviewForm.reportValidity()) return;
	isReviewSaving = true;
	const values = new FormData(reviewForm);
	const id = String(values.get("id") || crypto.randomUUID());
	const existing = currentReviews.find((review) => review.id === id);
	const file = reviewForm.elements.screenshot.files[0];
	let screenshotUrl = existing?.screenshot_url || null;
	let uploadedUrl = null;
	setStatus("Saving buyer review...");
	reviewForm.querySelectorAll("input, select, textarea, button").forEach((control) => { control.disabled = true; });
	try {
		if (file) {
			uploadedUrl = await uploadReviewScreenshot(file, id);
			screenshotUrl = uploadedUrl;
		}
		const review = {
			name: String(values.get("name")).trim(),
			review_text: String(values.get("review_text")).trim(),
			rating: String(values.get("rating") || "").trim() ? Number(values.get("rating")) : null,
			screenshot_url: screenshotUrl,
			review_date: values.get("review_date"),
			is_visible: values.get("is_visible") === "on",
			updated_at: new Date().toISOString()
		};
		const result = existing
			? await client.from("buyer_reviews").update(review).eq("id", id)
			: await client.from("buyer_reviews").insert({ id, ...review });
		if (result.error) throw result.error;
		let cleanupError = null;
		if (file && existing?.screenshot_url) {
			const path = publicMediaPath(existing.screenshot_url);
			if (path) {
				const cleanup = await client.storage.from("listing-images").remove([path]);
				cleanupError = cleanup.error;
			}
		}
		resetReviewEditor();
		await loadAdminReviews();
		setStatus(cleanupError ? `Review saved, but old screenshot cleanup failed: ${cleanupError.message}` : "Buyer review saved.", cleanupError ? "error" : "success");
	} catch (error) {
		if (uploadedUrl) {
			const path = publicMediaPath(uploadedUrl);
			if (path) await client.storage.from("listing-images").remove([path]);
		}
		setStatus(`Could not save buyer review: ${error.message}`, "error");
	} finally {
		isReviewSaving = false;
		reviewForm.querySelectorAll("input, select, textarea, button").forEach((control) => { control.disabled = false; });
	}
});
reviewRows.addEventListener("click", async (event) => {
	const button = event.target.closest("[data-review-action]");
	if (!button) return;
	const review = currentReviews.find((item) => item.id === button.dataset.reviewId);
	if (!review) return;
	const action = button.dataset.reviewAction;
	if (action === "edit") {
		editReview(review.id);
		return;
	}
	if (action === "delete" && !window.confirm(`Delete the review from "${review.name}"? This cannot be undone.`)) return;
	button.disabled = true;
	try {
		if (action === "toggle") {
			const { error } = await client.from("buyer_reviews").update({ is_visible: !review.is_visible, updated_at: new Date().toISOString() }).eq("id", review.id);
			if (error) throw error;
		} else if (action === "delete") {
			const { error } = await client.from("buyer_reviews").delete().eq("id", review.id);
			if (error) throw error;
			const path = publicMediaPath(review.screenshot_url || "");
			if (path) {
				const cleanup = await client.storage.from("listing-images").remove([path]);
				if (cleanup.error) throw cleanup.error;
			}
		}
		await loadAdminReviews();
		setStatus(action === "toggle" ? `Review ${review.is_visible ? "hidden" : "published"}.` : "Review deleted.", "success");
	} catch (error) {
		setStatus(`Could not ${action} buyer review: ${error.message}`, "error");
	} finally {
		button.disabled = false;
	}
});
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
	const previousListing = currentListings.find((item) => item.id === id);
	const shouldNotify = values.get("status") === "active" && previousListing?.status !== "active";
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
			status: values.get("status"),
			is_new_today: values.get("is_new_today") === "on",
			is_verified: values.get("is_verified") === "on",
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
		let notificationWarning = "";
		if (shouldNotify) {
			try {
				const notification = await notifySubscribersOfListing(id);
				if (notification.failed) notificationWarning = ` ${notification.failed} push delivery${notification.failed === 1 ? "" : "ies"} failed.`;
				else if (notification.sent) notificationWarning = ` Notified ${notification.sent} subscriber${notification.sent === 1 ? "" : "s"}.`;
			} catch (error) {
				notificationWarning = ` Push notification failed: ${error.message}`;
			}
		}
		const saveWarning = imageCleanupWarning ? "Listing saved, but old image files could not all be removed." : "Listing saved and market updated.";
		setStatus(`${saveWarning}${notificationWarning}`, imageCleanupWarning || notificationWarning.includes("failed") ? "error" : "success");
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
