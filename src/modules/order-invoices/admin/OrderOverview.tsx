"use client";

import {
	SelectInput,
	useDocumentInfo,
	useField,
	useForm,
	useFormFields,
	useFormModified,
	useFormSubmitted,
	useWatchForm,
} from "@payloadcms/ui";
import { Check, Copy } from "lucide-react";
import type { UIFieldClientProps } from "payload";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ShippingPanel } from "../../cdek/Admin";
import { PAYMENT_STATUS_LABELS } from "../../orders/lib/labels";
import type { InvoicePaymentUpdate } from "../server/invoices";
import { loadOrderOverview } from "./actions";
import { InvoicePanel } from "./InvoicePanel";
import styles from "./invoice-admin.module.css";
import { type OverviewGroup, overviewText } from "./overview";

const paymentOptions = Object.entries(PAYMENT_STATUS_LABELS).map(
	([value, label]) => ({ value, label }),
);

export function OrderPaymentStatus({ readOnly }: UIFieldClientProps) {
	const { value, setValue, disabled } = useField<string | null>({
		path: "payment.status",
	});
	const { disabled: formDisabled } = useWatchForm();
	return (
		<SelectInput
			name="payment-status-sidebar"
			path="orderPaymentStatus"
			label="Статус оплаты"
			options={paymentOptions}
			value={value ?? undefined}
			readOnly={readOnly || disabled || formDisabled}
			onChange={(option) =>
				setValue(option && "value" in option ? option.value : null)
			}
		/>
	);
}

function CopyButton({
	label,
	text,
	caption,
}: {
	label: string;
	text: string;
	caption?: string;
}) {
	const [state, setState] = useState<"idle" | "copied" | "error">("idle");
	const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => {
			if (reset.current) clearTimeout(reset.current);
		},
		[],
	);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setState("copied");
		} catch {
			setState("error");
		}
		if (reset.current) clearTimeout(reset.current);
		reset.current = setTimeout(() => setState("idle"), 2200);
	};
	return (
		<button
			type="button"
			className={caption === undefined ? styles.textButton : styles.copyValue}
			onClick={copy}
			title={
				state === "copied"
					? "Скопировано"
					: state === "error"
						? "Не удалось скопировать"
						: label
			}
			aria-label={caption === undefined ? label : `${label} — ${caption}`}
		>
			<span>{caption ?? label}</span>
			{state === "copied" ? (
				<Check size={15} aria-hidden />
			) : (
				<Copy size={15} aria-hidden />
			)}
			<span className={styles.srOnly} role="status">
				{state === "copied"
					? "Скопировано"
					: state === "error"
						? "Не удалось скопировать"
						: ""}
			</span>
		</button>
	);
}

function FieldRows({ group }: { group: OverviewGroup }) {
	return (
		<dl className={styles.rows}>
			{group.fields.map(({ label, value }, index) => (
				<div className={styles.row} key={`${label}-${index}`}>
					<dt>{label}</dt>
					<dd>
						<CopyButton
							label={`Скопировать: ${label}`}
							text={value}
							caption={value}
						/>
					</dd>
				</div>
			))}
		</dl>
	);
}

type Overview = Extract<
	Awaited<ReturnType<typeof loadOrderOverview>>,
	{ ok: true }
>["value"];

function OverviewBody({
	orderId,
	readOnly,
}: {
	orderId: number;
	readOnly: boolean;
}) {
	const [editing, setEditing] = useState(false);
	const [overview, setOverview] = useState<Overview | null>(null);
	const [error, setError] = useState("");
	const [refreshKey, setRefreshKey] = useState(0);
	const { data, setData, setLastUpdateTime } = useDocumentInfo();
	const { dispatchFields, getField } = useForm();
	const { disabled } = useWatchForm();
	const modified = useFormModified();
	const submitted = useFormSubmitted();
	const hasErrors = useFormFields(([fields]) =>
		Object.values(fields).some(
			(field) => field.valid === false && field.passesCondition !== false,
		),
	);
	const savedDocument = useRef(data);
	useLayoutEffect(() => {
		savedDocument.current = data;
	}, [data]);
	const applyPaymentUpdate = useCallback(
		(update: InvoicePaymentUpdate) => {
			const saved = savedDocument.current;
			if (saved?.updatedAt !== update.previousUpdatedAt) return;

			const field = getField("payment.status");
			// A user's explicit payment edit remains in the draft. The baseline is the
			// newly saved status, even if they were editing another field during IMAP.
			const changed = (field?.value ?? null) !== (field?.initialValue ?? null);
			dispatchFields({
				type: "UPDATE",
				path: "payment.status",
				initialValue: update.status,
				value: changed ? field?.value : update.status,
			});
			const document = {
				...saved,
				payment: { ...saved.payment, status: update.status },
				updatedAt: update.updatedAt,
			};
			savedDocument.current = document;
			setData(document);
			setLastUpdateTime(Date.parse(update.updatedAt));
		},
		[dispatchFields, getField, setData, setLastUpdateTime],
	);
	const version = data?.updatedAt;
	// biome-ignore lint/correctness/useExhaustiveDependencies: перечитать обзор после сохранения или ручного обновления
	useEffect(() => {
		let current = true;
		loadOrderOverview(orderId)
			.then((result) => {
				if (!current) return;
				if (result.ok) {
					setOverview(result.value);
					setError("");
				} else setError(result.message);
			})
			.catch(() => {
				if (current) setError("Не удалось загрузить обзор заказа.");
			});
		return () => {
			current = false;
		};
	}, [orderId, version, refreshKey]);
	useEffect(() => {
		if (submitted && hasErrors) setEditing(true);
	}, [submitted, hasErrors]);
	const goToEdit = () => setEditing(true);

	return (
		<div className={styles.orderTabs} data-order-editing={editing}>
			<div
				className={styles.tabs}
				role="group"
				aria-label="Режим просмотра заказа"
			>
				<button
					type="button"
					aria-pressed={!editing}
					onClick={() => setEditing(false)}
				>
					Обзор заказа
				</button>
				<button type="button" aria-pressed={editing} onClick={goToEdit}>
					Редактирование
				</button>
			</div>
			{!editing && (
				<div className={styles.overview}>
					{modified && (
						<p className={styles.notice}>
							В форме есть несохранённые изменения. В обзоре показаны
							сохранённые данные.
						</p>
					)}
					{error && (
						<p role="alert">
							{error}{" "}
							<button
								type="button"
								className={styles.textButton}
								onClick={() => setRefreshKey((value) => value + 1)}
							>
								Обновить
							</button>
						</p>
					)}
					{!overview && !error && <p role="status">Загружаем данные заказа…</p>}
					{overview && (
						<>
							<div className={styles.overviewToolbar}>
								<a href="#invoice-heading">Счета и документы</a>
								<CopyButton
									label="Копировать весь заказ"
									text={[...overview.groups, ...overview.items]
										.map(overviewText)
										.join("\n\n")}
								/>
							</div>
							{overview.groups.slice(0, 3).map((group) => (
								<OverviewSection key={group.title} group={group} />
							))}
							{overview.items.length > 0 && (
								<section className={styles.section}>
									<h2>Состав заказа</h2>
									{overview.items.map((item, index) => (
										<div
											className={styles.lineItem}
											key={`${item.title}-${index}`}
										>
											<h3>
												<CopyButton
													label="Скопировать название товара"
													text={item.title}
													caption={item.title}
												/>
											</h3>
											<FieldRows group={item} />
										</div>
									))}
								</section>
							)}
							{overview.groups.slice(3).map((group) => (
								<OverviewSection key={group.title} group={group} />
							))}
						</>
					)}
					{data?.cdek && (
						<ShippingPanel
							key={version}
							id={orderId}
							disabled={readOnly || disabled || modified}
						/>
					)}
					<InvoicePanel
						orderId={orderId}
						version={version}
						modified={modified}
						readOnly={readOnly || disabled}
						onPaymentUpdate={applyPaymentUpdate}
						legacyInvoiceName={overview?.legacyInvoiceName ?? null}
						onEdit={goToEdit}
					/>
				</div>
			)}
		</div>
	);
}

function OverviewSection({ group }: { group: OverviewGroup }) {
	return (
		<section className={styles.section}>
			<h2>
				<CopyButton
					label={`Копировать блок «${group.title}»`}
					text={overviewText(group)}
					caption={group.title}
				/>
			</h2>
			<FieldRows group={group} />
		</section>
	);
}

export function OrderOverview({ readOnly = false }: UIFieldClientProps) {
	const { id } = useDocumentInfo();
	const orderId = Number(id);
	return orderId > 0 ? (
		<OverviewBody key={orderId} orderId={orderId} readOnly={readOnly} />
	) : null;
}
