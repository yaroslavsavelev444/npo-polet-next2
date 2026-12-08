import type { Block } from "payload";

export const LinkBlock: Block = {
	slug: "link",
	labels: { singular: "Ссылка", plural: "Ссылки" },

	fields: [
		{
			name: "label",
			type: "text",
			label: "Подпись",
			required: true,
		},

		{
			name: "url",
			type: "text",
			label: "Адрес ссылки",
			required: true,
		},
	],
};
