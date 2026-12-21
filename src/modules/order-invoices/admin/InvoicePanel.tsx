"use client";

import { Button, useConfig } from "@payloadcms/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	INVOICE_ACCEPT,
	INVOICE_COMMENT_LIMIT,
	INVOICE_MAX_BYTES,
} from "../constants";
import type { InvoicePaymentUpdate } from "../server/invoices";
import {
	archiveOrderInvoice,
	attachOrderInvoice,
	dispatchOrderInvoice,
	loadOrderInvoices,
	removeOrderInvoice,
	updateDocumentPublication,
} from "./actions";
import { ClosingDocumentsPanel } from "./ClosingDocumentsPanel";
import styles from "./invoice-admin.module.css";
import { formatOrderDate } from "./overview";

type InvoiceData = Extract<
	Awaited<ReturnType<typeof loadOrderInvoices>>,
	{ ok: true }
>["value"];
type Invoice = InvoiceData["files"][number];
type Attempt = Invoice["attempts"][number];
type Feedback = { message: string; error: boolean };

const publicationLabels = {
	draft: "Черновик для кабинета",
	current: "Опубликован · актуальная версия",
	history: "Опубликован в истории · заменён",
	revoked: "Доступ покупателя отозван",
	review: "Требуется проверка владельца или данных перед новой публикацией",
	"needs-review": "В кабинете · данные заказа требуют уточнения",
} as const;

const smtpLabels = {
	sending: "Письмо отправляется",
	accepted: "Письмо принято SMTP-сервером",
	failed: "Письмо отклонено",
	unknown: "Результат отправки неизвестен",
};
const imapLabels = {
	pending: "Копия ожидает сохранения в «Отправленных»",
	saving: "Копия сохраняется в «Отправленных»",
	saved: "Копия есть в «Отправленных»",
	failed: "Копию в «Отправленных» не удалось подтвердить",
};

function historyLabel(attempt: Attempt) {
	if (attempt.smtp_status === "accepted" && !attempt.sent_at) {
		return `Подтверждено через «Отправленные» · попытка начата ${formatOrderDate(attempt.created_at)}`;
	}
	return `${formatOrderDate(attempt.sent_at ?? attempt.created_at)} · ${smtpLabels[attempt.smtp_status]}`;
}

export function InvoicePanel({
	orderId,
	version,
	modified,
	readOnly,
	legacyInvoiceName,
	onPaymentUpdate,
	onEdit,
}: {
	orderId: number;
	version: unknown;
	modified: boolean;
	readOnly: boolean;
	legacyInvoiceName: string | null;
	onPaymentUpdate: (update: InvoicePaymentUpdate) => void;
	onEdit: () => void;
}) {
	const [data, setData] = useState<InvoiceData | null>(null);
	const [busy, setBusy] = useState(false);
	const [file, setFile] = useState<{ file: File; id: string } | null>(null);
	const [feedback, setFeedback] = useState<Feedback | null>(null);
	const [confirmation, setConfirmation] = useState<{
		id: string;
		invoice: Invoice;
		recipient: string;
		sender: string;
		revision: string;
		snapshot: string;
	} | null>(null);
	const [comment, setComment] = useState("");
	const [staleConfirmed, setStaleConfirmed] = useState(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const request = useRef(0);
	const running = useRef(false);
	const { config } = useConfig();
	const refresh = useCallback(async () => {
		const call = ++request.current;
		try {
			const result = await loadOrderInvoices(orderId);
			if (call !== request.current) return;
			if (result.ok) setData(result.value);
			else setFeedback({ error: true, message: result.message });
		} catch {
			if (call === request.current)
				setFeedback({
					error: true,
					message: "Не удалось загрузить счета. Обновите список.",
				});
		}
	}, [orderId]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: перечитать счета после сохранения заказа
	useEffect(() => {
		void refresh();
		return () => {
			request.current += 1;
		};
	}, [refresh, version]);

	const ongoing = data?.files.some((invoice) =>
		invoice.attempts.some(
			(attempt) =>
				attempt.smtp_status === "sending" ||
				attempt.imap_status === "saving" ||
				(attempt.imap_status === "pending" &&
					Date.now() - Date.parse(attempt.sent_at ?? attempt.created_at ?? "") <
						60_000),
		),
	);
	useEffect(() => {
		if (!ongoing) return;
		const timer = setInterval(() => {
			void refresh();
		}, 5000);
		return () => clearInterval(timer);
	}, [ongoing, refresh]);

	useEffect(() => {
		if (confirmation && !dialog.current?.open) dialog.current?.showModal();
	}, [confirmation]);

	const run = async (operation: () => Promise<Feedback>) => {
		if (running.current || readOnly) return;
		running.current = true;
		setBusy(true);
		setFeedback(null);
		try {
			setFeedback(await operation());
		} catch {
			setFeedback({
				error: true,
				message:
					"Связь с сервером прервалась. Проверьте обновлённый список и историю.",
			});
		} finally {
			await refresh();
			running.current = false;
			setBusy(false);
		}
	};

	const upload = () => {
		if (!file) return;
		void run(async () => {
			const form = new FormData();
			form.set("file", file.file);
			form.set("uploadId", file.id);
			const result = await attachOrderInvoice(orderId, form);
			if (!result.ok) return { error: true, message: result.message };
			setFile(null);
			if (input.current) input.current.value = "";
			return { error: false, message: "Счёт прикреплён." };
		});
	};

	const openSend = (invoice: Invoice) => {
		if (
			readOnly ||
			!data?.recipient ||
			!data.sender ||
			!data.canSend ||
			invoice.superseded ||
			!["current", "draft", "needs-review"].includes(invoice.publication) ||
			modified
		)
			return;
		setConfirmation({
			id: crypto.randomUUID(),
			invoice,
			recipient: data.recipient,
			sender: data.sender.email,
			revision: data.sender.revision,
			snapshot: data.orderSnapshot,
		});
		setComment("");
		setStaleConfirmed(false);
	};

	const send = () => {
		if (!confirmation || modified || readOnly) return;
		void run(async () => {
			const result = await dispatchOrderInvoice(orderId, {
				id: confirmation.id,
				fileId: confirmation.invoice.id,
				recipient: confirmation.recipient,
				sender: confirmation.sender,
				revision: confirmation.revision,
				snapshot: confirmation.snapshot,
				latestAttempt: confirmation.invoice.attempts[0]?.id ?? null,
				staleConfirmed,
				comment,
			});
			if (result.ok && result.value.paymentUpdate)
				onPaymentUpdate(result.value.paymentUpdate);
			dialog.current?.close();
			if (!result.ok) return { error: true, message: result.message };
			return {
				error:
					result.value.status === "failed" || result.value.status === "unknown",
				message: smtpLabels[result.value.status] + ".",
			};
		});
	};

	const remove = (invoice: Invoice) => {
		if (readOnly || !window.confirm(`Удалить счёт «${invoice.name}»?`)) return;
		void run(async () => {
			const result = await removeOrderInvoice(orderId, invoice.id);
			return result.ok
				? { error: false, message: "Файл удалён." }
				: { error: true, message: result.message };
		});
	};

	const archive = (attempt: Attempt) => {
		void run(async () => {
			const recovery = attempt.smtp_status === "unknown";
			const result = await archiveOrderInvoice(orderId, attempt.id, recovery);
			if (result.ok && result.value.paymentUpdate)
				onPaymentUpdate(result.value.paymentUpdate);
			return result.ok
				? {
						error: false,
						message: result.value.message ?? "Результат отражён в истории.",
					}
				: { error: true, message: result.message };
		});
	};

	return (
		<section className={styles.section} aria-labelledby="invoice-heading">
			<div className={styles.heading}>
				<h2 id="invoice-heading">Счета и документы</h2>
				<button
					type="button"
					className={styles.textButton}
					disabled={busy}
					onClick={() => void refresh()}
				>
					Обновить
				</button>
			</div>
			{readOnly && (
				<p className={styles.notice}>
					Счета доступны только для просмотра и скачивания.
				</p>
			)}
			{legacyInvoiceName && (
				<p className={styles.notice}>
					В заказе есть ранее прикреплённый файл «{legacyInvoiceName}».{" "}
					{data &&
						!data.documents.some((file) => file.kind === "legacy") &&
						"Файл ожидает переноса или проверки владельца. "}
					<button type="button" className={styles.textButton} onClick={onEdit}>
						Открыть связь с файлом в редактировании
					</button>
				</p>
			)}
			<div className={styles.upload}>
				<label htmlFor="invoice-file">Файл счёта</label>
				<div className={styles.controls}>
					<input
						ref={input}
						id="invoice-file"
						type="file"
						accept={INVOICE_ACCEPT}
						disabled={busy || readOnly}
						onChange={(event) => {
							const next = event.target.files?.[0] ?? null;
							if (next && (next.size < 1 || next.size > INVOICE_MAX_BYTES)) {
								event.target.value = "";
								setFile(null);
								setFeedback({
									error: true,
									message: "Файл должен быть непустым и не больше 10 МиБ.",
								});
							} else {
								setFeedback(null);
								setFile(next ? { file: next, id: crypto.randomUUID() } : null);
							}
						}}
					/>
					<Button
						type="button"
						buttonStyle="secondary"
						size="small"
						disabled={!file || busy || readOnly}
						onClick={upload}
					>
						Прикрепить
					</Button>
				</div>
				<small>PDF, XLS, XLSX, DOCX · до 10 МиБ</small>
			</div>
			<div
				className={styles.feedback}
				role={feedback?.error ? "alert" : "status"}
			>
				{feedback?.message ?? (busy ? "Операция выполняется…" : "")}
			</div>
			{!data && !feedback?.error && !busy && (
				<p role="status">Загружаем счета…</p>
			)}
			{data?.files.length === 0 && <p>Счета пока не прикреплены.</p>}
			{data && !data.recipient && (
				<p className={styles.notice}>
					Для отправки нужен корректный email в заказе.
				</p>
			)}
			{data?.shippingPending && (
				<p className={styles.notice}>
					Перед отправкой счёта подтвердите стоимость доставки СДЭК.
				</p>
			)}
			{data && !data.shippingPending && data.recipient && !data.canSend && (
				<p className={styles.notice}>
					Для отправки подключите и проверьте корпоративную почту.{" "}
					{data.canConfigure ? (
						<a
							href={`${config.routes.admin}/collections/admins/${data.actorId}`}
						>
							Открыть настройки почты
						</a>
					) : (
						"Обратитесь к суперадминистратору."
					)}
				</p>
			)}
			{data?.files.map((invoice) => {
				const latest = invoice.attempts[0];
				const inUse =
					invoice.deleted ||
					invoice.attempts.some((attempt) => attempt.smtp_status !== "failed");
				const format = invoice.name.split(".").pop()?.toUpperCase();
				const size = new Intl.NumberFormat("ru-RU", {
					style: "unit",
					unit: "kilobyte",
					maximumFractionDigits: 1,
				}).format(invoice.size / 1024);
				return (
					<article key={invoice.id} className={styles.invoice}>
						<div className={styles.heading}>
							<h3>{invoice.name}</h3>
							{!invoice.deleted && (
								<a
									href={`${config.routes.api}/orders/${orderId}/invoices/${invoice.id}`}
									download
								>
									Скачать
								</a>
							)}
						</div>
						<p className={styles.meta}>
							{format} · {size} · {formatOrderDate(invoice.uploaded_at)} ·{" "}
							{invoice.uploader_name}
						</p>
						<p>
							{invoice.deleted
								? "Файл удалён"
								: latest
									? smtpLabels[latest.smtp_status]
									: "Загружен"}
						</p>
						{!invoice.deleted && (
							<p>
								{invoice.superseded && invoice.publication === "draft"
									? "Черновик · есть более новый счёт"
									: publicationLabels[invoice.publication]}
							</p>
						)}
						{invoice.revokedAt && (
							<p className={styles.meta}>
								{formatOrderDate(invoice.revokedAt)} · сотрудник №
								{invoice.revoked_by}
							</p>
						)}
						{invoice.stale && (
							<p className={styles.notice}>
								Заказ изменился после загрузки. Сверьте счёт с текущими данными.
							</p>
						)}
						<div className={styles.controls}>
							<Button
								type="button"
								size="small"
								buttonStyle="secondary"
								disabled={
									readOnly ||
									invoice.deleted ||
									invoice.superseded ||
									!["current", "draft", "needs-review"].includes(
										invoice.publication,
									) ||
									!data.canSend ||
									busy ||
									modified ||
									latest?.smtp_status === "sending" ||
									latest?.smtp_status === "unknown"
								}
								onClick={() => openSend(invoice)}
							>
								{latest?.smtp_status === "accepted"
									? "Отправить повторно"
									: "Отправить счёт"}
							</Button>
							{!invoice.deleted &&
								!["draft", "revoked"].includes(invoice.publication) &&
								invoice.attempts.some(
									(attempt) => attempt.smtp_status === "accepted",
								) && (
									<button
										type="button"
										className={styles.textButton}
										disabled={busy || readOnly}
										onClick={() => {
											if (
												!window.confirm(
													"Отозвать доступ покупателя к этой версии счёта?",
												)
											)
												return;
											void run(async () => {
												const result = await updateDocumentPublication(
													orderId,
													invoice.id,
													"revoke",
												);
												return result.ok
													? { error: false, message: "Версия отозвана." }
													: { error: true, message: result.message };
											});
										}}
									>
										Отозвать публикацию
									</button>
								)}
							{!inUse && (
								<button
									type="button"
									className={styles.textButton}
									disabled={busy || readOnly}
									onClick={() => remove(invoice)}
								>
									Удалить файл
								</button>
							)}
						</div>
						{invoice.attempts.length > 0 && (
							<details className={styles.history}>
								<summary>История отправок ({invoice.attempts.length})</summary>
								<ul>
									{invoice.attempts.map((attempt) => {
										const canArchive =
											attempt.sender_id === data.actorId &&
											((attempt.smtp_status === "accepted" &&
												attempt.imap_status !== "saved" &&
												attempt.recipient_email) ||
												attempt.smtp_status === "unknown");
										return (
											<li key={attempt.id}>
												<strong>{historyLabel(attempt)}</strong>
												<p>
													{attempt.sender_name} · {attempt.sender_email} →{" "}
													{attempt.recipient_email ?? "Адрес удалён"}
												</p>
												<p>{attempt.subject}</p>
												{attempt.comment && (
													<p className={styles.comment}>{attempt.comment}</p>
												)}
												{attempt.smtp_error && <p>{attempt.smtp_error}</p>}
												{attempt.imap_status && (
													<p>{imapLabels[attempt.imap_status]}</p>
												)}
												{attempt.imap_error && <p>{attempt.imap_error}</p>}
												<small>Message-ID {attempt.message_id}</small>
												{canArchive && (
													<div className={styles.controls}>
														<button
															type="button"
															className={styles.textButton}
															disabled={busy || readOnly}
															onClick={() => archive(attempt)}
														>
															{attempt.smtp_status === "unknown"
																? "Проверить «Отправленные»"
																: "Повторить сохранение копии"}
														</button>
													</div>
												)}
											</li>
										);
									})}
								</ul>
							</details>
						)}
					</article>
				);
			})}
			{data && (
				<ClosingDocumentsPanel
					orderId={orderId}
					files={data.documents}
					disabled={busy || readOnly || modified}
					apiRoute={config.routes.api}
					run={run}
				/>
			)}
			<dialog
				ref={dialog}
				className={styles.dialog}
				aria-labelledby="send-invoice-title"
				onClose={() => setConfirmation(null)}
				onCancel={(event) => {
					if (busy) event.preventDefault();
				}}
			>
				{confirmation && (
					<>
						<h2 id="send-invoice-title">Подтвердите отправку счёта</h2>
						<dl className={styles.confirmation}>
							<div>
								<dt>Отправитель</dt>
								<dd>{confirmation.sender}</dd>
							</div>
							<div>
								<dt>Получатель</dt>
								<dd>{confirmation.recipient}</dd>
							</div>
							<div>
								<dt>Вложение</dt>
								<dd>{confirmation.invoice.name}</dd>
							</div>
						</dl>
						<p>
							После принятия письма почтовым сервером счёт станет доступен
							владельцу заказа в личном кабинете. Новый счёт заменит
							действующий, предыдущая версия останется в истории.
						</p>
						<label htmlFor="invoice-comment">Комментарий к письму</label>
						<textarea
							id="invoice-comment"
							rows={4}
							maxLength={INVOICE_COMMENT_LIMIT}
							value={comment}
							disabled={busy}
							onChange={(event) => setComment(event.target.value)}
						/>
						{confirmation.invoice.stale && (
							<label className={styles.checkbox}>
								<input
									type="checkbox"
									checked={staleConfirmed}
									onChange={(event) => setStaleConfirmed(event.target.checked)}
								/>
								<span>Я сверил счёт с изменёнными данными заказа</span>
							</label>
						)}
						{confirmation.invoice.attempts[0]?.smtp_status === "accepted" && (
							<p>
								Этот счёт уже отправляли. Получатель получит ещё одно письмо.
							</p>
						)}
						<div className={styles.controls}>
							<Button
								type="button"
								size="small"
								disabled={
									busy ||
									readOnly ||
									modified ||
									(confirmation.invoice.stale && !staleConfirmed)
								}
								onClick={send}
							>
								Отправить счёт
							</Button>
							<Button
								type="button"
								size="small"
								buttonStyle="secondary"
								disabled={busy}
								onClick={() => dialog.current?.close()}
							>
								Отмена
							</Button>
						</div>
					</>
				)}
			</dialog>
		</section>
	);
}
