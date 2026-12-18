import {
	ArrowUpRight,
	ChevronDown,
	Download,
	Eye,
	FileText,
	History,
	TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { PAYMENT_STATUS_LABELS } from "@/modules/orders/lib/labels";
import {
	type CustomerDocument,
	type CustomerDocumentGroup,
	DOCUMENT_TYPES,
} from "../types";
import { CopyOrderNumber, DocumentCorrection } from "./DocumentCorrection";
import styles from "./Documents.module.css";

const statusLabels = {
	current: "Актуальная версия",
	review: "Данные заказа требуют уточнения",
	history: "Заменён · архивная версия",
	legacy: "Ранее прикреплён",
};

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
	dateStyle: "medium",
	timeZone: "Europe/Moscow",
});

function DocumentEntry({
	document,
	showOrder,
}: {
	document: CustomerDocument;
	showOrder: boolean;
}) {
	const Title = showOrder ? "h2" : "h3";
	const orderUrl = `/orders/${encodeURIComponent(document.orderNumber)}`;
	const link = `/api/customer/orders/${document.orderId}/documents/${document.id}`;
	const version =
		document.version === null ? "" : ` (версия ${document.version})`;
	const size =
		document.size < 1024 * 1024
			? `${Math.max(1, Math.round(document.size / 1024))} КиБ`
			: `${(document.size / (1024 * 1024)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МиБ`;
	const payment =
		PAYMENT_STATUS_LABELS[
			document.paymentStatus as keyof typeof PAYMENT_STATUS_LABELS
		] ?? "Не указан";

	return (
		<article
			id={`document-${document.id}`}
			className={styles.entry}
			data-status={document.status}
		>
			{showOrder ? (
				<span className={styles.file} aria-hidden>
					<svg
						viewBox="0 0 42 50"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinejoin="round"
					>
						<path d="M5 5a4 4 0 0 1 4-4h18l12 12v32a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />
						<path d="M27 1v10q0 2 2 2h10" />
					</svg>
					<span>{document.format}</span>
				</span>
			) : (
				<FileText className={styles.icon} size={20} aria-hidden />
			)}
			<div className={styles.entryBody}>
				<div className={styles.info}>
					<div className={styles.meta}>
						<span className={styles.kind}>{DOCUMENT_TYPES[document.type]}</span>
						<span className={styles.status}>
							{statusLabels[document.status]}
						</span>
					</div>
					<Title className={styles.title}>{document.title}</Title>
					<p className={styles.meta}>
						{document.publishedAt && (
							<time dateTime={document.publishedAt}>
								{dateFormat.format(new Date(document.publishedAt))}
							</time>
						)}
						<span>
							{showOrder ? (
								<span className="sr-only">{document.format} </span>
							) : (
								`${document.format} · `
							)}
							{size}
						</span>
						{document.version !== null && (
							<span>Версия {document.version}</span>
						)}
					</p>
					{document.payable && (
						<p className={styles.payment}>Для оплаты используйте этот счёт.</p>
					)}
					{document.status === "review" && (
						<p className={styles.payment}>
							<TriangleAlert size={16} aria-hidden /> Уточните реквизиты у
							менеджера перед оплатой.
						</p>
					)}
				</div>
				<div className={styles.orderInfo}>
					{showOrder && (
						<div className={styles.orderTools}>
							<Link
								prefetch={false}
								href={orderUrl}
								className="ym-disable-tracklink"
							>
								Заказ №{document.orderNumber}{" "}
								<ArrowUpRight size={15} aria-hidden />
							</Link>
							<CopyOrderNumber orderNumber={document.orderNumber} compact />
						</div>
					)}
					<p
						className={styles.paymentStatus}
						data-payment={document.paymentStatus}
					>
						<span className={showOrder ? "sr-only" : undefined}>
							Статус оплаты заказа:{" "}
						</span>
						{payment}
					</p>
				</div>
				<div className={styles.actions}>
					<a
						className={`${styles.download} ym-disable-tracklink`}
						href={link}
						download
					>
						<Download size={16} aria-hidden /> Скачать
					</a>
					{document.preview && (
						<a
							className={`${styles.preview} ym-disable-tracklink`}
							href={`${link}?view=1`}
							target="_blank"
							rel="noopener noreferrer"
						>
							<Eye size={16} aria-hidden /> Открыть PDF
						</a>
					)}
					<DocumentCorrection
						showOrder={showOrder}
						orderId={document.orderId}
						orderNumber={document.orderNumber}
						documentId={document.id}
						description={`${document.title}${version}`}
					/>
				</div>
			</div>
		</article>
	);
}

export function DocumentList({
	groups,
	showOrder = false,
	target,
}: {
	groups: CustomerDocumentGroup[];
	showOrder?: boolean;
	target?: string;
}) {
	return (
		<div className={styles.list} data-library={showOrder || undefined}>
			{groups.map((group) => {
				const [first, ...others] = group.documents;
				if (!first) return null;
				const head = first.status === "history" ? null : first;
				const history = head ? others : group.documents;
				return (
					<section
						className={styles.group}
						key={group.key}
						aria-label={`Версии «${first.title}»`}
					>
						{head && <DocumentEntry document={head} showOrder={showOrder} />}
						{history.length > 0 && (
							<details
								className={styles.history}
								open={
									history.some((document) => document.id === target) ||
									undefined
								}
							>
								<summary>
									<History size={15} aria-hidden />{" "}
									<span>
										{head
											? "История версий"
											: `Архив · ${DOCUMENT_TYPES[first.type]} · ${first.title}`}{" "}
										({history.length})
									</span>{" "}
									<ChevronDown size={15} aria-hidden />
								</summary>
								{history.map((document) => (
									<DocumentEntry
										key={document.id}
										document={document}
										showOrder={showOrder}
									/>
								))}
							</details>
						)}
					</section>
				);
			})}
		</div>
	);
}
