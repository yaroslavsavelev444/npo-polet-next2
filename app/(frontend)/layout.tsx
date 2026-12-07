import type { ReactNode } from "react";
import { AnalyticsGate } from "@/modules/cookie-consent/components/AnalyticsGate";
import { StorefrontDocument } from "./StorefrontDocument";

export { generateMetadata, viewport } from "./StorefrontDocument";

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<StorefrontDocument analytics={<AnalyticsGate />}>
			{children}
		</StorefrontDocument>
	);
}
