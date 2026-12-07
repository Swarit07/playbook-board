import { supabase } from "../../../lib/supabase";

/**
 * The Supabase client. Board data is only read under the session gate, which renders nothing
 * when the client is missing, so reaching the throw means a component was mounted outside it.
 */
export function boardClient() {
  if (!supabase.ok)
    throw new Error("Board data was requested without a configured Supabase client");
  return supabase.client;
}
