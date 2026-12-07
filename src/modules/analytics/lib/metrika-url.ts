const attributionParams = [
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_id",
	"utm_content",
	"utm_term",
	"yclid",
] as const;

export function getMetrikaPageUrl(
	pathname: string,
	searchParams: Pick<URLSearchParams, "get">,
): string {
	const attribution = new URLSearchParams();
	for (const name of attributionParams) {
		const value = searchParams.get(name);
		if (value) attribution.set(name, value);
	}
	const query = attribution.toString();
	return query ? `${pathname}?${query}` : pathname;
}
