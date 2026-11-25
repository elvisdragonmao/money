import { z } from "zod";

export const syncMethodsSchema = z.record(z.string(), z.enum(["browser", "report", "api", "external"]));
export type SyncMethods = z.infer<typeof syncMethodsSchema>;

export const syncChallengeSchema = z.object({
	id: z.string(),
	source: z.string(),
	kind: z.enum(["sms", "image", "app"]),
	expiresAt: z.number()
});
export type SyncChallenge = z.infer<typeof syncChallengeSchema>;
export const syncJobSchema = z.discriminatedUnion("status", [
	z.object({ id: z.string(), status: z.literal("running"), challenges: z.array(syncChallengeSchema) }),
	z.object({ id: z.string(), status: z.literal("done"), result: z.string(), count: z.number().int().nonnegative(), detail: z.string().optional() }),
	z.object({ id: z.string(), status: z.literal("failed") })
]);
export type SyncJob = z.infer<typeof syncJobSchema>;
