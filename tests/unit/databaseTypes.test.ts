import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expectTypeOf, it } from "vitest";
import type { supabase } from "../../src/lib/supabase";
import type { Database } from "../../src/types/database";

type Client = Extract<typeof supabase, { ok: true }>["client"];

describe("the Supabase client type", () => {
  it("is typed with the generated database schema", () => {
    expectTypeOf<Client>().toEqualTypeOf<SupabaseClient<Database>>();
  });
});
