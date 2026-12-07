import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 3114;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
	testDir: "./specs",
	testMatch: "metrika-privacy.spec.ts",
	outputDir: ".output/metrika",
	workers: 1,
	timeout: 90_000,
	expect: { timeout: 15_000 },
	use: { ...devices["Desktop Chrome"], baseURL },
	webServer: {
		command: `node_modules/.bin/next dev --hostname localhost --port ${port}`,
		cwd: path.resolve(__dirname, "../.."),
		url: baseURL,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
		env: {
			EMAIL_ENABLED: "false",
			NEXT_PUBLIC_APP_URL: baseURL,
			NEXT_PUBLIC_YM_ID: "0",
		},
	},
});
