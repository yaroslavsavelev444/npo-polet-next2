"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckboxRow, TextField } from "../checkout/components/fields";
import type {
	CheckoutDeliveryInput as Delivery,
	TransportCompanyOption,
} from "../checkout/types";
import {
	type City,
	type Flags,
	type Offer,
	type Point,
	unavailable,
} from "./domain";
import styles from "./Picker.module.css";
import { PointMap } from "./PointMap";

type Result = {
	cities?: { code: number; label: string }[];
	city?: City;
	points?: Point[];
	offers?: Offer[];
	error?: string;
};
function useLookup(body: object | null, version = "") {
	const [n, setN] = useState(0);
	const data = body ? JSON.stringify(body) : "";
	const key = JSON.stringify([data, version, n]);
	const [result, set] = useState<{ key: string; value: Result }>();
	useEffect(() => {
		set(undefined);
		if (!data) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const r = await fetch("/api/cdek", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: data,
					signal: controller.signal,
					cache: "no-store",
				});
				const value = await r.json();
				if (!controller.signal.aborted) set({ key, value });
			} catch {
				if (!controller.signal.aborted)
					set({ key, value: { error: unavailable } });
			}
		}, 350);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [data, key]);
	const value = result?.key === key ? result.value : undefined;
	return {
		...value,
		pending: Boolean(data && !value),
		retry: useCallback(() => setN((v) => v + 1), []),
	};
}
export function normalizeDelivery(
	d: Delivery,
	companies: TransportCompanyOption[],
): Delivery {
	if (!d.cdek && !companies.some((company) => company.cdek)) return d;
	if (d.method === "self_pickup")
		return {
			...d,
			cdek: undefined,
			transportCompanyId: undefined,
			includeShippingInInvoice: false,
		};
	const settings = companies.find((c) => c.id === d.transportCompanyId)?.cdek;
	const invoice = settings
		? settings.invoice &&
			(!settings.separate || (d.includeShippingInInvoice ?? true))
		: d.includeShippingInInvoice;
	return {
		...d,
		pickupPointId: undefined,
		includeShippingInInvoice: invoice,
		cdek: settings ? (d.cdek ?? {}) : undefined,
		address: settings && d.method === "pickup_point" ? undefined : d.address,
	};
}
export function useOffers(d: Delivery, cartKey: string, promo?: string) {
	const a = d.address;
	const ready =
		d.cdek?.city &&
		(d.method === "pickup_point"
			? d.cdek.point
			: a?.street && a.house && /^\d{6}$/.test(a.postalCode));
	const lookup = useLookup(
		ready
			? {
					action: "quote",
					promo,
					delivery: {
						...d,
						notes: undefined,
						saveAddress: false,
						cdek: { city: d.cdek?.city, point: d.cdek?.point },
					},
				}
			: null,
		cartKey,
	);
	const options = lookup.offers;
	// Сервер сортирует тарифы по стоимости. Явный выбор не заменяем другим тарифом молча.
	const offer =
		d.cdek?.tariff && options?.[0]?.price
			? options.find((o) => o.price?.code === d.cdek?.tariff)
			: options?.[0];
	const [accepted, accept] = useState("");
	const [expired, expire] = useState(false);
	const retry = lookup.retry;
	useEffect(() => {
		if (!offer) return;
		const timer = setTimeout(
			() => {
				expire(true);
				retry();
			},
			Math.max(0, offer.expires - Date.now()),
		);
		return () => clearTimeout(timer);
	}, [offer, retry]);
	const ticket =
		offer && (offer.price || accepted === offer.ticket)
			? offer.ticket
			: undefined;
	const delivery = useMemo(
		() =>
			d.cdek
				? {
						...d,
						cdek: {
							...d.cdek,
							ticket,
							tariff: offer?.price?.code,
							manual: !!ticket && !offer?.price,
						},
					}
				: d,
		[d, offer, ticket],
	);
	return { ...lookup, offer, delivery, accept, expired };
}
type Lookup = ReturnType<typeof useLookup>;
function Feedback({ state }: { state: Lookup }) {
	return (
		<div role="status">
			{state.pending
				? "Загружаем…"
				: state.error && (
						<>
							{state.error}{" "}
							<button type="button" onClick={state.retry}>
								Повторить
							</button>
						</>
					)}
		</div>
	);
}
function PointInfo({ point: p }: { point: Point }) {
	return (
		<>
			<strong>
				{p.code} · {p.address}
			</strong>
			{p.hours && <small>{p.hours}</small>}
			{p.note && <small>{p.note}</small>}
		</>
	);
}
export function matches(p: Point, q: string) {
	return [p.code, p.address, p.name]
		.join(" ")
		.toLowerCase()
		.includes(q.trim().toLowerCase());
}
export function Picker({
	value: d,
	onChange,
	flags,
	quotes,
	error,
}: {
	value: Delivery;
	onChange: (d: Delivery) => void;
	flags: Flags;
	quotes: ReturnType<typeof useOffers>;
	error?: string;
}) {
	const s = d.cdek ?? {};
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState("");
	const [map, setMap] = useState(false);
	const city = s.city;
	const pickup = d.method === "pickup_point";
	const enabled = pickup ? flags.pickup : flags.door;
	const cities = useLookup(
		enabled && !city && search.trim().length >= 2
			? { action: "cities", search: search.trim() }
			: null,
	);
	const [selectedCode, selectCode] = useState<number>();
	const resolved = useLookup(
		!city && enabled && selectedCode
			? { action: "city", city: selectedCode }
			: null,
	);
	useEffect(() => {
		if (!resolved.city || resolved.city.code !== selectedCode || city) return;
		onChange({ ...d, cdek: { city: resolved.city } });
		selectCode(undefined);
		setFilter("");
	}, [city, d, onChange, selectedCode, resolved.city]);
	const points = useLookup(
		enabled && city && pickup ? { action: "points", city: city.code } : null,
	);
	const filtered = useMemo(
		() => points.points?.filter((p) => matches(p, filter)) ?? [],
		[points.points, filter],
	);
	const selected =
		quotes.offer?.point ?? points.points?.find((p) => p.code === s.point);
	const update = (cdek: Delivery["cdek"]) => onChange({ ...d, cdek });
	const pick = (point: Point) => {
		update({ city, point: point.code });
		setMap(false);
	};
	return (
		<div
			className={styles.picker + " ym-hide-content"}
			id="cdek-choice"
			tabIndex={-1}
		>
			{!enabled ? (
				<p role="alert">
					{flags.reason || "СДЭК недоступен для этого способа получения."}
				</p>
			) : (
				<>
					{!city ? (
						<>
							<TextField
								label="Населённый пункт СДЭК"
								value={search}
								maxLength={80}
								onChange={(e) => {
									selectCode(undefined);
									setSearch(e.target.value);
								}}
								placeholder="Введите от двух букв"
								required
							/>
							<Feedback state={cities} />
							<Feedback state={resolved} />
							{cities.cities?.length === 0 && (
								<p>Нет совпадений. Уточните название.</p>
							)}
							<div className={styles.list}>
								{cities.cities?.map((c) => (
									<button
										type="button"
										key={c.code}
										onClick={() => {
											selectCode(c.code);
										}}
									>
										{[c.label, "№ " + c.code].filter(Boolean).join(" · ")}
									</button>
								))}
							</div>
						</>
					) : (
						<>
							<p>
								{[city.city, city.district, city.region]
									.filter(Boolean)
									.join(", ")}{" "}
								·{" "}
								<button
									type="button"
									onClick={() => {
										update({});
										setMap(false);
									}}
								>
									Изменить город
								</button>
							</p>
							{pickup && (
								<>
									{s.point ? (
										<div>
											{selected ? (
												<PointInfo point={selected} />
											) : (
												<p>
													{s.point} ·{" "}
													{points.pending
														? "Проверяем пункт…"
														: "Проверьте доступность пункта"}
												</p>
											)}
											<button type="button" onClick={() => update({ city })}>
												Изменить ПВЗ
											</button>
										</div>
									) : (
										<>
											<Feedback state={points} />
											{points.points && (
												<>
													<TextField
														label="Поиск ПВЗ"
														value={filter}
														onChange={(e) => setFilter(e.target.value)}
														placeholder="Улица, название или код"
													/>
													{flags.mapKey && (
														<>
															<button
																type="button"
																aria-pressed={map}
																onClick={() => setMap(!map)}
															>
																{map
																	? "Скрыть карту"
																	: "Загрузить Яндекс Карты"}
															</button>
															{!map && (
																<small>
																	При открытии карты браузер подключится к
																	Яндексу и передаст IP-адрес. Можно выбрать
																	пункт по списку.
																</small>
															)}
															{map && (
																<PointMap
																	points={filtered}
																	onPick={pick}
																	apiKey={flags.mapKey}
																/>
															)}
														</>
													)}
													{!filtered.length && (
														<p>
															Подходящих пунктов нет. Измените поиск или способ
															получения.
														</p>
													)}
													<div className={styles.list}>
														{filtered.map((p) => (
															<button
																type="button"
																key={p.code}
																onClick={() => pick(p)}
															>
																<PointInfo point={p} />
															</button>
														))}
													</div>
												</>
											)}
										</>
									)}
								</>
							)}
						</>
					)}
					<Feedback state={quotes} />
					{quotes.expired && (
						<p role="status">
							Предыдущая оценка истекла. Проверьте обновлённые условия перед
							подтверждением.
						</p>
					)}
					{quotes.offers && (
						<>
							{s.tariff && !quotes.offer && (
								<p role="alert">
									Прежний тариф недоступен. Выберите условия заново.
								</p>
							)}
							<div className={styles.offers}>
								{quotes.offers.map((o) =>
									o.price ? (
										<button
											type="button"
											key={o.ticket}
											aria-pressed={o === quotes.offer}
											onClick={() => update({ ...s, tariff: o.price?.code })}
										>
											<strong>
												{o.price.name} ·{" "}
												{o.price.amount.toLocaleString("ru-RU")} ₽
												{o === quotes.offer && " · Выбран"}
											</strong>
											<small>
												{o.price.term &&
													o.price.term + " после передачи в СДЭК"}
											</small>
										</button>
									) : (
										<div key={o.ticket} className={styles.manual}>
											<div role="status">
												<strong>Стоимость доставки уточнит менеджер</strong>
												<p>
													Вы можете оформить заказ сейчас. Менеджер рассчитает
													стоимость доставки и согласует её с вами перед
													выставлением счёта.
												</p>
											</div>
											<CheckboxRow
												checked={!!quotes.delivery.cdek?.ticket}
												onChange={(checked) => {
													if (s.tariff) update({ ...s, tariff: undefined });
													quotes.accept(checked ? o.ticket : "");
												}}
											>
												Я согласен оформить заказ с последующим уточнением
												стоимости доставки.
											</CheckboxRow>
											<button type="button" onClick={quotes.retry}>
												Повторить расчёт
											</button>
										</div>
									),
								)}
							</div>
							{quotes.offer?.preparation && (
								<p>Подготовка заказа · {quotes.offer.preparation}</p>
							)}
							{quotes.offers.some((o) => o.price) && (
								<small>
									{d.includeShippingInInvoice &&
										"Стоимость доставки в счёте округляем вверх до сотни рублей. "}
									Стоимость и возможность доставки подтвердит менеджер.
								</small>
							)}
						</>
					)}
					{error && (
						<p role="alert">
							{quotes.offer?.price === null && !quotes.delivery.cdek?.ticket
								? "Подтвердите согласие на уточнение стоимости доставки."
								: error}
						</p>
					)}
				</>
			)}
		</div>
	);
}
