"use client";

import { Button } from "@once-ui-system/core";
import Link from "next/link";
import type { User } from "@/payload-types";
import DropdownMenu from "./DropdownMenu";

interface Props {
	user: User | null;
}

export default function UserMenu({ user }: Props) {
	if (!user) {
		return (
			<Link href="/auth/login">
				<Button variant="secondary" size="s" className="rounded-xl">
					Войти
				</Button>
			</Link>
		);
	}

	return (
		<DropdownMenu
			trigger={user.name || "Профиль"}
			align="right"
			items={[
				{ label: "Профиль", href: "/profile" },
				{ label: "Мои заказы", href: "/orders" },
				{ label: "Мои документы", href: "/profile/documents" },
				{ label: "Мои отзывы", href: "/profile/reviews" },
				{ label: "Мои обращения", href: "/profile/support" },
			]}
		/>
	);
}
