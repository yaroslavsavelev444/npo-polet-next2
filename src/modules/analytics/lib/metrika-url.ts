const attributionParams = [
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_id",
	"utm_content",
	"utm_term",
	"yclid",
] as const;

export function metrikaPath(pathname: string) {
	if (pathname.startsWith("/orders/")) return "/orders/detail";
	if (pathname.startsWith("/api/customer/orders/")) return "/orders/detail";
	return pathname;
}

export function getMetrikaPageUrl(
	pathname: string,
	searchParams: Pick<URLSearchParams, "get">,
): string {
	if (pathname.startsWith("/orders/") || pathname === "/profile/documents")
		return metrikaPath(pathname);
	const attribution = new URLSearchParams();
	for (const name of attributionParams) {
		const value = searchParams.get(name);
		if (value) attribution.set(name, value);
	}
	const query = attribution.toString();
	return query ? `${pathname}?${query}` : pathname;
}
