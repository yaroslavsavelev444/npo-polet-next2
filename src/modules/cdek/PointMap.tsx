"use client";
import { useEffect, useRef, useState } from "react";
import type { Point } from "./domain";
import styles from "./Picker.module.css";

type Marker = { events: { add: (name: string, handler: () => void) => void } };
type Cluster = {
	add: (m: Marker[]) => void;
	getBounds: () => number[][] | null;
};
type Maps = {
	ready: (cb: () => void) => void;
	Map: new (
		node: HTMLElement,
		options: object,
	) => {
		geoObjects: { add: (c: Cluster) => void };
		destroy: () => void;
		setBounds: (b: number[][], options: object) => void;
	};
	Placemark: new (coords: number[]) => Marker;
	Clusterer: new () => Cluster;
};
let loading: Promise<Maps> | undefined;
function maps(key: string) {
	loading ??= new Promise<Maps>((resolve, reject) => {
		const script = document.createElement("script");
		script.src =
			"https://api-maps.yandex.ru/2.1/?lang=ru_RU&apikey=" +
			encodeURIComponent(key);
		const timer = setTimeout(reject, 10000);
		script.onerror = () => reject();
		script.onload = () => {
			const api = (window as Window & { ymaps?: Maps }).ymaps;
			api?.ready(() => {
				clearTimeout(timer);
				resolve(api);
			});
		};
		document.head.append(script);
	}).catch((e) => {
		loading = undefined;
		throw e;
	});
	return loading;
}
export function PointMap({
	points,
	apiKey,
	onPick,
}: {
	points: Point[];
	apiKey: string;
	onPick: (p: Point) => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const callback = useRef(onPick);
	useEffect(() => {
		callback.current = onPick;
	}, [onPick]);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node) return;
		let active = true,
			map: InstanceType<Maps["Map"]> | undefined;
		maps(apiKey)
			.then((api) => {
				if (!active) return;
				const pins = points.flatMap((p) =>
					p.lat != null && p.lon != null ? [{ coords: [p.lat, p.lon], p }] : [],
				);
				if (!pins.length) {
					setFailed(true);
					return;
				}
				setFailed(false);
				map = new api.Map(node, {
					center: pins[0].coords,
					zoom: 14,
					controls: ["zoomControl"],
				});
				const cluster = new api.Clusterer();
				cluster.add(
					pins.map(({ coords, p }) => {
						const pin = new api.Placemark(coords);
						pin.events.add("click", () => callback.current(p));
						return pin;
					}),
				);
				map.geoObjects.add(cluster);
				const bounds = cluster.getBounds();
				if (bounds && pins.length > 1)
					map.setBounds(bounds, { checkZoomRange: true, zoomMargin: 35 });
			})
			.catch(() => {
				if (active) setFailed(true);
			});
		return () => {
			active = false;
			map?.destroy();
		};
	}, [apiKey, points]);
	return (
		<>
			{failed && (
				<p role="status">Карта недоступна. Выберите пункт в списке.</p>
			)}
			<div ref={ref} className={styles.map} hidden={failed} />
		</>
	);
}
