"use client";

import { Button } from "@payloadcms/ui";
import { useRef, useState } from "react";
import {
	CLOSING_DOCUMENT_TYPES,
	type ClosingDocumentType,
} from "../../order-documents/types";
import { INVOICE_ACCEPT } from "../constants";
import {
	attachClosingDocument,
	type loadOrderInvoices,
	updateDocumentPublication,
} from "./actions";
import styles from "./invoice-admin.module.css";
import { formatOrderDate } from "./overview";

type FileRow = Extract<
	Awaited<ReturnType<typeof loadOrderInvoices>>,
	{ ok: true }
>["value"]["documents"][number];
type Feedback = { error: boolean; message: string };

export function ClosingDocumentsPanel({
	orderId,
	files,
	disabled,
	apiRoute,
	run,
}: {
	orderId: number;
	files: FileRow[];
	disabled: boolean;
	apiRoute: string;
	run: (operation: () => Promise<Feedback>) => Promise<void>;
}) {
	const [replacement, setReplacement] = useState<FileRow | null>(null);
	const [kind, setKind] = useState<ClosingDocumentType>("act");
	const [title, setTitle] = useState("");
	const [error, setError] = useState("");
	const uploadId = useRef<string>(null);
	const titleInput = useRef<HTMLInputElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const closing = files.filter((file) => file.kind !== "legacy");

	const update = (
		file: FileRow,
		operation: "publish" | "delete" | "revoke",
	) => {
		const prompts = {
			publish: "Опубликовать документ в кабинете владельца заказа?",
			delete: "Удалить черновик документа?",
			revoke: "Отозвать доступ покупателя к этой версии документа?",
		};
		if (!window.confirm(prompts[operation])) return;
		void run(async () => {
			const result = await updateDocumentPublication(
				orderId,
				file.id,
				operation,
			);
			if (!result.ok) return { error: true, message: result.message };
			return {
				error: false,
				message: {
					publish: "Документ опубликован.",
					delete: "Черновик удалён.",
					revoke: "Публикация отозвана.",
				}[operation],
			};
		});
	};

	return (
		<div className={styles.upload}>
			<h3>Закрывающие документы</h3>
			<div className={styles.upload}>
				{replacement && (
					<p>
						Новая версия документа «{replacement.title}».{" "}
						<button
							className={styles.textButton}
							type="button"
							onClick={() => {
								setReplacement(null);
								uploadId.current = null;
								setTitle("");
							}}
						>
							Отменить замену
						</button>
					</p>
				)}
				<label>
					Тип документа{" "}
					<select
						value={kind}
						disabled={disabled || Boolean(replacement)}
						onChange={(event) => {
							uploadId.current = null;
							setKind(event.target.value as ClosingDocumentType);
						}}
					>
						{Object.entries(CLOSING_DOCUMENT_TYPES).map(([value, name]) => (
							<option key={value} value={value}>
								{name}
							</option>
						))}
					</select>
				</label>
				<label>
					Название{" "}
					<input
						ref={titleInput}
						name="documentTitle"
						value={title}
						onChange={(event) => {
							uploadId.current = null;
							setTitle(event.target.value);
						}}
						maxLength={160}
						disabled={disabled}
						aria-required="true"
						onKeyDown={(event) => {
							if (event.key === "Enter") event.preventDefault();
						}}
					/>
				</label>
				<label>
					Файл документа{" "}
					<input
						ref={fileInput}
						name="documentFile"
						type="file"
						accept={INVOICE_ACCEPT}
						disabled={disabled}
						onChange={() => {
							uploadId.current = null;
						}}
					/>
				</label>
				<Button
					type="button"
					buttonStyle="secondary"
					size="small"
					disabled={disabled}
					onClick={() => {
						const file = fileInput.current?.files?.[0];
						setError("");
						if (!title.trim()) {
							setError("Введите название документа.");
							titleInput.current?.focus();
							return;
						}
						if (!file) {
							setError("Выберите файл документа.");
							fileInput.current?.focus();
							return;
						}
						const form = new FormData();
						form.set("file", file);
						form.set("title", title);
						form.set("kind", kind);
						uploadId.current ??= crypto.randomUUID();
						form.set("uploadId", uploadId.current);
						if (replacement) form.set("replaces", replacement.id);
						void run(async () => {
							const result = await attachClosingDocument(orderId, form);
							if (!result.ok) return { error: true, message: result.message };
							setTitle("");
							setReplacement(null);
							uploadId.current = null;
							if (fileInput.current) fileInput.current.value = "";
							return {
								error: false,
								message:
									"Черновик загружен. Скачайте и проверьте его перед публикацией.",
							};
						});
					}}
				>
					Загрузить черновик
				</Button>
				{error && <p role="alert">{error}</p>}
				<small>PDF, XLS, XLSX, DOCX · до 10 МиБ</small>
			</div>

			{[...closing, ...files.filter((file) => file.kind === "legacy")].map(
				(file) => (
					<article key={file.id} className={styles.invoice}>
						<h4>{file.title ?? file.name}</h4>
						<p className={styles.meta}>
							{file.kind === "legacy"
								? "Счёт из Media"
								: CLOSING_DOCUMENT_TYPES[file.kind]}
							{" · "}
							{file.revoked_at
								? "Отозван"
								: !file.published
									? "Черновик"
									: !file.visible
										? "Доступ покупателя закрыт"
										: file.document_head
											? "Опубликован"
											: "История · заменён"}
						</p>
						{file.published_at && (
							<p>
								Публикация {formatOrderDate(file.published_at)} · сотрудник №
								{file.published_by}
							</p>
						)}
						{file.revoked_at && (
							<p>
								Отзыв {formatOrderDate(file.revoked_at)} · сотрудник №
								{file.revoked_by}
							</p>
						)}
						<div className={styles.controls}>
							<a
								href={`${apiRoute}/orders/${orderId}/invoices/${file.id}`}
								download
							>
								Скачать
							</a>
							{!file.published && (
								<>
									<Button
										type="button"
										size="small"
										disabled={disabled}
										onClick={() => update(file, "publish")}
									>
										Опубликовать в кабинете
									</Button>
									<button
										type="button"
										className={styles.textButton}
										disabled={disabled}
										onClick={() => update(file, "delete")}
									>
										Удалить черновик
									</button>
								</>
							)}
							{file.published && !file.revoked_at && (
								<button
									type="button"
									className={styles.textButton}
									disabled={disabled}
									onClick={() => update(file, "revoke")}
								>
									Отозвать публикацию
								</button>
							)}
							{file.published &&
								file.document_head &&
								file.kind !== "legacy" && (
									<button
										type="button"
										className={styles.textButton}
										disabled={disabled}
										onClick={() => {
											if (file.kind === "legacy") return;
											uploadId.current = null;
											setKind(file.kind);
											setTitle(file.title ?? file.name);
											setReplacement(file);
											titleInput.current?.focus();
										}}
									>
										Загрузить новую версию
									</button>
								)}
						</div>
					</article>
				),
			)}
		</div>
	);
}
