// Sync hooks apply to both import and require: swap in test doubles.
import { registerHooks } from "node:module";
const fakeDb = new URL("./fake-db.ts", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return next(new URL("./empty.ts", import.meta.url).href, context);
    if (/supabase\/admin(\.ts)?$/.test(specifier)) return next(fakeDb, context);
    return next(specifier, context);
  },
});
