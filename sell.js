const sellConfig = window.TOUCHLINE_SUPABASE_CONFIG || {};
const sellForm = document.querySelector("#sell-form");
const imageInput = document.querySelector("#sell-images");
const videoInput = document.querySelector("#sell-video");
const previewGrid = document.querySelector("#image-previews");
const submitButton = document.querySelector("#sell-submit");
const statusMessage = document.querySelector("#sell-status");
const progressPanel = document.querySelector("#upload-progress");
const progressBar = document.querySelector("#upload-progress-bar");
const progressText = document.querySelector("#upload-progress-text");
const progressValue = document.querySelector("#upload-progress-value");
const successPanel = document.querySelector("#sell-success");
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_SOURCE_IMAGE_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/webm"]);
let previewUrls = [];

function setStatus(message, kind = "") {
	statusMessage.textContent = message;
	statusMessage.dataset.kind = kind;
}

function getFileType(file, supportedTypes) {
	if (supportedTypes.has(file.type)) return file.type;
	const extension = file.name.split(".").pop().toLowerCase();
	const extensionTypes = {
		jpg: "image/jpeg",
		jpeg: "image/jpeg",
		png: "image/png",
		webp: "image/webp",
		mp4: "video/mp4",
		webm: "video/webm"
	};
	const inferred = extensionTypes[extension];
	return !file.type && supportedTypes.has(inferred) ? inferred : null;
}

function clearPreviews() {
	previewUrls.forEach((url) => URL.revokeObjectURL(url));
	previewUrls = [];
	previewGrid.replaceChildren();
}

function renderImagePreviews() {
	clearPreviews();
	Array.from(imageInput.files).forEach((file, index) => {
		const url = URL.createObjectURL(file);
		previewUrls.push(url);
		const figure = document.createElement("figure");
		const image = document.createElement("img");
		const caption = document.createElement("figcaption");
		image.src = url;
		image.alt = `Selected account image ${index + 1}`;
		caption.textContent = `Image ${index + 1}`;
		figure.append(image, caption);
		previewGrid.append(figure);
	});
}

function validateSelectedFiles() {
	const images = Array.from(imageInput.files);
	if (images.length < 1 || images.length > 8) throw new Error("Choose between 1 and 8 account images.");
	for (const image of images) {
		if (!getFileType(image, imageTypes)) throw new Error("Images must be JPG, PNG, or WebP.");
		if (image.size > MAX_SOURCE_IMAGE_SIZE) throw new Error("Each original image must be 25 MB or smaller before compression.");
	}
	const videos = Array.from(videoInput.files);
	if (videos.length > 1) throw new Error("Choose no more than one video.");
	for (const video of videos) {
		if (!getFileType(video, videoTypes)) throw new Error("The video must be MP4 or WebM.");
		if (video.size > MAX_VIDEO_SIZE) throw new Error("The video must be 50 MB or smaller.");
	}
}

async function compressImage(file) {
	const declaredType = getFileType(file, imageTypes);
	if (file.size <= 1024 * 1024) return file.type ? file : new File([file], file.name, { type: declaredType, lastModified: file.lastModified });
	if (!window.createImageBitmap) throw new Error("This browser cannot resize images. Choose an image under 1 MB.");
	const bitmap = await createImageBitmap(file);
	try {
		const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Could not prepare an image for upload.");
		context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		for (const quality of [0.84, 0.72, 0.6]) {
			const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
			if (blob && blob.size <= MAX_IMAGE_SIZE) return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp", lastModified: Date.now() });
		}
		throw new Error(`${file.name} could not be compressed below 5 MB. Choose a smaller image.`);
	} finally {
		bitmap.close();
	}
}

function nigerianWhatsApp(value) {
	const digits = String(value).replace(/\D/g, "");
	const national = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
	return /^[789]\d{9}$/.test(national) ? `234${national}` : null;
}

function showProgress(percent, message) {
	const bounded = Math.max(0, Math.min(100, Math.round(percent)));
	progressPanel.hidden = false;
	progressBar.value = bounded;
	progressBar.setAttribute("aria-valuenow", String(bounded));
	progressValue.textContent = `${bounded}%`;
	progressText.textContent = message;
}

async function requestApi(body) {
	const response = await fetch("./api/submissions", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body)
	});
	let result;
	try { result = await response.json(); } catch { result = {}; }
	if (!response.ok) throw new Error(result.error || "The submission service could not be reached.");
	return result;
}

function uploadFile(path, token, file, onProgress) {
	const baseUrl = String(sellConfig.url || "").replace(/\/+$/, "");
	const encoded = path.split("/").map(encodeURIComponent).join("/");
	const url = new URL(`${baseUrl}/storage/v1/object/upload/sign/submission-media/${encoded}`);
	url.searchParams.set("token", token);
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open("POST", url.href);
		request.setRequestHeader("Content-Type", file.type);
		request.setRequestHeader("x-upsert", "false");
		request.upload.addEventListener("progress", (event) => {
			if (event.lengthComputable) onProgress(event.loaded);
		});
		request.addEventListener("load", () => {
			if (request.status >= 200 && request.status < 300) resolve();
			else {
				let message = "A media upload failed. Please try again.";
				try { message = JSON.parse(request.responseText).message || message; } catch {}
				reject(new Error(message));
			}
		});
		request.addEventListener("error", () => reject(new Error("A media upload failed because of a network error.")));
		request.addEventListener("abort", () => reject(new Error("The media upload was cancelled.")));
		request.send(file);
	});
}

function revealSuccess() {
	sellForm.hidden = true;
	successPanel.hidden = false;
	successPanel.focus();
}

imageInput.addEventListener("change", () => {
	renderImagePreviews();
	try {
		validateSelectedFiles();
		setStatus("");
	} catch (error) {
		setStatus(error.message, "error");
	}
});
videoInput.addEventListener("change", () => {
	try {
		validateSelectedFiles();
		setStatus("");
	} catch (error) {
		setStatus(error.message, "error");
	}
});

sellForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (submitButton.disabled) return;
	setStatus("");
	try {
		if (!sellForm.reportValidity()) return;
		validateSelectedFiles();
		if (!sellConfig.url || !/^https:\/\//i.test(sellConfig.url)) throw new Error("The marketplace submission service is not configured.");
		const values = new FormData(sellForm);
		const whatsapp = nigerianWhatsApp(values.get("seller_whatsapp"));
		if (!whatsapp) throw new Error("Enter a valid Nigerian WhatsApp number, such as 0811 234 5678.");
		const sourceImages = Array.from(imageInput.files);
		const videoFiles = Array.from(videoInput.files);
		submitButton.disabled = true;
		submitButton.textContent = "Preparing your account...";
		setStatus("Checking details and preparing private uploads...");
		showProgress(0, "Compressing images");

		const files = [];
		for (const image of sourceImages) {
			const compressed = await compressImage(image);
			if (!imageTypes.has(compressed.type) || compressed.size > MAX_IMAGE_SIZE) throw new Error("Each image must be JPG, PNG, or WebP and no larger than 5 MB after compression.");
			files.push(compressed);
		}
		files.push(...videoFiles.map((file) => file.type ? file : new File([file], file.name, { type: getFileType(file, videoTypes), lastModified: file.lastModified })));
		const metadata = files.map((file) => ({ type: file.type, size: file.size }));
		const upload = await requestApi({
			action: "begin",
			name: values.get("name"),
			platform: values.get("platform"),
			rating: values.get("rating"),
			description: values.get("description"),
			price: values.get("price"),
			seller_name: values.get("seller_name"),
			seller_email: values.get("seller_email"),
			seller_whatsapp: whatsapp,
			ownership_confirmed: values.get("ownership_confirmed") === "on",
			website: values.get("website"),
			files: metadata
		});
		if (upload.ignored) {
			revealSuccess();
			return;
		}
		if (!Array.isArray(upload.uploads) || upload.uploads.length !== files.length) throw new Error("The upload service returned an incomplete upload request.");

		const totalBytes = files.reduce((total, file) => total + file.size, 0);
		let completedBytes = 0;
		for (let index = 0; index < files.length; index += 1) {
			const file = files[index];
			const uploadTarget = upload.uploads[index];
			submitButton.textContent = "Uploading...";
			await uploadFile(uploadTarget.path, uploadTarget.token, file, (loaded) => {
				showProgress(((completedBytes + loaded) / totalBytes) * 100, `Uploading file ${index + 1} of ${files.length}`);
			});
			completedBytes += file.size;
			showProgress((completedBytes / totalBytes) * 100, `Uploaded file ${index + 1} of ${files.length}`);
		}
		showProgress(100, "Verifying uploads");
		await requestApi({ action: "complete", id: upload.id });
		revealSuccess();
	} catch (error) {
		setStatus(error.message || "We couldn't submit your account. Please try again.", "error");
		submitButton.disabled = false;
		submitButton.innerHTML = 'Submit account <span aria-hidden="true">↗</span>';
		progressPanel.hidden = true;
	} finally {
		if (submitButton.disabled) submitButton.textContent = "Submitted";
	}
});
