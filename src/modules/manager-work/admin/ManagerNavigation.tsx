"use client";

import { Link, useAuth, useNav, useWindowInfo } from "@payloadcms/ui";
import { usePathname } from "next/navigation";
import { workSectionKeys, workSections } from "../sections";
import { useManagerWork } from "./ManagerWorkProvider";
import styles from "./manager-work.module.css";

export function ManagerNavigation() {
	const { user } = useAuth();
	const pathname = usePathname();
	const counts = useManagerWork()?.counts;
	const { setNavOpen } = useNav();
	const { breakpoints } = useWindowInfo();

	if (user?.collection !== "admins") return null;
	return (
		<section className={styles.navigation} aria-label="Работа менеджера">
			<h2 className={styles.heading}>Работа менеджера</h2>
			{workSectionKeys.map((section) => {
				const { label, path } = workSections[section];
				const active = pathname === path || pathname?.startsWith(`${path}/`);
				const count = counts?.[section] ?? 0;
				return (
					<Link
						key={section}
						href={path}
						onClick={() => {
							if (breakpoints.m) setNavOpen(false);
						}}
						className={`nav__link ${styles.link}`}
						aria-current={active ? "page" : undefined}
						aria-label={
							count > 0 ? `${label}, непрочитанных записей: ${count}` : label
						}
					>
						<span>{label}</span>
						{count > 0 && (
							<span className={styles.badge} aria-hidden="true">
								{count > 99 ? "99+" : count}
							</span>
						)}
					</Link>
				);
			})}
		</section>
	);
}
