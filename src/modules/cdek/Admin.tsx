"use client";
import { useEffect, useState } from "react";
import css from "./admin.module.css";
import { diagnose, loadShipping, manageShipping } from "./admin-actions";
import { type Place, rubles, statusText } from "./domain";
export function Diagnostics() {
	const [info, setInfo] = useState(""),
		[busy, setBusy] = useState(false);
	const [search, setSearch] = useState(""),
		[city, setCity] = useState(""),
		[point, setPoint] = useState(""),
		[goods, setGoods] = useState(""),
		[synthetic, setSynthetic] = useState(false);
	const [items, setItems] = useState("");
	async function run(args: Parameters<typeof diagnose>[0]) {
		setBusy(true);
		try {
			const r = await diagnose(args);
			setInfo(r.ok ? r.data : r.error);
		} catch {
			setInfo("Не удалось получить ответ");
		} finally {
			setBusy(false);
		}
	}
	return (
		<details className={css.panel}>
			<summary>Готовность, справочники и пробный расчёт</summary>
			<p>Проверяются сохранённые настройки. Заказ и корзина не меняются.</p>
			<fieldset disabled={busy}>
				<button type="button" onClick={() => run({ task: "status" })}>
					Проверить готовность
				</button>
				<button type="button" onClick={() => run({ task: "connect" })}>
					Проверить подключение
				</button>
				<label>
					Населённый пункт
					<input value={search} onChange={(e) => setSearch(e.target.value)} />
				</label>
				<button type="button" onClick={() => run({ task: "cities", search })}>
					Найти код и регион
				</button>
				<label>
					Код города
					<input
						type="number"
						value={city}
						onChange={(e) => setCity(e.target.value)}
					/>
				</label>
				{[true, false].map((receive) => (
					<button
						type="button"
						key={String(receive)}
						onClick={() => run({ task: "points", city: Number(city), receive })}
					>
						{receive ? "Пункты приёма" : "Пункты выдачи"}
					</button>
				))}
				<label>
					ПВЗ назначения (пусто для курьера)
					<input value={point} onChange={(e) => setPoint(e.target.value)} />
				</label>
				<label>
					Товары по ID × количество, через запятую
					<input
						value={items}
						placeholder="12 × 3, 25 × 1"
						onChange={(e) => setItems(e.target.value)}
					/>
				</label>
				<label>
					Стоимость после скидок, ₽
					<input
						type="number"
						value={goods}
						onChange={(e) => setGoods(e.target.value)}
					/>
				</label>
				<label>
					<input
						type="checkbox"
						checked={synthetic}
						onChange={(e) => setSynthetic(e.target.checked)}
					/>{" "}
					Все данные учебные, включая отправителя и упаковки
				</label>
				<button
					type="button"
					disabled={!goods}
					onClick={() =>
						run({
							task: "calculate",
							lines: items.split(",").map((i) => {
								const [product, quantity] = i.split(/[xх×*]/).map(Number);
								return { product, quantity };
							}),
							point: point || undefined,
							city: Number(city),
							goods: Number(goods),
							synthetic,
						})
					}
				>
					Рассчитать без заказа
				</button>
			</fieldset>
			<output>{busy ? "Выполняется проверка…" : info}</output>
		</details>
	);
}
type Details = Extract<
	Awaited<ReturnType<typeof loadShipping>>,
	{ ok: true }
>["data"];
function placesText(places: Place[]) {
	return places
		.map((p) =>
			[p.product, p.count, p.weight, p.length, p.width, p.height].join(" "),
		)
		.join("\n");
}
function editorPlaces(text: string) {
	return text
		.trim()
		.split("\n")
		.map((row) => {
			const [product, count, weight, length, width, height] = row
				.trim()
				.split(/\s+/)
				.map(Number);
			return { product, count, weight, length, width, height };
		});
}
export function ShippingPanel({
	id,
	disabled,
}: {
	id: number;
	disabled: boolean;
}) {
	const [details, set] = useState<Details>(),
		[error, show] = useState(""),
		[busy, wait] = useState(false);
	const [places, setPlaces] = useState(""),
		[amount, setAmount] = useState(""),
		[reason, setReason] = useState(""),
		[agreed, agree] = useState(false);
	useEffect(() => {
		let current = true;
		loadShipping(id)
			.then((r) => {
				if (!current) return;
				if (!r.ok) {
					show(r.error);
					return;
				}
				const d = r.data;
				set(d);
				setPlaces(
					d.places.length
						? placesText(d.places)
						: d.lines.map((l) => l.product + " " + l.quantity + " ").join("\n"),
				);
				setAmount(String(d.current.confirmed ?? d.current.price?.amount ?? ""));
			})
			.catch(() => show("Не удалось открыть доставку"));
		return () => {
			current = false;
		};
	}, [id]);
	if (!details) return <p role="status">{error || "Проверяем доставку…"}</p>;
	const { current: c, original, history, version } = details;
	const required =
		c.changed ||
		Number(amount) !== c.price?.amount ||
		(c.confirmed != null && c.confirmed !== Number(amount));
	async function run(confirm: boolean) {
		wait(true);
		try {
			const result = await manageShipping({
				id,
				version,
				places: editorPlaces(places),
				amount: Number(amount),
				reason: confirm ? reason : "Пересчёт",
				agreed,
				confirm,
			});
			if (!result.ok) {
				show(result.error);
				return;
			}
			show(result.data.message);
			if (confirm) {
				window.location.reload();
				return;
			}
			agree(false);
			if (result.data.amount != null) setAmount(String(result.data.amount));
		} catch {
			show("Проверьте сохранённый заказ перед повтором.");
		} finally {
			wait(false);
		}
	}
	return (
		<section className={css.panel}>
			<h2>Проверка доставки СДЭК</h2>
			<p>{statusText(c)}</p>
			{details.originalAmount != null && (
				<p>
					Первоначальный расчёт перевозчика — {rubles(details.originalAmount)}
				</p>
			)}
			<p>
				Расчётных мест — {original.length} ·{" "}
				{original.reduce((s, p) => s + p.weight, 0)} г
			</p>
			{original.map((p, i) => (
				<p key={i}>
					{p.rule} · {p.count} шт. · {p.weight} г · {p.length} × {p.width} ×{" "}
					{p.height} см
				</p>
			))}
			{details.reason && <p>{details.reason}</p>}
			{history.map((h) => (
				<p key={h.at}>
					{new Date(h.at).toLocaleString("ru-RU")} · сотрудник №{h.actor} ·{" "}
					{h.before ?? "уточнение"} → {h.amount} ₽ · {h.reason}{" "}
					{h.agreed ? "· согласовано" : ""}
				</p>
			))}
			{details.blocked ? (
				<p>Заказ закрыт или оплачен</p>
			) : (
				<>
					{disabled && (
						<p>
							Сначала сохраните изменения и проверьте доступ к редактированию.
						</p>
					)}
					<fieldset disabled={disabled || busy}>
						<label>
							Места по одному в строке. ID товара, шт., брутто в г, длина,
							ширина и высота в см через пробел
							<textarea
								rows={4}
								value={places}
								onChange={(e) => {
									setPlaces(e.target.value);
									agree(false);
								}}
							/>
						</label>
						<button type="button" onClick={() => run(false)}>
							Пересчитать СДЭК
						</button>
						<label>
							Подтверждённая стоимость, ₽
							<input
								type="number"
								min={c.invoice ? 100 : 0.01}
								step={c.invoice ? 100 : 0.01}
								value={amount}
								onChange={(e) => {
									setAmount(e.target.value);
									agree(false);
								}}
							/>
						</label>
						{c.invoice && (
							<small>Для счёта округляйте сумму вверх до сотни рублей.</small>
						)}
						<label>
							Основание суммы и результат согласования
							<input
								value={reason}
								maxLength={400}
								onChange={(e) => setReason(e.target.value)}
							/>
						</label>
						{required && (
							<label>
								<input
									type="checkbox"
									checked={agreed}
									onChange={(e) => agree(e.target.checked)}
								/>{" "}
								Новые условия и сумма согласованы с покупателем
							</label>
						)}
						<button
							type="button"
							disabled={
								!amount || reason.trim().length < 3 || (!!required && !agreed)
							}
							onClick={() => run(true)}
						>
							Подтвердить доставку
						</button>
					</fieldset>
				</>
			)}
			<output>{busy ? "Проверяем…" : error}</output>
		</section>
	);
}
