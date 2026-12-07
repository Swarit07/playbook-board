import type { Database } from "../../types/database";

export type Label = Database["public"]["Tables"]["labels"]["Row"];
export type { LabelColor } from "../../lib/colors";
