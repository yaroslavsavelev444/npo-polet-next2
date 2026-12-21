import type { RenderedEmail } from "../../types.ts";
import { escapeHtml } from "./escapeHtml.ts";
import { assetOrigin } from "./links.ts";
import { type Block, colors as c, font, lines, table } from "./styles.ts";

type Illustration =
	| "envelope"
	| "lock"
	| "link"
	| "cancel"
	| "shield"
	| "parcel"
	| "check"
	| "gear"
	| "plane"
	| "invoice"
	| "star"
	| "chat"
	| `staff-${"parcel" | "envelope" | "print" | "warning" | "chat" | "document" | "lock" | "clock" | "chart" | "check"}`;
type Section =
	| "Личный кабинет"
	| "Заказы"
	| "Отзывы"
	| "Отдел продаж"
	| "Обратная связь"
	| "Поддержка"
	| "Мониторинг"
	| "Корпоративная почта";
interface Message {
	subject: string;
	preview: string;
	title: string;
	intro: string;
	illustration: Illustration;
	section: Section;
	footer?: string;
	blocks?: (Block | undefined | false | null)[];
}

export function renderEmail({
	subject,
	preview,
	title,
	intro,
	illustration,
	section,
	footer,
	blocks = [],
}: Message): RenderedEmail {
	const compact = illustration.startsWith("staff-");
	const staff = compact || section === "Корпоративная почта";
	const caption =
		footer ??
		`${staff ? "Служебное" : "Автоматическое"} уведомление  ·  ${section}`;
	const assets = `${escapeHtml(assetOrigin())}/email/v1`;
	const content = blocks.filter((block): block is Block => !!block);
	const rows = content
		.map(
			(block, i) =>
				`<tr><td style="padding-top:${i === 0 ? (compact ? 40 : 36) : (block.gap ?? 18)}px;${font};color:${c.white}">${block.html}</td></tr>`,
		)
		.join("");
	return {
		subject: subject.replace(/[\r\n]+/g, " "),
		text: [title, intro, ...content.map((b) => b.text), footer]
			.filter(Boolean)
			.join("\n\n"),
		html: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
 <title>НПО Полёт</title><style>
 :root{color-scheme:dark;supported-color-schemes:dark}
 a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
 @media(min-width:521px){.otp{font-size:46px!important;letter-spacing:20px!important}}
 @media(max-width:520px){
 .body{padding:10px 5% 32px!important}h1{font-size:28px!important;line-height:33px!important}
 .intro{font-size:16px!important;line-height:23px!important}
 .panel{padding:5px 13px!important}.fact{font-size:14px!important;line-height:19px!important}
 .action{font-size:16px!important}.otp{font-size:34px!important;letter-spacing:8px!important}
 .step{font-size:10px!important;line-height:14px!important}
 }
 </style></head>
 <body style="margin:0;padding:0;background-color:${c.edge};${font}">
 <div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}</div>
 <table ${table} bgcolor="${c.edge}"><tr><td align="center">
 <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.body}" style="width:100%;max-width:600px;table-layout:fixed;color:${c.white};${font}">
 <tr><td align="center" height="79" bgcolor="${c.edge}" style="border-bottom:1px solid #292A30;color:${c.white}">
 <img src="${assets}/logo.png" width="136" height="35" alt="НПО Полёт" style="display:block;border:0;color:${c.white};background-color:${c.edge}"></td></tr>
 <tr><td style="font-size:0;line-height:0"><img src="${assets}/${illustration}.jpg" width="600" height="${compact ? 147 : 209}" alt="" style="display:block;width:100%;height:auto;aspect-ratio:auto;max-width:600px;border:0"></td></tr>
 <tr><td class="body" style="padding:6px 8% 42px">
 <table ${table}><tr><td align="center" style="${font}">
 <h1 style="margin:0;color:${c.white};font-size:${compact ? 34 : 37}px;line-height:${compact ? 41 : 44}px;letter-spacing:-1px;font-weight:650">${lines(title)}</h1></td></tr>
 <tr><td align="center" class="intro" style="padding-top:12px;${font};color:${c.muted};font-size:18px;line-height:25px">${lines(intro)}</td></tr>
 ${rows}</table></td></tr>
 <tr><td height="99" align="center" bgcolor="${c.edge}" style="border-top:1px solid #292A30;${font};font-size:16px;line-height:22px;color:${c.white};padding:0 16px">
 <strong style="font-weight:500">НПО «Полёт» &nbsp; <span style="color:${c.accent}">·</span> &nbsp; npo-polet.ru</strong>
 <div style="padding-top:10px;color:${c.muted};font-size:14px;line-height:20px">${lines(caption)}</div>
 </td></tr></table>
 <!--[if mso]></td></tr></table><![endif]-->
 </td></tr></table></body></html>`,
	};
}
