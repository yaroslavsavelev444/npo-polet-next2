"use client";

import { Button } from "@payloadcms/ui";
import { useState, useTransition } from "react";
import type { FaqFeedbackCounts, FaqFeedbackReport } from "../lib/feedback";
import styles from "./FaqFeedbackPanel.module.css";
import { readFaqFeedbackAction } from "./readFaqFeedback";

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
	timeZone: "Europe/Moscow",
	dateStyle: "medium",
	timeStyle: "short",
});

function CountCells({ total, positive, negative }: FaqFeedbackCounts) {
	return (
		<>
			<td>{total}</td>
			<td>{positive}</td>
			<td>{negative}</td>
			<td>{total ? `${Math.round((100 * positive) / total)}%` : "—"}</td>
		</>
	);
}

export function FaqFeedbackPanel({
	topicId,
	questionId,
}: {
	topicId: number;
	questionId: string;
}) {
	const [report, setReport] = useState<FaqFeedbackReport | null>(null);
	const [page, setPage] = useState(1);
	const [error, setError] = useState<string>();
	const [pending, startTransition] = useTransition();

	function load(nextPage: number) {
		setError(undefined);
		startTransition(async () => {
			try {
				const next = await readFaqFeedbackAction({
					topicId,
					questionId,
					page: nextPage,
				});
				if (next) {
					setReport(next);
					setPage(nextPage);
				} else {
					setError(
						"Оценки недоступны. Проверьте, что вопрос сохранён и у вас есть доступ.",
					);
				}
			} catch {
				setError("Не удалось загрузить оценки. Откройте блок ещё раз.");
			}
		});
	}

	return (
		<details
			className={styles.report}
			onToggle={(event) => {
				if (event.currentTarget.open) load(1);
			}}
		>
			<summary>Оценки и комментарии</summary>
			{pending ? <p role="status">Загружаем оценки…</p> : null}
			{error ? <p role="alert">{error}</p> : null}
			{report ? (
				<>
					<div className={styles.tableWrap}>
						<table
							className={styles.table}
							aria-label="Полезность ответа по редакциям"
						>
							<thead>
								<tr>
									<th scope="col">Ответ</th>
									<th scope="col">Первый голос (МСК)</th>
									<th scope="col">Всего</th>
									<th scope="col">Да</th>
									<th scope="col">Нет</th>
									<th scope="col">Доля «Да»</th>
								</tr>
							</thead>
							<tbody>
								<tr>
									<th scope="row">Все редакции</th>
									<td>—</td>
									<CountCells {...report.total} />
								</tr>
								{report.revisions.map(
									({ revision, firstVoteAt, ...counts }) => (
										<tr key={revision}>
											<th scope="row">
												{revision === report.currentRevision
													? "Текущая редакция"
													: "Предыдущая редакция"}
											</th>
											<td>
												{firstVoteAt ? (
													<time dateTime={firstVoteAt}>
														{dateFormat.format(new Date(firstVoteAt))}
													</time>
												) : (
													"—"
												)}
											</td>
											<CountCells {...counts} />
										</tr>
									),
								)}
							</tbody>
						</table>
					</div>
					<p className={styles.label}>Комментарии</p>
					{report.comments.length ? (
						<ul className={styles.comments}>
							{report.comments.map(({ id, revision, createdAt, comment }) => (
								<li key={id}>
									<small>
										<time dateTime={createdAt}>
											{dateFormat.format(new Date(createdAt))}
										</time>{" "}
										(МСК)
										{" · "}
										{revision === report.currentRevision
											? "текущий ответ"
											: "предыдущий ответ"}
									</small>
									<p>{comment}</p>
								</li>
							))}
						</ul>
					) : (
						<p>Комментариев пока нет.</p>
					)}
					{page > 1 || report.hasNextPage ? (
						<div className={styles.pages}>
							<Button
								size="small"
								buttonStyle="secondary"
								disabled={page === 1 || pending}
								onClick={() => load(page - 1)}
							>
								Назад
							</Button>
							<span>Страница {page}</span>
							<Button
								size="small"
								buttonStyle="secondary"
								disabled={!report.hasNextPage || pending}
								onClick={() => load(page + 1)}
							>
								Далее
							</Button>
						</div>
					) : null}
				</>
			) : null}
		</details>
	);
}
