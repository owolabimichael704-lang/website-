const reviewsConfig = window.TOUCHLINE_SUPABASE_CONFIG || {};
const reviewsContainer = document.querySelector("#public-review-grid");
const reviewsStatus = document.querySelector("#reviews-status");
const reviewsClient = reviewsConfig.url && reviewsConfig.publishableKey && window.supabase?.createClient
	? window.supabase.createClient(reviewsConfig.url, reviewsConfig.publishableKey)
	: null;

function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function safeScreenshotUrl(value) {
	try {
		const url = new URL(value, window.location.href);
		return ["https:", "http:"].includes(url.protocol) ? url.href : "";
	} catch {
		return "";
	}
}

function formatReviewDate(value) {
	const date = new Date(`${value}T00:00:00`);
	return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(date);
}

function renderReviews(reviews) {
	reviewsContainer.innerHTML = reviews.length ? reviews.map((review) => {
		const screenshot = safeScreenshotUrl(review.screenshot_url || "");
		const rating = review.rating ? `<span class="public-review-rating" aria-label="${Number(review.rating)} out of 5 stars">${"★".repeat(Number(review.rating))}${"☆".repeat(5 - Number(review.rating))}</span>` : "";
		return `<article class="public-review-card">
			<div class="public-review-card-heading"><div><h2>${escapeHtml(review.name)}</h2><time datetime="${escapeHtml(review.review_date)}">${escapeHtml(formatReviewDate(review.review_date))}</time></div>${rating}</div>
			<p>${escapeHtml(review.review_text)}</p>
			${screenshot ? `<a class="review-screenshot" href="${escapeHtml(screenshot)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(screenshot)}" alt="Buyer review screenshot shared by ${escapeHtml(review.name)}" loading="lazy"><span>View review screenshot ↗</span></a>` : ""}
		</article>`;
	}).join("") : `<div class="reviews-empty"><h2>No reviews published yet.</h2><p>Check back later for buyer feedback.</p></div>`;
}

async function loadReviews() {
	if (!reviewsClient) {
		reviewsStatus.textContent = "Reviews are temporarily unavailable.";
		reviewsStatus.dataset.kind = "error";
		return;
	}
	const { data, error } = await reviewsClient.from("buyer_reviews")
		.select("id, name, review_text, rating, screenshot_url, review_date")
		.eq("is_visible", true)
		.order("review_date", { ascending: false })
		.order("created_at", { ascending: false });
	if (error) {
		reviewsStatus.textContent = "Reviews could not be loaded. Please try again later.";
		reviewsStatus.dataset.kind = "error";
		console.error("Could not load published buyer reviews:", error.message);
		return;
	}
	renderReviews(data || []);
	reviewsStatus.textContent = data?.length ? `${data.length} published review${data.length === 1 ? "" : "s"}` : "";
	reviewsStatus.hidden = !data?.length;
}

void loadReviews();
