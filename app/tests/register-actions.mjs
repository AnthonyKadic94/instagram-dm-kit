// Next to register.mjs, for tests that call the server actions of the dashboard.
import { registerHooks } from "node:module";
const signedIn = new URL("./signed-in.ts", import.meta.url).href;
registerHooks({
  resolve: (specifier, context, next) => next(["@/lib/auth", "@/lib/supabase/server", "next/cache", "next/headers"].includes(specifier) ? signedIn : specifier, context),
});
