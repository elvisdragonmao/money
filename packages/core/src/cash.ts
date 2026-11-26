import { z } from "zod";
export const cashSnapshotSchema = z.object({
	accountLabel: z.string().min(1),
	assets: z.number().finite().nonnegative(),
	available: z.number().finite().nonnegative(),
	borrowed: z.number().finite().nonnegative(),
	creditLimit: z.number().finite().nonnegative(),
	complete: z.boolean(),
	at: z.string()
});
