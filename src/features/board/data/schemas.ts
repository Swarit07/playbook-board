import * as z from "zod";
import { storable, UNSAVABLE_TEXT } from "../../../lib/storable";
import { TASK_STATUSES } from "./types";

/** Mirrors the database's check constraints. The database stays the authority. */
export const taskStatusSchema = z.enum(TASK_STATUSES);

/** Text the database cannot store (U+0000, a lone surrogate) is refused with UNSAVABLE_TEXT. */
export const taskTitleSchema = z
  .string()
  .trim()
  .refine(storable, { error: UNSAVABLE_TEXT })
  .min(1)
  .max(200);

/**
 * Descriptions: up to 4000 characters, as the database checks a new or changed one. Counted as code
 * points of the text as sent, untrimmed, the way `char_length` counts it.
 */
export const DESCRIPTION_MAX = 4000;

export const descriptionFits = (text: string) => Array.from(text).length <= DESCRIPTION_MAX;

export const taskDescriptionSchema = z
  .string()
  .refine(storable, { error: UNSAVABLE_TEXT })
  .refine(descriptionFits)
  .nullable();

export const createTaskInputSchema = z.object({ status: taskStatusSchema });

export const moveTaskInputSchema = z.object({
  id: z.uuid(),
  status: taskStatusSchema,
  position: z.number(),
});

export const taskPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);

/**
 * The columns the drawer edits. A calendar date only, no time. The status is not here: a status
 * change is a move, so the card gets a position at the bottom of its new column. Anything else,
 * such as `user_id`, `number` or `position`, is refused.
 */
export const taskPatchSchema = z
  .object({
    title: taskTitleSchema,
    priority: taskPrioritySchema,
    due_date: z.iso.date().nullable(),
    description: taskDescriptionSchema,
  })
  .partial()
  .strict();

export const updateTaskInputSchema = z.object({ id: z.uuid(), patch: taskPatchSchema });

/**
 * The sample board's rows, checked before they are sent. The browser picks each id; the database
 * sets the guest and the number.
 */
export const sampleRowsSchema = z
  .array(
    z
      .object({
        id: z.uuid(),
        title: taskTitleSchema,
        status: taskStatusSchema,
        priority: taskPrioritySchema,
        due_date: z.iso.date().nullable(),
        description: taskDescriptionSchema,
        position: z.number(),
      })
      .strict(),
  )
  .min(1)
  .max(50);

export type SampleRows = z.infer<typeof sampleRowsSchema>;
export type TaskPatch = z.infer<typeof taskPatchSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;

/** Task ids to leave out of a server check: UUIDs only, as they are written into its filter. */
export const idListSchema = z.array(z.uuid()).min(1);
