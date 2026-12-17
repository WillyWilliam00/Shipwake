import { learningPatchSchema, recentQuerySchema, taskPatchSchema } from "@shipwake/shared";
import { Hono } from "hono";
import { z } from "zod";
import { deleteLearning, editLearning, editTask } from "../../services/edit.ts";
import { recent, taskDetail } from "../../services/tasks.ts";
import { ownerOnly, validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** The API's lists replace the current keywords and technologies (the CLI adds and removes). */
function replacing<T extends { keywords?: string[] | undefined; technologies?: string[] | undefined }>(body: T) {
  const { keywords, technologies, ...text } = body;
  return { ...text, keywords: { set: keywords }, technologies: { set: technologies } };
}

export const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Recorded tasks (readers too) and the owner's corrections of tasks and learnings. */
export const taskRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    // the home page: tasks of the recent weeks, grouped by week and repository
    .get("/tasks/recent", validate("query", recentQuerySchema), (c) => {
      const { weeks, before } = c.req.valid("query");
      return c.json(recent(state.db, { weeks, before }));
    })
    .get("/tasks/:id", validate("param", idParam), (c) => c.json(taskDetail(state.db, c.req.valid("param").id)))
    .patch("/tasks/:id", ownerOnly, validate("param", idParam), validate("json", taskPatchSchema), (c) => {
      return c.json(editTask(state.db, c.req.valid("param").id, replacing(c.req.valid("json"))));
    })
    .patch("/learnings/:id", ownerOnly, validate("param", idParam), validate("json", learningPatchSchema), (c) => {
      return c.json(editLearning(state.db, c.req.valid("param").id, replacing(c.req.valid("json"))));
    })
    .delete("/learnings/:id", ownerOnly, validate("param", idParam), (c) =>
      c.json(deleteLearning(state.db, c.req.valid("param").id)),
    );
