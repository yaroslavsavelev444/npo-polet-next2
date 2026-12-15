import { Download, ExternalLink, FileText } from "lucide-react";
import Link from "next/link";
import { PAYMENT_STATUS_LABELS } from "@/modules/orders/lib/labels";
import {
	type CustomerDocument,
	type CustomerDocumentGroup,
	DOCUMENT_TYPES,
} from "../types";
import { DocumentCorrection } from "./DocumentCorrection";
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
			<FileText className={styles.icon} size={20} aria-hidden />
			<div className={styles.entryBody}>
				<div className={styles.meta}>
					<span>
						{DOCUMENT_TYPES[document.type]}
						{version}
					</span>
					<span>{statusLabels[document.status]}</span>
				</div>
				<h3 className={styles.title}>{document.title}</h3>
				<p className={styles.meta}>
					{showOrder && (
						<Link
							prefetch={false}
							href={orderUrl}
							className="ym-disable-tracklink"
						>
							Заказ №{document.orderNumber}
						</Link>
					)}
					{document.publishedAt && (
						<time dateTime={document.publishedAt}>
							{dateFormat.format(new Date(document.publishedAt))}
						</time>
					)}
					<span>
						{document.format} · {size}
					</span>
				</p>
				<p className={styles.meta}>Статус оплаты заказа: {payment}</p>
				{document.payable && (
					<p className={styles.payment}>Для оплаты используйте этот счёт.</p>
				)}
				{document.status === "review" && (
					<p className={styles.payment}>
						Уточните реквизиты у менеджера перед оплатой.
					</p>
				)}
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
							className={`${styles.secondary} ym-disable-tracklink`}
							href={`${link}?view=1`}
							target="_blank"
							rel="noopener noreferrer"
						>
							<ExternalLink size={16} aria-hidden /> Открыть PDF
						</a>
					)}
					<DocumentCorrection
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
		<div className={styles.list}>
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
									{head
										? "История версий"
										: `Архив · ${DOCUMENT_TYPES[first.type]} · ${first.title}`}{" "}
									({history.length})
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
