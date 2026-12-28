/* eslint-disable @typescript-eslint/no-explicit-any */
/* Minimal in-memory stand-in for the Supabase query builder, enough for engine tests. */
import { randomUUID } from "node:crypto";
import { fixedAccount, SHARED } from "../src/lib/account-scope";
import { storage } from "./fake-storage";

type Row = Record<string, any>;
export const tables: Record<string, Row[]> = {};
let seq = 1;

const defaults: Record<string, () => Row> = {
  contacts: () => ({ id: randomUUID(), unsubscribe_token: randomUUID(), tags: [], custom: {}, newsletter_status: "none", email: null, name: null, is_follower: null, created_at: new Date().toISOString() }),
  runs: () => ({ id: randomUUID(), status: "active", step_index: 0, waiting_for: null, attempts: 0, data: {}, comment_id: null, media_id: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
  automations: () => ({ id: randomUUID() }),
};

/** Like @> in Postgres: everything in part is somewhere in whole. */
function holds(whole: any, part: any): boolean {
  if (Array.isArray(part)) return Array.isArray(whole) && part.every((p) => whole.some((w) => holds(w, p)));
  if (part && typeof part === "object") return !!whole && typeof whole === "object" && Object.entries(part).every(([k, v]) => holds(whole[k], v));
  return whole === part;
}

class Q {
  filters: ((r: Row) => boolean)[] = [];
  op: "select" | "insert" | "update" | "delete" = "select";
  payload: any;
  wantSingle = 0; // 1 single, 2 maybeSingle
  returning = false;
  head = false;
  count = false;
  lim = Infinity;
  ord: [string, boolean][] = [];
  constructor(public t: string, public split = true) { tables[t] ||= []; tables.account_settings ||= []; }
  select(_c?: string, o?: { count?: string; head?: boolean }) { if (this.op !== "select") this.returning = true; if (o?.head) this.head = true; if (o?.count) this.count = true; return this; }
  insert(p: any) { this.op = "insert"; this.payload = p; return this; }
  update(p: any) { this.op = "update"; this.payload = JSON.parse(JSON.stringify(p)); /* like the real client: what is undefined is not sent */ return this; }
  delete(o?: any) { this.op = "delete"; if (o?.count) this.count = true; return this; }
  eq(k: string, v: any) { this.filters.push((r) => r[k] === v); return this; }
  neq(k: string, v: any) { this.filters.push((r) => r[k] !== v); return this; }
  in(k: string, v: any[]) { this.filters.push((r) => v.includes(r[k])); return this; }
  is(k: string, v: any) { this.filters.push((r) => (r[k] ?? null) === v); return this; }
  not(k: string, _op: string, v: any) { this.filters.push((r) => (r[k] ?? null) !== v); return this; }
  lt(k: string, v: any) { this.filters.push((r) => r[k] < v); return this; }
  lte(k: string, v: any) { this.filters.push((r) => r[k] <= v); return this; }
  contains(k: string, v: any) { this.filters.push((r) => holds(r[k], v)); return this; }
  gte(k: string, v: any) { this.filters.push((r) => r[k] >= v); return this; }
  order(k: string, o?: { ascending?: boolean }) { this.ord.push([k, o?.ascending !== false]); return this; }
  limit(n: number) { this.lim = n; return this; }
  from = 0;
  range(a: number, b: number) { this.from = a; this.lim = b - a + 1; return this; }
  single() { this.wantSingle = 1; return this; }
  maybeSingle() { this.wantSingle = 2; return this; }
  then(res: (v: any) => any, rej?: any) { return Promise.resolve(this.run()).then(res, rej); }
  run() {
    // The same split as src/lib/account-scope.ts. Rows without an account are from before there were more: account 1.
    const account = fixedAccount() ?? 1;
    if (this.split && !SHARED.includes(this.t)) {
      if (this.t === "settings") {
        if (account > 1) { this.t = "account_settings"; this.filters = [(r) => r.id === account]; }
      } else {
        this.filters.push((r) => (r.account ?? 1) === account);
        if (this.op === "insert") this.payload = Array.isArray(this.payload) ? this.payload.map((p: Row) => ({ ...p, account })) : { ...this.payload, account };
      }
    }
    const rows = tables[this.t];
    const match = (r: Row) => this.filters.every((f) => f(r));
    let out: Row[] = [];
    if (this.op === "insert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const p of list) {
        if (this.t === "contacts" && rows.some((r) => r.igsid === p.igsid && (r.account ?? 1) === (p.account ?? 1))) return { data: null, error: { code: "23505", message: "dup" } };
        if (this.t === "webhook_events" && p.dedupe_key && rows.some((r) => r.dedupe_key === p.dedupe_key)) return { data: null, error: { code: "23505", message: "dup" } };
        const row = { ...(defaults[this.t]?.() || {}), id: defaults[this.t] ? undefined : seq++, created_at: new Date().toISOString(), ...p };
        if (row.id === undefined) row.id = defaults[this.t]!().id;
        rows.push(row);
        out.push(row);
      }
    } else if (this.op === "update") {
      for (const r of rows.filter(match)) { Object.assign(r, this.payload); out.push(r); }
    } else if (this.op === "delete") {
      out = rows.filter(match);
      tables[this.t] = rows.filter((r) => !match(r));
    } else {
      out = rows.filter(match);
      for (const [k, asc] of [...this.ord].reverse()) out = [...out].sort((a, b) => (a[k] === b[k] ? 0 : a[k] > b[k] ? 1 : -1) * (asc ? 1 : -1));
      out = out.slice(this.from, this.from + this.lim);
    }
    const copy = out.map((r) => structuredClone(r));
    if (this.wantSingle) {
      if (!copy.length) return this.wantSingle === 1 ? { data: null, error: { message: "no rows" } } : { data: null, error: null };
      return { data: copy[0], error: null };
    }
    return { data: this.head ? null : copy, error: null, count: copy.length };
  }
}

export function db() {
  return { from: (t: string) => new Q(t), rpc: async () => ({ data: [], error: null }), storage };
}
export function allDb() {
  return { from: (t: string) => new Q(t, false) };
}
