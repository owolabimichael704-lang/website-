const installButton = document.querySelector("#install-app-button");
const installGuidance = document.querySelector("#install-guidance");
const menuButton = document.querySelector("#menu-toggle");
const mainNavigation = document.querySelector("#main-nav");
let deferredInstallPrompt = null;

const isInstalledApp = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

function updateAppMode() {
	document.body.classList.toggle("is-installed", isInstalledApp());
}

updateAppMode();
window.matchMedia("(display-mode: standalone)").addEventListener?.("change", updateAppMode);

window.addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	deferredInstallPrompt = event;
	if (installButton) installButton.textContent = "Install app";
});

installButton?.addEventListener("click", async () => {
	if (deferredInstallPrompt) {
		deferredInstallPrompt.prompt();
		const choice = await deferredInstallPrompt.userChoice;
		if (installGuidance) installGuidance.textContent = choice.outcome === "accepted" ? "Touchline Market added to your home screen." : "Install cancelled.";
		deferredInstallPrompt = null;
	} else if (installGuidance) {
		installGuidance.textContent = "Open Browser menu > Add to Home screen (or Install app).";
	}
	if (installGuidance) installGuidance.hidden = false;
});

window.addEventListener("appinstalled", () => {
	if (installButton) {
		installButton.textContent = "Installed";
		installButton.disabled = true;
	}
	if (installGuidance) {
		installGuidance.textContent = "Touchline Market is on your home screen.";
		installGuidance.hidden = false;
	}
});

const pushButton = document.createElement("button");
pushButton.className = "push-opt-in";
pushButton.type = "button";
pushButton.hidden = true;
pushButton.textContent = "Enable notifications";
pushButton.setAttribute("aria-label", "Enable new listing notifications");
document.querySelector(".site-header")?.insertBefore(pushButton, installButton || document.querySelector(".shortlist-nav"));

function decodeApplicationServerKey(encodedKey) {
	const padding = "=".repeat((4 - encodedKey.length % 4) % 4);
	const base64 = (encodedKey + padding).replace(/-/g, "+").replace(/_/g, "/");
	return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function postPushAction(action, subscription) {
	const response = await fetch("./api/push", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ action, subscription })
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.error || "Push notification request failed.");
	return result;
}

async function refreshPushButton() {
	if (!isInstalledApp() || !("PushManager" in window) || !("Notification" in window)) {
		pushButton.hidden = true;
		return;
	}
	try {
		const response = await fetch("./api/push", { cache: "no-store" });
		if (!response.ok) {
			pushButton.hidden = true;
			return;
		}
		const { publicKey } = await response.json();
		if (!publicKey) {
			pushButton.hidden = true;
			return;
		}
		const registration = await navigator.serviceWorker.ready;
		const subscription = await registration.pushManager.getSubscription();
		pushButton.hidden = false;
		pushButton.textContent = subscription ? "Notifications on" : "Enable notifications";
		pushButton.setAttribute("aria-pressed", String(Boolean(subscription)));
	} catch (error) {
		console.error("Push notification status could not be loaded:", error);
		pushButton.hidden = true;
	}
}

pushButton.addEventListener("click", async () => {
	pushButton.disabled = true;
	const previousText = pushButton.textContent;
	pushButton.textContent = "Updating...";
	try {
		const response = await fetch("./api/push", { cache: "no-store" });
		const config = await response.json();
		if (!response.ok || !config.publicKey) throw new Error(config.error || "Push notifications are not configured.");
		const registration = await navigator.serviceWorker.ready;
		const current = await registration.pushManager.getSubscription();
		if (current) {
			await postPushAction("unsubscribe", current.toJSON());
			await current.unsubscribe();
			pushButton.textContent = "Notifications off";
			pushButton.setAttribute("aria-pressed", "false");
			return;
		}
		let permission = Notification.permission;
		if (permission === "default") permission = await Notification.requestPermission();
		if (permission !== "granted") throw new Error("Allow notifications in your browser settings to receive new listing alerts.");
		const subscription = await registration.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: decodeApplicationServerKey(config.publicKey)
		});
		await postPushAction("subscribe", subscription.toJSON());
		pushButton.textContent = "Notifications on";
		pushButton.setAttribute("aria-pressed", "true");
	} catch (error) {
		pushButton.textContent = previousText;
		window.alert(error.message || "Notifications could not be enabled.");
	} finally {
		pushButton.disabled = false;
	}
});

window.matchMedia("(display-mode: standalone)").addEventListener?.("change", () => void refreshPushButton());
void refreshPushButton();

if (menuButton && mainNavigation) {
	menuButton.addEventListener("click", () => {
		const isOpen = menuButton.getAttribute("aria-expanded") === "true";
		menuButton.setAttribute("aria-expanded", String(!isOpen));
		menuButton.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
		mainNavigation.classList.toggle("is-open", !isOpen);
	});
	mainNavigation.addEventListener("click", (event) => {
		if (!event.target.closest("a")) return;
		mainNavigation.classList.remove("is-open");
		menuButton.setAttribute("aria-expanded", "false");
		menuButton.setAttribute("aria-label", "Open navigation");
	});
}

const currentPage = window.location.pathname.split("/").pop() || "index.html";
function updateBottomNavigation() {
	document.querySelectorAll(".app-bottom-nav a").forEach((link) => {
		const destination = new URL(link.href, window.location.href);
		const isSaved = destination.hash === "#saved" && window.location.hash === "#saved";
		const isCurrentPage = isSaved || (window.location.hash !== "#saved" && destination.pathname.split("/").pop() === currentPage && destination.hash !== "#saved");
		if (isCurrentPage) link.setAttribute("aria-current", "page");
		else link.removeAttribute("aria-current");
	});
}
updateBottomNavigation();
window.addEventListener("hashchange", updateBottomNavigation);

if ("serviceWorker" in navigator && window.isSecureContext) {
	navigator.serviceWorker.register("./service-worker.js").catch((error) => {
		console.error("Touchline offline support could not be registered:", error);
	});
}
