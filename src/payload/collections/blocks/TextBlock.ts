import type { Block } from "payload";
// import { lexicalEditor } from '@payloadcms/richtext-lexical'

export const TextBlock: Block = {
	slug: "text",
	labels: { singular: "Текст", plural: "Тексты" },

	fields: [
		{
			name: "content",
			type: "textarea",
			label: "Содержимое",
			// editor: lexicalEditor(),
			required: true,
		},
	],
};
