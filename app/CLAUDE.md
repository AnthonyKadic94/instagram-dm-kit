@AGENTS.md

# Instagram comment-to-DM app (one owner, self-hosted)

- **Not set up yet?** (`.env.local` is missing, or `node kit/setup.mjs check` reports FIX.) Follow `SETUP.md` from the top. **"Connect my Instagram":** go on with Part 2 there.
- The owner is probably not a developer: use short sentences, exact button names and one action at a time.
- Never ask for passwords, tokens or secrets in the chat, never print `.env.local`, and never commit or upload it.
- Flow engine: `src/lib/engine.ts` (what comes in), `engine-run.ts` (the steps and retries), `engine-send.ts`, `engine-data.ts`. Step types: `src/lib/types.ts`. Editor: `src/app/(dashboard)/automations/[id]/editor.tsx`, with the fields per step in `step-fields.tsx` and `steps.ts`.
- Database: `supabase/migrations/`. Row Level Security is on with no policies on purpose. Never add public policies. A change is a new file there, never an edit of an old one, and it only adds things. `node kit/setup.mjs migrate` runs it after a safety copy.
- Every dashboard page and server action goes through `requireOwner()`; owner-only API routes check the login themselves.
- After changes run `npm test` and `npx next typegen && npx tsc --noEmit`. Put a new version online with `node kit/setup.mjs deploy`, after asking the owner.
- **"Update my app"** (or "my Instagram DM app"): follow "Updates" in SETUP.md: a short list of what is new, one question, nothing more. **The app's folder can't be found:** SETUP.md, "The folder is gone".
- **A step of the setup or an update fails:** SETUP.md, "When a step fails". Repair only the copy that `node kit/repair.mjs start` makes, inside the limits there, and ask the owner first.
- **Before you change any code**, run `node kit/update.mjs` to see if there is a newer version, and offer to install that first. Tell the owner that after a change of their own, you combine each update by hand.
- Contacts are personal data: don't paste contact lists into other services.
- Library (files, links, ready-made messages): `src/lib/library.ts`. It lives in the private storage bucket `library`, which the app creates itself; there is no database table. Public address: `/f/<id>`.
