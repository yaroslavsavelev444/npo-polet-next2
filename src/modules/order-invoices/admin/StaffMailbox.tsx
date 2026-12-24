"use client";

import { Button, useAuth, useDocumentInfo } from "@payloadcms/ui";
import { useEffect, useState } from "react";
import {
	changeStaffMailbox,
	checkStaffMailbox,
	loadStaffMailbox,
	saveStaffMailbox,
} from "./actions";
import styles from "./invoice-admin.module.css";
import { formatOrderDate } from "./overview";

type Mailbox = Extract<
	Awaited<ReturnType<typeof loadStaffMailbox>>,
	{ ok: true }
>["value"];

function MailboxForm({ id, readOnly }: { id: number; readOnly: boolean }) {
	const [data, setData] = useState<Mailbox>(null);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [pending, setPending] = useState(true);
	const [feedback, setFeedback] = useState<{
		ok: boolean;
		message: string;
	} | null>(null);

	useEffect(() => {
		let active = true;
		loadStaffMailbox(id)
			.then((result) => {
				if (!active) return;
				if (result.ok) {
					setData(result.value);
					setEmail(result.value?.email ?? "");
				} else setFeedback({ ok: false, message: result.message });
			})
			.catch(() => {
				if (active)
					setFeedback({
						ok: false,
						message: "Не удалось загрузить настройки почты.",
					});
			})
			.finally(() => {
				if (active) setPending(false);
			});
		return () => {
			active = false;
		};
	}, [id]);

	const run = async (
		call: () => ReturnType<typeof saveStaffMailbox>,
		reset = false,
	) => {
		if (pending) return;
		setPending(true);
		setFeedback(null);
		try {
			const result = await call();
			setFeedback({
				ok: result.ok,
				message: result.ok ? result.value : result.message,
			});
			if (!result.ok) return;
			const current = await loadStaffMailbox(id);
			if (current.ok) {
				setData(current.value);
				if (reset) {
					setEmail(current.value?.email ?? "");
					setPassword("");
				}
			}
		} catch {
			setPassword("");
			setFeedback({
				ok: false,
				message: "Связь с сервером прервалась. Обновите страницу через минуту.",
			});
		} finally {
			setPending(false);
		}
	};
	const remove = () => {
		if (
			window.confirm("Удалить подключение и сохранённый пароль приложения?")
		) {
			void run(() => changeStaffMailbox(id, "delete"), true);
		}
	};
	const dirty =
		email.trim().toLowerCase() !== (data?.email ?? "") || password !== "";
	const state = !data
		? "Не настроено"
		: !data.enabled
			? "Отключено"
			: !data.checked_at
				? "Настроено, ожидает проверки"
				: data.smtp_ok && data.imap_ok
					? "Подключение успешно проверено"
					: "Проверка обнаружила ошибку";

	if (readOnly)
		return (
			<section className={styles.section}>
				<h2>Корпоративная почта</h2>
				<p>
					{pending
						? "Проверяем подключение…"
						: (feedback?.message ??
							[data?.email, state].filter(Boolean).join(" · "))}
				</p>
			</section>
		);
	return (
		<section className={styles.section} aria-labelledby="staff-mail-heading">
			<h2 id="staff-mail-heading">Корпоративная почта</h2>
			<p>
				{state}
				{data?.checked_at ? ` · ${formatOrderDate(data.checked_at)}` : ""}
			</p>
			{data?.checked_at && (
				<p className={styles.meta}>
					SMTP {data.smtp_ok ? "проверен" : "с ошибкой"} · IMAP{" "}
					{data.imap_ok ? "проверен" : "с ошибкой"}
				</p>
			)}
			<div className={styles.mailboxFields}>
				<label htmlFor="staff-corporate-email">
					Корпоративный email
					<input
						id="staff-corporate-email"
						type="email"
						autoComplete="off"
						maxLength={254}
						value={email}
						disabled={pending}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</label>
				<label htmlFor="staff-app-password">
					Пароль приложения Яндекс ID
					<input
						id="staff-app-password"
						type="password"
						autoComplete="new-password"
						maxLength={200}
						value={password}
						disabled={pending}
						onChange={(event) => setPassword(event.target.value)}
					/>
				</label>
			</div>
			<div className={styles.controls}>
				<Button
					type="button"
					size="small"
					disabled={pending || !email.trim() || !password.trim()}
					onClick={() => {
						const form = new FormData();
						form.set("email", email);
						form.set("password", password);
						void run(() => saveStaffMailbox(id, form), true);
					}}
				>
					{data ? "Сохранить новый пароль" : "Подключить"}
				</Button>
				<Button
					type="button"
					size="small"
					buttonStyle="secondary"
					disabled={pending || dirty || !data?.enabled}
					onClick={() => {
						void run(() => checkStaffMailbox(id, false));
					}}
				>
					Проверить SMTP и IMAP
				</Button>
				<Button
					type="button"
					size="small"
					buttonStyle="secondary"
					disabled={
						pending || dirty || !data?.enabled || !data.smtp_ok || !data.imap_ok
					}
					onClick={() => {
						void run(() => checkStaffMailbox(id, true));
					}}
				>
					Отправить тестовое письмо
				</Button>
				{data?.enabled && (
					<button
						type="button"
						className={styles.textButton}
						disabled={pending}
						onClick={() => {
							void run(() => changeStaffMailbox(id, "disable"), true);
						}}
					>
						Отключить
					</button>
				)}
				{data && (
					<button
						type="button"
						className={styles.textButton}
						disabled={pending}
						onClick={remove}
					>
						Удалить подключение
					</button>
				)}
			</div>
			<p
				className={styles.feedback}
				role={feedback && !feedback.ok ? "alert" : "status"}
			>
				{feedback?.message ?? (pending ? "Операция выполняется…" : "")}
			</p>
			<details className={styles.history}>
				<summary>Как подключить или отозвать доступ</summary>
				<ol>
					<li>
						В Яндекс Почте откройте «Настройки» → «Почтовые программы» и
						включите IMAP и «Пароли приложений и OAuth-токены».
					</li>
					<li>
						В Яндекс ID создайте пароль приложения для Почты. Введите его вместе
						с полным адресом ящика.
					</li>
					<li>
						Сохраните подключение, выполните проверку, отправьте тестовое письмо
						и проверьте входящие.
					</li>
					<li>
						При удалении подключения отзовите пароль приложения в Яндекс ID
						сотрудника.
					</li>
				</ol>
			</details>
		</section>
	);
}

export function StaffMailbox() {
	const { user } = useAuth();
	const { id } = useDocumentInfo();
	const adminId = Number(id);
	return user?.collection === "admins" &&
		(user.role === "superadmin" || user.id === adminId) &&
		adminId > 0 ? (
		<MailboxForm
			readOnly={user.role !== "superadmin"}
			key={adminId}
			id={adminId}
		/>
	) : null;
}
