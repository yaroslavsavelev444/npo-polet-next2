import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3266";
const db = new URL(process.env.DATABASE_URI!);
if (
	db.hostname !== "127.0.0.1" ||
	db.pathname !== "/cdek" ||
	process.env.EMAIL_ENABLED !== "false"
)
	throw Error("Only disposable local cdek DB");
export default defineConfig({
	testDir: __dirname,
	testMatch: /cdek\.spec\.ts/,
	outputDir: path.join(__dirname, ".output", "cdek"),
	workers: 1,
	timeout: 85000,
	expect: { timeout: 12000 },
	use: {
		baseURL,
		storageState: path.join(__dirname, ".auth/state.json"),
		locale: "ru-RU",
		actionTimeout: 14000,
		screenshot: "only-on-failure",
		serviceWorkers: "block",
	},
	projects: [
		{ name: "desktop", use: devices["Desktop Chrome"] },
		{
			name: "mobile",
			use: { ...devices["Pixel 7"], viewport: { width: 360, height: 800 } },
		},
	],
});
