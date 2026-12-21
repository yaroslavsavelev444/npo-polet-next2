const publicSite = "https://npo-polet.ru";

function parseWeb(value: string) {
	const url = URL.parse(value);
	if (!url || url.username || url.password || /[\s\\]/.test(value)) return;
	if (
		url.protocol === "https:" ||
		(url.protocol === "http:" &&
			process.env.NODE_ENV !== "production" &&
			["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
	)
		return url;
}

// Почта менеджера не зависит от настроек общего SMTP.
export function assetOrigin() {
	const url = parseWeb(process.env.NEXT_PUBLIC_APP_URL || "");
	return url?.protocol === "https:" ? url.origin : publicSite;
}

const paths = {
	admin: /^\/admin\//,
	order: /^\/orders\//,
	product: /^\/category\/[^/]+\/products\//,
	support: /^\/contacts\/?$/,
	sessions: /^\/profile\/?$/,
	reset: /^\/auth\/password-reset\/?$/,
	consent: /^\/consents\//,
};
export type Destination = keyof typeof paths;
export function webLink(value: string, destination: Destination) {
	const url = parseWeb(value);
	const site = parseWeb(
		process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
	);
	if (!url || !paths[destination].test(url.pathname)) return;
	const admin = destination === "admin" && process.env.ADMIN_HOSTNAME;
	const origin = admin ? parseWeb(`https://${admin}`)?.origin : site?.origin;
	if (
		url.origin !== origin &&
		!(
			destination !== "admin" &&
			!process.env.NEXT_PUBLIC_APP_URL &&
			url.origin === publicSite
		)
	)
		return;
	return value;
}

export function contactLink(value: string, type: "phone" | "email") {
	if (type === "phone") {
		const number = value.replace(/[ ()-]/g, "");
		return /^\+?\d+$/.test(number) ? `tel:${number}` : undefined;
	}
	if (/^[^\s@?&#%]+@[^\s@?&#%]+$/.test(value))
		return `mailto:${encodeURIComponent(value).replace("%40", "@")}`;
}
