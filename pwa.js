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
