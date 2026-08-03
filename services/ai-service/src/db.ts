import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

/** Service-role client. The AI service is trusted server-side code, but it
 * must never read user_profiles.encrypted_password — permission REASONING
 * uses only the permissions/restrictions arrays. */
export const db = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
