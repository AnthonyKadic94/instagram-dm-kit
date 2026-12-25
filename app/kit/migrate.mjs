// Brings the database to this version: every file in supabase/migrations that wasn't run yet, in order, each one completely or
// not at all. What was run is written down in the table app_migrations. The app compares that with what it needs (src/lib/update.ts).
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FIRST = "001_init.sql"; // apps from before app_migrations have only this one
const KEEP = 3;

/** What could lose data or break the version that is still online. A new version may add things, not take them away. @param {string} sql */
export function risky(sql) {
  const code = sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const found = [
    [/\bdrop\s+(table|column|schema|view|type|database|function)\b/i, "removes something"],
    [/\balter\s+table\b[^;]*\bdrop\b/i, "removes something from a table"],
    [/\brename\b/i, "renames something"],
    [/\btruncate\b|\bdelete\s+from\b/i, "deletes rows"],
    [/\balter\s+(column\s+)?\w+\s+(set\s+data\s+)?type\b/i, "changes the kind of a column"],
    [/\bset\s+not\s+null\b/i, "makes a column required"],
    [/\bdisable\s+row\s+level\s+security\b|\bcreate\s+policy\b/i, "changes who can read the data"],
    [/\bgrant\b[^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i, "gives the public access"],
    [/\bsecurity\s+definer\b/i, "makes a function with extra rights"],
    [/\b(http_get|http_post|dblink|pg_net|net\.http)\b/i, "lets the database contact other computers"],
  ];
  return found.filter(([r]) => r.test(code)).map(([, why]) => why);
}

/** @param {import("pg").Client} client @param {string} dir where the safety copy goes. The Instagram token stays out of it. */
async function safetyCopy(client, dir) {
  const { rows } = await client.query("select tablename from pg_tables where schemaname = 'public' order by 1");
  const all = {};
  for (const { tablename: t } of rows) {
    const r = await client.query(`select to_jsonb(x) as row from public."${t.replace(/"/g, '""')}" x`);
    all[t] = r.rows.map(({ row }) => { if (t === "settings") delete row.access_token; return row; });
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `database-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(all), { mode: 0o600 });
  const back = JSON.parse(readFileSync(file, "utf8"));
  for (const t in all) if (back[t]?.length !== all[t].length) throw new Error("The safety copy isn't complete, so nothing was changed.");
  for (const old of readdirSync(dir).filter((f) => /^database-.*\.json$/.test(f)).sort().slice(0, -KEEP)) rmSync(join(dir, old));
  return file;
}

/**
 * One owner, one login: once there is a user, the database refuses new ones. Supabase lets anyone sign up otherwise. Such a stranger
 * couldn't see anything, but doesn't belong there either. @param {import("pg").Client} client
 */
export async function closeSignups(client) {
  await client.query(`
    create or replace function public.app_one_owner() returns trigger language plpgsql security definer set search_path = '' as $$
    begin
      if exists (select 1 from auth.users) then raise exception 'This app has one owner. New accounts are closed.'; end if;
      return new;
    end $$;
    revoke all on function public.app_one_owner() from public;
    do $$ begin
      if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.app_one_owner() from anon, authenticated; end if;
      if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then grant execute on function public.app_one_owner() to supabase_auth_admin; end if;
    end $$;
    drop trigger if exists app_one_owner on auth.users;
    create trigger app_one_owner before insert on auth.users for each row execute function public.app_one_owner();`);
}

/**
 * @param {import("pg").Client} client @param {{ migrations: string; copies: string }} dirs
 * @returns {Promise<{ did: string[]; copy: string }>}
 */
export async function migrate(client, { migrations, copies }) {
  const has = async (t) => !!(await client.query("select to_regclass($1) as t", [`public.${t}`])).rows[0].t;
  const [old, book] = [await has("settings"), await has("app_migrations")];
  const done = new Set(book ? (await client.query("select name from app_migrations")).rows.map((r) => r.name) : old ? [FIRST] : []);
  const todo = readdirSync(migrations).filter((f) => f.endsWith(".sql") && !done.has(f)).sort();
  if (book && !todo.length) return { did: [], copy: "" };
  const copy = old && todo.length ? await safetyCopy(client, copies) : "";
  // Closed to the public, like every other table.
  await client.query("create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now()); alter table app_migrations enable row level security; revoke all on app_migrations from public;");
  await client.query("do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on app_migrations to service_role; end if; if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on app_migrations from anon, authenticated; end if; end $$");
  for (const name of done) await client.query("insert into app_migrations (name) values ($1) on conflict do nothing", [name]);
  for (const name of todo) {
    await client.query("begin");
    try {
      await client.query(readFileSync(join(migrations, name), "utf8"));
      await client.query("insert into app_migrations (name) values ($1)", [name]);
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      throw new Error(`${name} didn't work, and was undone: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { did: todo, copy };
}
