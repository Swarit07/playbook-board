import * as z from "zod";
import { TASK_STATUSES } from "./types";

/** Mirrors the database's check constraints. The database stays the authority. */
export const taskStatusSchema = z.enum(TASK_STATUSES);

export const taskTitleSchema = z.string().trim().min(1).max(200);

export const createTaskInputSchema = z.object({ status: taskStatusSchema });

export const moveTaskInputSchema = z.object({
  id: z.uuid(),
  status: taskStatusSchema,
  position: z.number(),
});

export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;
