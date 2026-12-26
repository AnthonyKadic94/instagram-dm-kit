import { LinkButton } from "@/components/nav";
import { RevealButton, RevealPage } from "@/components/private";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { SwipeRow } from "@/components/swipe-row";
import { requireOwner } from "@/lib/auth";
import { applyFilter, cleanFilter, FILTERS, gaveConsent, type ContactFilter } from "@/lib/contacts";
import { db } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const SHOWN = 500;

export default async function Contacts(props: PageProps<"/contacts">) {
  await requireOwner();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const filter = cleanFilter(sp.f);
  const count = (f: ContactFilter, search = q) => applyFilter(db().from("contacts").select("id", { count: "exact", head: true }), f, search).then((r) => r.count ?? 0);
  const [{ data }, ...counts] = await Promise.all([
    applyFilter(db().from("contacts").select("id, username, name, email, is_follower, newsletter_status, custom"), filter, q).order("created_at", { ascending: false }).limit(SHOWN),
    ...FILTERS.map((f) => count(f.key)),
  ]);
  const total = counts[FILTERS.findIndex((f) => f.key === filter)];
  const list = data || [];

  const params = (f: string) => new URLSearchParams({ ...(q ? { q } : {}), ...(f !== "all" ? { f } : {}) });

  return (
    <RevealPage className="space-y-4">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h1 className="page-title">Contacts</h1>
        <div className="flex items-center gap-2">
          <RevealButton />
          {!!list.length && <a href={`/api/export/contacts?${params(filter)}`} download className="btn-primary" title="Download the people below as a CSV file"><Download />Download list</a>}
        </div>
      </div>

      <section className="card p-5">
        <h2 className="card-title">Send them a newsletter</h2>
        <p className="mt-1 text-[14px] text-muted">This app only collects emails. Download the list and import it into a mailing service such as Mailchimp. Only email people who gave consent.</p>
      </section>

      <form className="relative">
        {filter !== "all" && <input type="hidden" name="f" value={filter} />}
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
        <input key={q} name="q" type="search" enterKeyHint="search" defaultValue={q} aria-label="Search contacts" placeholder="Search username, name or email" className="input !bg-tint/60 pl-11" />
      </form>

      <div className="card overflow-hidden">
        <nav aria-label="Show" className="flex flex-wrap gap-2 border-b border-line p-3 md:px-5 md:py-4">
          {FILTERS.map((f, i) => (
            <LinkButton key={f.key} href={`/contacts?${params(f.key)}`} scroll={false} aria-current={filter === f.key ? "true" : undefined} className={`flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition active:scale-[0.98] ${filter === f.key ? "bg-ink text-on-ink" : "bg-fill hover:bg-tint/60"}`}>
              {f.label}<span className={`num ${filter === f.key ? "opacity-70" : "text-muted"}`}>{counts[i].toLocaleString("en")}</span>
            </LinkButton>
          ))}
        </nav>

        {!list.length &&
          (q || filter !== "all" ? (
            <EmptyState icon="🔍" title="Nobody found" text={q ? `No contact matches “${q}”. Check the spelling, or show everyone.` : "No contact fits this filter yet."}>
              <LinkButton href="/contacts" className="btn-primary">Show all contacts</LinkButton>
            </EmptyState>
          ) : (
            <EmptyState icon="👥" title="No contacts yet" text="People appear here as soon as they comment a keyword or send you a DM. Turn on an automation to get started.">
              <LinkButton href="/automations" className="btn-primary">Go to automations</LinkButton>
            </EmptyState>
          ))}

        {/* Phone: rows you can swipe. Everything about someone is one tap away. */}
        <ul className="md:hidden">
          {list.map((c) => {
            const name = c.username ? `@${c.username}` : c.name || "Unknown";
            return (
              <SwipeRow key={c.id} id={c.id} name={name}>
                  <LinkButton href={`/contacts/${c.id}`} className="flex items-center gap-3 px-5 py-3.5 transition active:bg-fill">
                    <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium"><span className="private">{name}</span></span>
                      <span className="block break-all text-[13px] text-muted">{c.email ? <span className="private">{c.email}</span> : "no email yet"}</span>
                      {c.is_follower !== null && <span className="block text-[13px] text-muted">{c.is_follower ? "Follows you" : "Doesn’t follow you"}</span>}
                    </span>
                    {c.email && <span className="shrink-0 text-right"><span className="mb-1 block text-[11px] text-muted">Consent</span><Consent status={c.newsletter_status} /></span>}
                  </LinkButton>
              </SwipeRow>
            );
          })}
        </ul>

        {!!list.length && (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full whitespace-nowrap text-left text-[14px]">
              <thead className="text-[13px] text-muted">
                <tr>{["Person", "Name", "Email", "Marketing consent", "Follows you"].map((h) => <th key={h} scope="col" className="px-3 py-3 font-medium first:pl-5 last:pr-5">{h}</th>)}</tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className="border-t border-line transition hover:bg-tint/40">
                    <td className="py-2.5 pl-5 pr-3">
                      <LinkButton href={`/contacts/${c.id}`} className="flex items-center gap-3 font-medium">
                        <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} />
                        <span className="private">{c.username ? `@${c.username}` : "Unknown"}</span>
                      </LinkButton>
                    </td>
                    <td className="px-3">{c.name ? <span className="private">{c.name}</span> : <None />}</td>
                    <td className="px-3">{c.email ? <span className="private select-all">{c.email}</span> : <None />}</td>
                    <td className="px-3">{c.email ? <Consent status={c.newsletter_status} /> : <None />}</td>
                    <td className="pl-3 pr-5">{c.is_follower === null ? <None /> : c.is_follower ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!!list.length && (
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">{total > list.length ? `The newest ${list.length.toLocaleString("en")} of ${total.toLocaleString("en")}. The download has all of them.` : `${total.toLocaleString("en")} ${total === 1 ? "person" : "people"} in this list`}</p>
        )}
      </div>
    </RevealPage>
  );
}

const Consent = ({ status }: { status: string }) => <span className={`badge ${gaveConsent(status) ? "bg-green/40" : "bg-fill !text-muted"}`}>{gaveConsent(status) ? "Yes" : "No"}</span>;
const None = () => <span className="text-muted">–</span>;
const Download = () => <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" /></svg>;
