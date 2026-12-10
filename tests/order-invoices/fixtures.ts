export function invoicePdf(): Buffer {
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>",
	];
	let body = "%PDF-1.4\n";
	const offsets = objects.map((object, index) => {
		const offset = body.length;
		body += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return offset;
	});
	return Buffer.from(
		[
			body,
			`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
			...offsets.map(
				(offset) => `${String(offset).padStart(10, "0")} 00000 n \n`,
			),
			`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`,
		].join(""),
	);
}
