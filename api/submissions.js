const crypto = require("node:crypto");

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
const IMAGE_LIMIT = 5 * 1024 * 1024;
const VIDEO_LIMIT = 50 * 1024 * 1024;
const PRIVATE_BUCKET = "submission-media";

function respond(res, status, body) {
	res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
	res.end(JSON.stringify(body));
}

function cleanText(value, maxLength) {
	if (typeof value !== "string") return "";
	return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

function normalizeNigerianPhone(value) {
	const digits = String(value || "").replace(/\D/g, "");
	const national = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
	return /^[789]\d{9}$/.test(national) ? `234${national}` : null;
}

function validateSubmission(body) {
	const name = cleanText(body.name, 90);
	const description = cleanText(body.description, 500);
	const sellerName = cleanText(body.seller_name, 100);
	const sellerEmail = cleanText(body.seller_email, 254).toLowerCase();
	const whatsapp = normalizeNigerianPhone(body.seller_whatsapp);
	const platform = body.platform;
	const priceText = String(body.price ?? "").trim();
	const price = Number(priceText);
	const ratingText = String(body.rating ?? "").trim();
	const rating = ratingText ? Number(ratingText) : null;
	const files = Array.isArray(body.files) ? body.files : [];

	if (body.ownership_confirmed !== true) throw new Error("Confirm that you own this account and the details are correct.");
	if (name.length < 2 || sellerName.length < 2) throw new Error("Enter an account name and your full name.");
	if (!["Mobile", "PlayStation", "Xbox", "PC"].includes(platform)) throw new Error("Choose a supported platform.");
	if (!/^\d+(?:\.\d{1,2})?$/.test(priceText) || !Number.isFinite(price) || price < 0 || price > 9999999999) {
		throw new Error("Enter a valid asking price in NGN.");
	}
	if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 9999)) throw new Error("Enter a valid squad rating.");
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail)) throw new Error("Enter a valid seller email.");
	if (!whatsapp) throw new Error("Enter a valid Nigerian WhatsApp number.");
	if (files.length < 1 || files.length > 9) throw new Error("Upload 1–8 images and no more than one video.");

	let imageCount = 0;
	let videoCount = 0;
	const cleanFiles = files.map((file) => {
		const type = String(file?.type || "");
		const size = Number(file?.size);
		const isImage = IMAGE_TYPES.has(type);
		const isVideo = VIDEO_TYPES.has(type);
		if (!Number.isSafeInteger(size) || size <= 0) throw new Error("Each file must have a valid size.");
		if (isImage) {
			imageCount += 1;
			if (size > IMAGE_LIMIT) throw new Error("Each image must be no larger than 5 MB.");
		} else if (isVideo) {
			videoCount += 1;
			if (size > VIDEO_LIMIT) throw new Error("The video must be no larger than 50 MB.");
		} else {
			throw new Error("Use JPG, PNG, WebP, MP4, or WebM files.");
		}
		if (imageCount > 8 || videoCount > 1) throw new Error("Upload 1–8 images and no more than one video.");
		return { type, size, isImage };
	});
	if (imageCount < 1) throw new Error("Upload at least one account image.");

	return {
		name,
		platform,
		rating,
		description,
		price,
		seller_name: sellerName,
		seller_email: sellerEmail,
		seller_whatsapp: whatsapp,
		cleanFiles
	};
}

function encodedPath(path) {
	return path.split("/").map(encodeURIComponent).join("/");
}

async function supabaseFetch(path, options = {}) {
	const baseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
	const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!baseUrl || !key) throw new Error("Submission service is not configured.");
	return fetch(`${baseUrl}${path}`, {
		...options,
		headers: {
			apikey: key,
			Authorization: `Bearer ${key}`,
			...(options.body ? { "Content-Type": "application/json" } : {}),
			...options.headers
		}
	});
}

async function readJson(response) {
	const text = await response.text();
	let data;
	try { data = text ? JSON.parse(text) : null; } catch { data = null; }
	if (!response.ok) throw new Error(data?.message || data?.error || `Supabase request failed (${response.status}).`);
	return data;
}

async function createSignedUpload(path) {
	const response = await supabaseFetch(`/storage/v1/object/upload/sign/${PRIVATE_BUCKET}/${encodedPath(path)}`, {
		method: "POST",
		body: JSON.stringify({ upsert: false })
	});
	const data = await readJson(response);
	const signedPath = data?.signedURL || data?.signedUrl || data?.url;
	if (!signedPath) throw new Error("Could not create a private upload URL.");
	const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, "");
	const signedUrl = /^https?:\/\//i.test(signedPath)
		? signedPath
		: `${baseUrl}/storage/v1${signedPath.startsWith("/") ? signedPath : `/${signedPath}`}`;
	const token = data.token || new URL(signedUrl).searchParams.get("token");
	if (!token) throw new Error("Supabase did not return an upload token.");
	return { path, token };
}

async function checkRateLimit(req) {
	const secret = process.env.SUBMISSION_RATE_LIMIT_SECRET;
	if (!secret) throw new Error("Submission service is not configured.");
	const forwardedFor = req.headers["x-forwarded-for"];
	const ipAddress = String(Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor || req.headers["x-real-ip"] || "").split(",")[0].trim();
	if (!ipAddress) throw new Error("Could not determine request address.");
	const ipHash = crypto.createHmac("sha256", secret).update(ipAddress).digest("hex");
	const response = await supabaseFetch("/rest/v1/rpc/consume_submission_rate_limit", {
		method: "POST",
		body: JSON.stringify({ p_ip_hash: ipHash })
	});
	return readJson(response);
}

async function createSubmission(body, req) {
	if (cleanText(body.website, 200)) return { ignored: true };
	if (!await checkRateLimit(req)) {
		const error = new Error("Too many submissions. Please try again in about an hour.");
		error.statusCode = 429;
		throw error;
	}
	const submission = validateSubmission(body);

	const id = crypto.randomUUID();
	const fileMetadata = submission.cleanFiles.map((file, index) => {
		const extension = file.type.split("/")[1].replace("jpeg", "jpg");
		return {
			path: `${id}/${index + 1}-${crypto.randomUUID()}.${extension}`,
			type: file.type,
			size: file.size,
			isImage: file.isImage
		};
	});
	const imagePaths = fileMetadata.filter((file) => file.isImage).map((file) => file.path);
	const videoPath = fileMetadata.find((file) => !file.isImage)?.path || null;

	const insertResponse = await supabaseFetch("/rest/v1/account_submissions", {
		method: "POST",
		headers: { Prefer: "return=minimal" },
		body: JSON.stringify({
			id,
			name: submission.name,
			platform: submission.platform,
			rating: submission.rating,
			description: submission.description,
			price: submission.price,
			seller_name: submission.seller_name,
			seller_email: submission.seller_email,
			seller_whatsapp: submission.seller_whatsapp,
			images: imagePaths,
			video_path: videoPath,
			media_metadata: fileMetadata,
			status: "uploading"
		})
	});
	await readJson(insertResponse);

	try {
		const uploads = [];
		for (const file of fileMetadata) uploads.push(await createSignedUpload(file.path));
		return { id, uploads };
	} catch (error) {
		await supabaseFetch(`/rest/v1/account_submissions?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
		throw error;
	}
}

async function verifyUploadedMedia(id) {
	const selectResponse = await supabaseFetch(`/rest/v1/account_submissions?id=eq.${encodeURIComponent(id)}&select=id,status,media_metadata`);
	const rows = await readJson(selectResponse);
	const submission = rows?.[0];
	if (!submission || submission.status !== "uploading" || !Array.isArray(submission.media_metadata)) {
		const error = new Error("This submission is no longer available to finish.");
		error.statusCode = 409;
		throw error;
	}
	const fingerprints = [];
	for (const file of submission.media_metadata) {
		const infoResponse = await supabaseFetch(`/storage/v1/object/info/${PRIVATE_BUCKET}/${encodedPath(file.path)}`);
		const info = await readJson(infoResponse);
		const actualSize = Number(info?.size ?? info?.metadata?.size ?? info?.metadata?.contentLength);
		const actualType = info?.mimetype || info?.metadata?.mimetype || info?.metadata?.contentType;
		const sizeLimit = file.isImage ? IMAGE_LIMIT : VIDEO_LIMIT;
		if (!Number.isFinite(actualSize) || actualSize !== Number(file.size) || actualSize > sizeLimit || actualType !== file.type) {
			const error = new Error("One or more uploads did not pass server verification.");
			error.statusCode = 400;
			throw error;
		}
		if (file.isImage) {
			const imageResponse = await supabaseFetch(`/storage/v1/object/${PRIVATE_BUCKET}/${encodedPath(file.path)}`);
			if (!imageResponse.ok) throw new Error(`Could not verify uploaded image (${imageResponse.status}).`);
			const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
			if (imageBytes.length !== Number(file.size)) throw new Error("Uploaded image size changed during verification.");
			fingerprints.push({
				path: file.path,
				sha256: crypto.createHash("sha256").update(imageBytes).digest("hex")
			});
		}
	}
	const finalizeResponse = await supabaseFetch("/rest/v1/rpc/finalize_account_submission", {
		method: "POST",
		body: JSON.stringify({ p_submission_id: id, p_fingerprints: fingerprints })
	});
	return readJson(finalizeResponse);
}

module.exports = async function handler(req, res) {
	if (req.method !== "POST") return respond(res, 405, { error: "Method not allowed." });
	if (!req.headers["content-type"]?.includes("application/json")) return respond(res, 415, { error: "Send JSON data." });
	if (Number(req.headers["content-length"] || 0) > 64 * 1024) return respond(res, 413, { error: "Request is too large." });
	try {
		const body = req.body && typeof req.body === "object" ? req.body : {};
		const result = body.action === "complete"
			? await verifyUploadedMedia(String(body.id || ""))
			: body.action === "begin"
				? await createSubmission(body, req)
				: null;
		if (!result) return respond(res, 400, { error: "Choose a valid submission action." });
		return respond(res, result.ignored ? 202 : 200, result);
	} catch (error) {
		const status = Number(error.statusCode) || (/not configured/i.test(error.message) ? 503 : 400);
		if (status >= 500) console.error("Submission API failure:", error.message);
		return respond(res, status, { error: error.message || "Could not process this submission." });
	}
};
