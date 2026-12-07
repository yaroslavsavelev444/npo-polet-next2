"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { submitFaqVote } from "../actions/submitFaqVote";
import { FAQ_COMMENT_MAX_LENGTH, type FaqVote as Vote } from "../lib/feedback";

const voteButton =
	"min-h-11 min-w-11 rounded-[var(--radius-sm)] border border-[var(--border)] px-4! py-1 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-60";

type VoteContext = Pick<Vote, "topicId" | "questionId" | "revision">;

export function FaqVote({ topicId, questionId, revision }: VoteContext) {
	const promptId = useId();
	const commentId = useId();
	const commentRef = useRef<HTMLTextAreaElement>(null);
	const submitLock = useRef(false);
	const [editing, setEditing] = useState(false);
	const [comment, setComment] = useState("");
	const [sent, setSent] = useState(false);
	const [error, setError] = useState("");
	const [pending, startTransition] = useTransition();
	const storageKey = `faq-voted:${topicId}:${questionId}:${revision}`;

	useEffect(() => {
		try {
			if (sessionStorage.getItem(storageKey)) setSent(true);
		} catch {
			// Блокировка хранилища браузером не влияет на запись голоса.
		}
	}, [storageKey]);

	useEffect(() => {
		if (editing) commentRef.current?.focus();
	}, [editing]);

	function submit(helpful: boolean) {
		if (submitLock.current) return;
		submitLock.current = true;
		setError("");
		startTransition(async () => {
			try {
				const result = await submitFaqVote({
					topicId,
					questionId,
					revision,
					helpful,
					comment: helpful ? undefined : comment,
				});
				if (!result.success) {
					setError(result.error);
					return;
				}
				setSent(true);
				try {
					sessionStorage.setItem(storageKey, "1");
				} catch {
					// Защита от повторной оценки остаётся на сервере.
				}
			} catch {
				setError(
					"Не удалось отправить оценку. Проверьте связь и попробуйте ещё раз.",
				);
			} finally {
				submitLock.current = false;
			}
		});
	}

	return (
		<div className="faq-answer-feedback mt-5 border-t border-[var(--rule)] pt-3 text-sm text-[var(--text-secondary)]">
			{sent ? (
				<p role="status">Спасибо, оценка сохранена.</p>
			) : editing ? (
				<form
					className="flex flex-col items-start gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						submit(false);
					}}
				>
					<label htmlFor={commentId}>Какой информации вам не хватило?</label>
					<textarea
						id={commentId}
						ref={commentRef}
						rows={3}
						maxLength={FAQ_COMMENT_MAX_LENGTH}
						value={comment}
						disabled={pending}
						onChange={(event) => setComment(event.target.value)}
						placeholder="Необязательно"
						className="w-full max-w-[48ch] scroll-mt-24 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] p-3 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
					/>
					<div className="flex flex-wrap gap-2">
						<button type="submit" disabled={pending} className={voteButton}>
							Отправить
						</button>
						<button
							type="button"
							disabled={pending}
							className="min-h-11 px-2 underline underline-offset-4"
							onClick={() => {
								setEditing(false);
								setError("");
							}}
						>
							Назад
						</button>
					</div>
				</form>
			) : (
				<div
					role="group"
					aria-labelledby={promptId}
					className="flex flex-wrap items-center gap-x-3 gap-y-1"
				>
					<span id={promptId}>Удалось решить вопрос?</span>
					<div className="flex gap-2">
						<button
							type="button"
							className={voteButton}
							disabled={pending}
							onClick={() => submit(true)}
						>
							Да
						</button>
						<button
							type="button"
							className={voteButton}
							disabled={pending}
							onClick={() => {
								setEditing(true);
								setError("");
							}}
						>
							Нет
						</button>
					</div>
				</div>
			)}
			{pending && !sent ? (
				<p role="status" className="mt-1">
					Сохраняем оценку…
				</p>
			) : null}
			{error ? (
				<p role="alert" className="mt-1 text-[var(--error)]">
					{error}
				</p>
			) : null}
		</div>
	);
}
