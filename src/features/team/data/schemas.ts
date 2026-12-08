import * as z from "zod";
import { LABEL_COLORS } from "../../../lib/colors";
import { LABEL_NAME_MAX, MEMBER_NAME_MAX } from "../../../lib/names";
import { storable, UNSAVABLE_TEXT } from "../../../lib/storable";

/*
 * Mirrors the database's checks for team_members and labels; the database stays the authority.
 * Names are trimmed and counted in code points, as char_length counts them, and a name the
 * database cannot store is refused with UNSAVABLE_TEXT. Nothing else is accepted, so `user_id`
 * can never be sent.
 */

const nameSchema = (max: number) =>
  z
    .string()
    .trim()
    .refine(storable, { error: UNSAVABLE_TEXT })
    .refine((name) => {
      const length = Array.from(name).length;
      return length >= 1 && length <= max;
    });

export const colorSchema = z.enum(LABEL_COLORS);

export const memberNameSchema = nameSchema(MEMBER_NAME_MAX);
export const labelNameSchema = nameSchema(LABEL_NAME_MAX);

const newRowSchema = (name: z.ZodType<string>) =>
  z.object({ id: z.uuid(), name, color: colorSchema }).strict();

export const newMemberSchema = newRowSchema(memberNameSchema);
export const newLabelSchema = newRowSchema(labelNameSchema);

const ids = z.array(z.uuid()).transform((list) => [...new Set(list)]);

/** A change to a task's members or labels: the selection after it, and as it was shown. */
export const joinChangeSchema = z.object({ taskId: z.uuid(), next: ids, shown: ids });

export type NewNamedRow = z.infer<typeof newMemberSchema>;
export interface NamedRowPatch {
  name?: string;
  color?: z.infer<typeof colorSchema>;
}
