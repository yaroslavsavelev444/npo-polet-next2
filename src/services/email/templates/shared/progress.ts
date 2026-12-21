import { type Block, colors as c, font, table } from "./styles.ts";
export function progress(current: number): Block {
	const labels = ["Принят", "Подтверждён", "Сборка", "В пути", "Доставлен"];
	const dots = labels
		.map((_, i) => {
			const side = (index: number) =>
				`<td><table ${table}><tr><td height="2" bgcolor="${index === 0 || index === labels.length ? c.body : index <= current ? c.accent : c.line}" style="font-size:0;line-height:0">&nbsp;</td></tr></table></td>`;
			return `<td width="${[16, 27, 17, 17, 23][i]}%" style="padding-top:17px"><table ${table}><tr>${side(i)}<td width="20" align="center" style="font-size:0;line-height:0"><div style="width:14px;height:14px;border-radius:50%;font:bold 11px/14px Arial;background-color:${i <= current ? c.accent : c.line};color:${c.body};${current === i ? "box-shadow:0 0 0 5px #663524,0 0 14px #c8470d" : ""}">${i < current ? "✓" : "&nbsp;"}</div></td>${side(i + 1)}</tr></table></td>`;
		})
		.join("");
	return {
		text: `Этап: ${labels[current]}`,
		html: `<table ${table}><tr>${dots}</tr><tr>${labels.map((s, i) => `<td class="step" align="center" style="padding:13px 1px 14px;${font};font-size:14px;line-height:19px;color:${i === current ? c.accent : c.muted};font-weight:${i === current ? 700 : 400}">${s}</td>`).join("")}</tr></table>`,
	};
}
