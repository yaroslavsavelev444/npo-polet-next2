import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StorefrontDocument } from "../(frontend)/StorefrontDocument";

export { viewport } from "../(frontend)/StorefrontDocument";

export const metadata: Metadata = {
	title: "Авторизация",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

// Из другого корневого layout сюда открывается новый документ без счётчика.
export default function PasswordResetLayout({
	children,
}: {
	children: ReactNode;
}) {
	return <StorefrontDocument>{children}</StorefrontDocument>;
}
