import { escapeHtml } from "./escapeHtml.ts";
import { type Destination, webLink } from "./links.ts";
import { type Block, colors as c, font, table } from "./styles.ts";

export function button(
	label: string,
	url: string,
	destination: Destination,
): Block | undefined {
	const href = webLink(url, destination);
	if (!href) return;
	const action = `href="${escapeHtml(href)}" style="display:block;padding:18px 0;${font};font-size:18px;line-height:24px;color:#0D0E11;text-decoration:none;font-weight:700"`;
	return {
		text: `${label}: ${href}`,
		html: `<table ${table}><tr><td bgcolor="${c.accent}" style="background-image:linear-gradient(180deg,#FF6C34,#FF5216);border-radius:13px">
 <table ${table}><tr><td width="12%"></td><td align="center" height="60"><a class="action" ${action}>${escapeHtml(label)}</a></td><td width="12%" align="center" aria-hidden="true"><a tabindex="-1" ${action}><span style="font:21px/22px Arial">→</span></a></td></tr></table>
 </td></tr></table>`,
	};
}
