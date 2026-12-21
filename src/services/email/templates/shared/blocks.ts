import { contactLink, webLink } from "./links.ts";
import { type Block, colors as c, font, lines, link, table } from "./styles.ts";

export type Fact = [
	label: string,
	value: string,
	kind?: "accent" | "phone" | "email" | { product: string },
];
export function facts(rows: Fact[], compact = false): Block {
	const html = rows
		.map(([label, value, kind], index) => {
			const href =
				typeof kind === "object"
					? webLink(kind.product, "product")
					: kind && kind !== "accent"
						? contactLink(value, kind)
						: undefined;
			const style = `${font};font-size:16px;line-height:22px;padding:${compact ? 9 : 11}px 0;${index ? `border-top:1px solid ${c.line}` : ""}`;
			return `<tr><td width="41%" class="fact" style="${style};color:${c.muted}">${lines(label)}</td>
 <td align="right" class="fact" style="${style};padding-left:6px;font-weight:600;color:${kind === "accent" ? c.accent : c.white};${kind === "accent" ? "font-size:20px" : ""}">${link(value, href)}</td></tr>`;
		})
		.join("");
	return {
		html: `<table ${table}><tr><td bgcolor="${c.panel}" class="panel" style="padding:7px 21px;border-radius:16px;border:1px solid ${c.line}"><table ${table}>${html}</table></td></tr></table>`,
		text: rows
			.map(([label, value, kind]) =>
				[
					`${label}: ${value}`,
					typeof kind === "object" ? webLink(kind.product, "product") : null,
				]
					.filter(Boolean)
					.join(" — "),
			)
			.join("\n"),
	};
}

export function note(
	text?: string | null,
	technical = false,
): Block | undefined {
	if (!text?.trim()) return;
	return {
		text,
		html: `<table ${table}><tr><td bgcolor="#202126" style="padding:16px 0;border-radius:14px"><table ${table}><tr><td style="border-left:3px solid ${c.accent};padding:0 18px 0 20px;${font};color:${c.white};font-size:16px;line-height:23px;${technical ? "white-space:pre-wrap;font:13px/20px Menlo,Consolas,monospace;word-break:break-all" : ""}">${lines(text)}</td></tr></table></td></tr></table>`,
	};
}
export function caption(text: string, document?: string): Block {
	const href = document && webLink(document, "consent");
	return {
		gap: 21,
		text: href ? `${text} Редакция документа: ${href}` : text,
		html: `<div style="text-align:center;${font};color:${c.muted};font-size:15px;line-height:21px">${lines(text)}${href ? ` &nbsp;·&nbsp; ${link("Редакция документа ↗", href)}` : ""}</div>`,
	};
}
export function signature(name: string, email: string): Block {
	const label = `${name}  ·  Менеджер НПО «Полёт»`;
	return {
		text: `${label}\n${email}`,
		gap: 21,
		html: `<div style="text-align:center;${font};color:${c.muted};font-size:15px;line-height:21px">${lines(label)}<br>${link(email, contactLink(email, "email"))}</div>`,
	};
}
export function attachment(name: string) {
	return facts([["Вложение", name]]);
}
export function code(value: string, minutes: number): Block {
	const expiry = `Код действует ${minutes} минут`;
	return {
		text: `${value}\n${expiry}`,
		html: `<table ${table}><tr><td align="center" bgcolor="${c.panel}" style="padding:17px 0;border-radius:16px;border:1px solid ${c.line}">
 <div class="otp" style="font:600 34px/58px Menlo,Consolas,monospace;letter-spacing:8px;padding-left:14px;white-space:nowrap;color:${c.white}">${lines(value)}</div>
 <div style="padding-top:7px;${font};font-weight:600;font-size:16px;line-height:24px;color:${c.accent}">◷ &nbsp; ${lines(expiry)}</div></td></tr></table>`,
	};
}
