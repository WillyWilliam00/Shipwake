import { z } from "zod";

/** The steps of /setup and /settings, in order. */
export const STEPS = ["requirements", "account", "repos", "branches", "skills", "history"] as const;

/** `?step=` of /setup and /settings: 1 to the number of steps. */
export const setupSearch = z.object({
  step: z.number().int().min(1).max(STEPS.length).default(1).catch(1),
});
