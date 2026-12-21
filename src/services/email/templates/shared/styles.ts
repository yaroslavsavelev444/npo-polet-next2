import { escapeHtml } from "./escapeHtml.ts";

export const colors = {
	edge: "#0D0E11",
	body: "#15161B",
	panel: "#212329",
	line: "#33363E",
	white: "#F9FAFC",
	muted: "#B3B6C0",
	accent: "#FF672E",
};
export const table = `role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="table-layout:fixed;border-spacing:0;mso-table-lspace:0pt;mso-table-rspace:0pt"`;
export const font =
	"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word";
export function lines(value: string) {
	return escapeHtml(value).replace(/\r\n?|\n/g, "<br>");
}
export interface Block {
	html: string;
	text: string;
	gap?: number;
}
export function link(label: string, href?: string) {
	return href
		? `<a href="${escapeHtml(href)}" style="color:inherit;text-decoration:none">${lines(label)}</a>`
		: lines(label);
}
