export function adminUrl(path: string, appUrl: string): string {
	const adminHost = process.env.ADMIN_HOSTNAME;
	return new URL(path, adminHost ? `https://${adminHost}` : appUrl).href;
}
