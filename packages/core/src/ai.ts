import { z } from "zod";

export const aiProviderSchema = z.enum(["off", "codex", "openai"]);
export type AiProvider = z.infer<typeof aiProviderSchema>;
export const modelCatalogSchema = z.object({
	models: z.array(
		z.object({
			id: z.string(),
			label: z.string(),
			efforts: z.array(z.string()),
			defaultEffort: z.string().optional(),
			recommended: z.boolean().optional()
		})
	)
});
export type Model = z.infer<typeof modelCatalogSchema>["models"][number];
