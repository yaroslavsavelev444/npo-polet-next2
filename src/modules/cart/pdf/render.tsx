import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	Document,
	Font,
	Image,
	Link,
	Page,
	renderToBuffer,
	StyleSheet,
	Text,
	View,
} from "@react-pdf/renderer";
import {
	CART_PDF_TITLE,
	type CartPdfModel,
	formatCartPdfMoney,
} from "./model.ts";

const INK = "#17222C";
const MUTED = "#496074";
const ACCENT = "#255477";
const RULE = "#D8E1E9";
const PALE = "#EEF4F8";
const MARGIN = 42;

Font.register({
	family: "Cart Inter",
	fonts: [
		{
			src: join(process.cwd(), "src/modules/cart/pdf/fonts/Inter-Regular.ttf"),
			fontWeight: 400,
		},
		{
			src: join(process.cwd(), "src/modules/cart/pdf/fonts/Inter-Bold.ttf"),
			fontWeight: 700,
		},
	],
});

const styles = StyleSheet.create({
	page: {
		paddingTop: 40,
		paddingBottom: 57,
		paddingHorizontal: MARGIN,
		fontFamily: "Cart Inter",
		fontSize: 10,
		color: INK,
		backgroundColor: "#FFFFFF",
	},
	brand: {
		flexDirection: "row",
		alignItems: "center",
		gap: 16,
		paddingBottom: 17,
		borderBottomWidth: 1,
		borderBottomColor: RULE,
	},
	logo: { width: 52, height: 39.25, objectFit: "contain" },
	contact: { flex: 1, fontSize: 9, color: MUTED, gap: 2 },
	company: { fontWeight: 700, fontSize: 11, color: INK, marginBottom: 2 },
	heading: {
		fontWeight: 700,
		fontSize: 22,
		marginTop: 22,
		marginBottom: 5,
		lineHeight: 1.16,
	},
	date: { fontSize: 9, color: MUTED, marginBottom: 17 },
	tableRow: {
		flexDirection: "row",
		alignItems: "flex-start",
		paddingVertical: 8,
		paddingHorizontal: 8,
		borderBottomWidth: 0.6,
		borderBottomColor: RULE,
	},
	tableHead: {
		backgroundColor: PALE,
		color: ACCENT,
		fontWeight: 700,
		fontSize: 8.5,
		borderBottomColor: "#B7CDDC",
		borderBottomWidth: 1,
		paddingVertical: 9,
	},
	index: { width: 26, color: MUTED },
	title: { flexGrow: 1, flexBasis: 0, paddingRight: 10 },
	url: { color: ACCENT, textDecoration: "underline" },
	qty: { width: 62, textAlign: "right", paddingRight: 8 },
	unit: { width: 99, textAlign: "right", paddingRight: 8 },
	total: { width: 106, textAlign: "right" },
	amount: { fontSize: 9, lineHeight: 1.45 },
	compactAmount: { fontSize: 7 },
	summary: {
		marginTop: 17,
		paddingTop: 12,
		borderTopColor: ACCENT,
		borderTopWidth: 1.1,
	},
	counts: { color: MUTED, fontSize: 9, marginBottom: 11 },
	line: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "flex-start",
		gap: 12,
		paddingVertical: 3,
	},
	totalLine: {
		marginTop: 6,
		backgroundColor: PALE,
		paddingVertical: 8,
		paddingHorizontal: 9,
		color: ACCENT,
		fontSize: 13,
		fontWeight: 700,
	},
	note: { marginTop: 12, color: MUTED, fontSize: 8.5 },
	footer: {
		position: "absolute",
		left: MARGIN,
		right: MARGIN,
		bottom: 38,
		color: MUTED,
		textAlign: "right",
		fontSize: 8,
	},
});

function splitLongWord(word: string) {
	const glyphs = Array.from(word);
	if (glyphs.length <= 20) return [word];
	const chunks: string[] = [];
	for (let index = 0; index < glyphs.length; index += 16) {
		chunks.push(glyphs.slice(index, index + 16).join(""));
	}
	return chunks;
}

const noHyphenation = (word: string) => [word];

function amountCell(
	amount: number,
	align: typeof styles.unit | typeof styles.total,
) {
	const text = formatCartPdfMoney(amount);
	return (
		<Text
			style={
				text.length > 17
					? [align, styles.amount, styles.compactAmount]
					: [align, styles.amount]
			}
			hyphenationCallback={noHyphenation}
		>
			{text}
		</Text>
	);
}

function moneyLine(label: string, value: string, total = false) {
	return (
		<View style={total ? [styles.line, styles.totalLine] : styles.line}>
			<Text>{label}</Text>
			<Text hyphenationCallback={noHyphenation}>{value}</Text>
		</View>
	);
}

export async function renderCartPdf(model: CartPdfModel): Promise<Buffer> {
	const logo = await readFile(
		join(process.cwd(), "public/brand/polet-logo-black.png"),
	);

	return renderToBuffer(
		<Document
			title={CART_PDF_TITLE}
			author={model.contact.name ?? undefined}
			language="ru-RU"
		>
			<Page size="A4" orientation="portrait" style={styles.page}>
				<Text
					fixed
					style={styles.footer}
					render={({ pageNumber, totalPages }) =>
						`Страница ${pageNumber} из ${totalPages}`
					}
				/>

				<View wrap={false} style={styles.brand}>
					<Image source={{ data: logo, format: "png" }} style={styles.logo} />
					<View style={styles.contact}>
						{model.contact.name && (
							<Text style={styles.company}>{model.contact.name}</Text>
						)}
						<Link src={model.contact.site} style={styles.url}>
							{new URL(model.contact.site).host}
						</Link>
						{model.contact.phone && <Text>{model.contact.phone}</Text>}
						{model.contact.email && <Text>{model.contact.email}</Text>}
					</View>
				</View>

				<View wrap={false} minPresenceAhead={45}>
					<Text style={styles.heading}>{CART_PDF_TITLE}</Text>
					<Text style={styles.date}>Сформирован {model.timestamp}</Text>
				</View>

				<View fixed style={[styles.tableRow, styles.tableHead]}>
					<Text style={styles.index}>№</Text>
					<Text style={styles.title}>Наименование</Text>
					<Text style={styles.qty}>Кол-во, шт.</Text>
					<Text style={styles.unit}>Цена за ед.</Text>
					<Text style={styles.total}>Сумма</Text>
				</View>

				{model.rows.map((row, index) => (
					<View key={index} wrap={false} style={styles.tableRow}>
						<Text style={styles.index}>{index + 1}</Text>
						<View style={styles.title}>
							<Text hyphenationCallback={splitLongWord}>
								{row.href ? (
									<Link src={row.href} style={styles.url}>
										{row.title}
									</Link>
								) : (
									row.title
								)}
							</Text>
						</View>
						<Text style={styles.qty}>{row.quantity}</Text>
						{amountCell(row.unit, styles.unit)}
						{amountCell(row.subtotal, styles.total)}
					</View>
				))}

				<View wrap={false} style={styles.summary}>
					<Text style={styles.counts}>
						Наименований: {model.lines} • Всего единиц: {model.units} шт.
					</Text>
					{moneyLine(
						"Товары до скидок",
						formatCartPdfMoney(model.beforeDiscounts),
					)}
					{model.discounts.map(({ label, amount }) => (
						<View key={label}>
							{moneyLine(label, `−${formatCartPdfMoney(amount)}`)}
						</View>
					))}
					{moneyLine("Итого за товары", formatCartPdfMoney(model.total), true)}

					{model.hasExcludedItems && (
						<Text style={styles.note}>
							В расчёт вошли только доступные для заказа позиции.
						</Text>
					)}
					<Text style={styles.note}>
						Расчёт предварительный. Цены и наличие актуальны на момент
						формирования. Стоимость доставки и промокоды на этапе оформления не
						учтены. Расчёт не резервирует товары и не является счётом на оплату
						или коммерческим предложением.
					</Text>
				</View>
			</Page>
		</Document>,
	);
}
