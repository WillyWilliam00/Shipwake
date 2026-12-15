import { z } from "zod";

/** Response of `GET /api/health`. */
export const healthSchema = z.object({
  status: z.literal("ok"),
});

export type Health = z.infer<typeof healthSchema>;
