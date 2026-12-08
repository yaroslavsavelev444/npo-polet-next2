import type { Block } from "payload";

export const HeadingBlock: Block = {
	slug: "heading",
	labels: { singular: "Заголовок", plural: "Заголовки" },

	fields: [
		{
			name: "text",
			type: "text",
			label: "Текст",
			required: true,
		},
	],
};
