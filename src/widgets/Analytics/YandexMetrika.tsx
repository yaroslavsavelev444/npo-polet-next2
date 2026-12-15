"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
	getMetrikaPageUrl,
	metrikaPath,
} from "@/modules/analytics/lib/metrika-url";

declare global {
	interface Window {
		ym?: (counterId: number, action: string, ...args: unknown[]) => void;
	}
}

// Читаем process.env напрямую, а не через src/env.ts: тот на старте валидирует
// и СЕРВЕРНУЮ схему (PAYLOAD_SECRET, DATABASE_URI), которой в браузере нет, и
// бросает "Invalid server environment variables". Next всё равно инлайнит
// NEXT_PUBLIC_*-переменные в клиентский бандл на этапе сборки, но только при
// статичном обращении к process.env.NEXT_PUBLIC_YM_ID — деструктуризация или
// динамический ключ не сработают.
const YM_ID = process.env.NEXT_PUBLIC_YM_ID;

/**
 * Счётчик Яндекс.Метрики.
 *
 * Без NEXT_PUBLIC_YM_ID не рендерится вообще — это штатный режим для dev и
 * превью-стендов (не ошибка конфигурации): иначе они слали бы хиты в боевой
 * счётчик и портили статистику.
 */
export function YandexMetrika() {
	const [ready, setReady] = useState(false);
	const pathname = usePathname();
	const privateDocuments =
		pathname === "/profile/documents" ||
		pathname === "/orders" ||
		pathname.startsWith("/orders/");

	useLayoutEffect(() => {
		if (!YM_ID || !ready || privateDocuments || !window.ym) return;
		const id = Number(YM_ID);
		window.ym(id, "init", {
			defer: true,
			clickmap: true,
			trackLinks: true,
			accurateTrackBounce: true,
			webvisor: true,
			ecommerce: "dataLayer",
		});
		return () => window.ym?.(id, "destruct");
	}, [privateDocuments, ready]);

	if (!YM_ID || privateDocuments) return null;

	return (
		<>
			<Script
				id="yandex-metrika"
				strategy="afterInteractive"
				onReady={() => setReady(true)}
			>
				{`
          (function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
          m[i].l=1*new Date();
          for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}
          k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})
          (window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");

        `}
			</Script>
			{/*
        useSearchParams внутри требует Suspense-границы: без неё Next при сборке
        роняет любую страницу, которую иначе отрендерил бы статически
        ("useSearchParams should be wrapped in a suspense boundary").
      */}
			<Suspense fallback={null}>{ready && <MetrikaPageViews />}</Suspense>
		</>
	);
}

/**
 * Досылает просмотр страницы при клиентской навигации.
 *
 * При defer: true отправляет также первый просмотр, когда очередь ym готова.
 * Из URL передаёт только параметры атрибуции.
 */
function MetrikaPageViews() {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const pageUrl = getMetrikaPageUrl(pathname, searchParams);
	const previousPage = useRef<string>(null);

	useEffect(() => {
		if (!YM_ID || typeof window.ym !== "function") return;
		if (previousPage.current === pageUrl) return;

		const from = previousPage.current ?? document.referrer;
		const referrer = from ? new URL(from, window.location.origin) : null;
		const referer = referrer
			? referrer.origin === window.location.origin
				? metrikaPath(referrer.pathname)
				: referrer.origin
			: "";

		window.ym(Number(YM_ID), "hit", pageUrl, { referer });
		previousPage.current = pageUrl;
	}, [pageUrl]);

	return null;
}
