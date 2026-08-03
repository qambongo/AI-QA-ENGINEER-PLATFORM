import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

/**
 * Service-role Supabase client. The worker is a trusted server-side module:
 * it may read encrypted credentials (to log in as test personas) and write
 * runs/results/evidence. It must never expose plaintext credentials in
 * results, logs or errors.
 */
export const db = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
