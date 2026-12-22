const themeStorageKey = "touchline-theme";
const rootElement = document.documentElement;

function readThemePreference() {
	try {
		return localStorage.getItem(themeStorageKey) === "dark" ? "dark" : "light";
	} catch (error) {
		console.error("Saved theme preference could not be read:", error);
		return "light";
	}
}

function applyTheme(theme) {
	rootElement.dataset.theme = theme;
	const button = document.querySelector("#theme-toggle");
	if (button) {
		const isDark = theme === "dark";
		button.textContent = isDark ? "Light mode" : "Dark mode";
		button.setAttribute("aria-label", `Switch to ${isDark ? "light" : "dark"} theme`);
		button.setAttribute("aria-pressed", String(isDark));
	}
	document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101812" : "#101d18");
}

applyTheme(readThemePreference());

const themeHeader = document.querySelector(".site-header");
if (themeHeader) {
	const themeButton = document.createElement("button");
	themeButton.className = "theme-toggle";
	themeButton.id = "theme-toggle";
	themeButton.type = "button";
	themeHeader.insertBefore(themeButton, document.querySelector("#install-app-button, #shortlist-open, #signout-button, .main-nav"));
	applyTheme(rootElement.dataset.theme);
	themeButton.addEventListener("click", () => {
		const nextTheme = rootElement.dataset.theme === "dark" ? "light" : "dark";
		try {
			localStorage.setItem(themeStorageKey, nextTheme);
		} catch (error) {
			console.error("Theme preference could not be saved:", error);
		}
		applyTheme(nextTheme);
	});
}
