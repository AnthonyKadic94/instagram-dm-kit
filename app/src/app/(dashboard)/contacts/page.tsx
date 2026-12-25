import { LinkButton } from "@/components/nav";
import { Eye, RevealArea } from "@/components/private";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { SwipeRow } from "@/components/swipe-row";
import { requireOwner } from "@/lib/auth";
import { applyFilter, cleanFilter, FILTERS, MAY_EMAIL, type ContactFilter } from "@/lib/contacts";
import { db } from "@/lib/supabase/admin";
import { TIME_ZONE } from "@/lib/timezone";

export const dynamic = "force-dynamic";

const SHOWN = 500;
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" }) : "–");
const badge = (status: string) => (status === "subscribed" ? "bg-green/40" : status === "pending" ? "bg-orange/25" : "bg-fill !text-muted");

export default async function Contacts(props: PageProps<"/contacts">) {
  await requireOwner();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const filter = cleanFilter(sp.f);
  const count = (f: ContactFilter, search = q) => applyFilter(db().from("contacts").select("id", { count: "exact", head: true }), f, search).then((r) => r.count ?? 0);
  const [{ data }, { data: autos }, emails, ...counts] = await Promise.all([
    applyFilter(db().from("contacts").select("id, username, name, email, is_follower, newsletter_status, tags, custom, created_at, last_interaction_at, source_automation_id"), filter, q).order("created_at", { ascending: false }).limit(SHOWN),
    db().from("automations").select("id,name"),
    count("email", ""), // the download has everyone, also while you search
    ...FILTERS.map((f) => count(f.key)),
  ]);
  const autoName = new Map((autos || []).map((a) => [a.id, a.name]));
  const total = counts[FILTERS.findIndex((f) => f.key === filter)];
  const list = data || [];

  const params = (f: string) => new URLSearchParams({ ...(q ? { q } : {}), ...(f !== "all" ? { f } : {}) });

  return (
    <div className="space-y-4">
      <h1 className="page-title mb-5">Contacts</h1>

      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="card-title">Send them a newsletter</h2>
          <p className="mt-1 text-[14px] text-muted">
            This app collects the emails. To send newsletters, use a mailing service such as Mailchimp, Brevo or Kit: download the emails here and import the file there. Only email people who said yes: the file shows who did.
          </p>
        </div>
        {emails ? (
          <a href="/api/export/contacts?f=email" download className="btn-primary">
            <Download />
            Download {emails.toLocaleString("en")} {emails === 1 ? "email" : "emails"}
          </a>
        ) : (
          <span className="text-[14px] text-muted">No emails yet</span>
        )}
      </section>

      <form className="relative">
        {filter !== "all" && <input type="hidden" name="f" value={filter} />}
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
        <input key={q} name="q" type="search" enterKeyHint="search" defaultValue={q} aria-label="Search contacts" placeholder="Search username, name or email" className="input !bg-tint/60 pl-11" />
      </form>

      <div className="card overflow-hidden">
        <nav aria-label="Show" className="grid grid-cols-2 gap-1.5 border-b border-line p-2 md:grid-cols-4">
          {FILTERS.map((f, i) => (
            <LinkButton key={f.key} href={`/contacts?${params(f.key)}`} scroll={false} aria-current={filter === f.key ? "true" : undefined} className={`flex flex-wrap items-center justify-between rounded-[20px] px-4 py-3 transition active:scale-[0.98] ${filter === f.key ? "bg-ink text-on-ink" : "hover:bg-tint/40"}`}>
              <span>
                <b className="num block text-[24px] font-bold leading-tight tracking-[-0.02em]">{counts[i].toLocaleString("en")}</b>
                <span className={`block text-[13px] ${filter === f.key ? "opacity-75" : "text-muted"}`}>{f.label}</span>
              </span>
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
                <RevealArea>
                  <LinkButton href={`/contacts/${c.id}`} className="flex items-center gap-3 px-5 py-3.5 transition active:bg-fill">
                    <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium"><span className="private">{name}</span></span>
                      <span className="block break-all text-[13px] text-muted">{c.email ? <span className="private">{c.email}</span> : "no email yet"}</span>
                      <span className="block text-[13px] text-muted">
                        {[c.is_follower === true ? "Follows you" : c.is_follower === false ? "Doesn’t follow you" : null, day(c.last_interaction_at)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <Eye />
                    {c.newsletter_status !== "none" && <span className={`badge shrink-0 ${badge(c.newsletter_status)}`}>{c.newsletter_status === "subscribed" ? "May email" : MAY_EMAIL[c.newsletter_status]}</span>}
                  </LinkButton>
                </RevealArea>
              </SwipeRow>
            );
          })}
        </ul>

        {!!list.length && (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full whitespace-nowrap text-left text-[14px]">
              <thead className="text-[13px] text-muted">
                <tr>{["Person", "Name", "Email", "May email", "Follows you", "Tags", "Email from", "First seen", "Last active"].map((h) => <th key={h} scope="col" className="px-3 py-3 font-medium first:pl-5 last:pr-5">{h}</th>)}</tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <RevealArea as="tr" key={c.id} className="border-t border-line transition hover:bg-tint/40">
                    <td className="py-2.5 pl-5 pr-3">
                      <LinkButton href={`/contacts/${c.id}`} className="flex items-center gap-3 font-medium">
                        <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} />
                        <span className="private">{c.username ? `@${c.username}` : "Unknown"}</span>
                        <Eye />
                      </LinkButton>
                    </td>
                    <td className="px-3">{c.name ? <span className="private">{c.name}</span> : <None />}</td>
                    <td className="px-3">{c.email ? <span className="private select-all">{c.email}</span> : <None />}</td>
                    <td className="px-3"><span className={`badge ${badge(c.newsletter_status)}`}>{MAY_EMAIL[c.newsletter_status] ?? "No"}</span></td>
                    <td className="px-3">{c.is_follower === null ? <None /> : c.is_follower ? "Yes" : "No"}</td>
                    <td className="max-w-[180px] truncate px-3">{c.tags?.length ? c.tags.join(", ") : <None />}</td>
                    <td className="max-w-[200px] truncate px-3">{autoName.get(c.source_automation_id) ?? <None />}</td>
                    <td className="num px-3">{day(c.created_at)}</td>
                    <td className="num pl-3 pr-5">{day(c.last_interaction_at)}</td>
                  </RevealArea>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!!list.length && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-muted">
            <span>{total > list.length ? `The newest ${list.length.toLocaleString("en")} of ${total.toLocaleString("en")}. The download has all of them.` : `${total.toLocaleString("en")} ${total === 1 ? "person" : "people"} in this list`}</span>
            <a href={`/api/export/contacts?${params(filter)}`} download className="btn btn-sm bg-tint/60"><Download />Download this list</a>
          </div>
        )}
      </div>
    </div>
  );
}

const None = () => <span className="text-muted">–</span>;
const Download = () => <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" /></svg>;
