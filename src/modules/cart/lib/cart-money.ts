const whole = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const withKopecks = new Intl.NumberFormat("ru-RU", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

export function formatCartPrice(
	value: number,
	alwaysShowKopecks = false,
): string {
	const rounded = Math.round(value * 100) / 100;
	const format =
		alwaysShowKopecks || !Number.isInteger(rounded) ? withKopecks : whole;
	return `${format.format(rounded).replace(/[ \u202f]/g, "\u00a0")}\u00a0₽`;
}
