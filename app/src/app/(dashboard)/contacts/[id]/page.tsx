import { requireOwner } from "@/lib/auth";
import { LinkButton } from "@/components/nav";
import { RevealButton, RevealPage } from "@/components/private";
import { Avatar } from "@/components/avatar";
import { SaveForm } from "@/components/saved";
import { notFound } from "next/navigation";
import { MAY_EMAIL } from "@/lib/contacts";
import { db } from "@/lib/supabase/admin";
import { updateContact } from "../../actions";
import { DeleteContactButton } from "@/components/delete-contact";

export const dynamic = "force-dynamic";

export default async function ContactPage(props: PageProps<"/contacts/[id]">) {
  await requireOwner();
  const { id } = await props.params;
  const [{ data: c }, { data: runs }, { data: events }] = await Promise.all([
    db().from("contacts").select("*").eq("id", id).maybeSingle(),
    db().from("runs").select("id, status, step_index, waiting_for, started_at, error, automations(name)").eq("contact_id", id).order("started_at", { ascending: false }).limit(20),
    db().from("events").select("type, created_at").eq("contact_id", id).order("created_at", { ascending: false }).limit(40),
  ]);
  if (!c) notFound();

  return (
    <RevealPage className="space-y-4">
      <div className="flex items-center justify-between gap-3">
      <LinkButton href="/contacts" className="card inline-flex h-10 items-center gap-1 !rounded-full pl-2.5 pr-4 text-[15px] font-medium transition active:scale-95">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
        Contacts
      </LinkButton>
      <RevealButton />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} size={52} />
          <div className="min-w-0">
            <h1 className="page-title break-words"><span className="private">{c.username ? `@${c.username}` : c.name || "Contact"}</span></h1>
            {c.username && <a href={`https://instagram.com/${c.username}`} target="_blank" className="link text-[13px]">Open on Instagram ↗</a>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`/inbox?c=${c.id}`} className="btn bg-tint/60">💬 Conversation</LinkButton>
          <DeleteContactButton id={c.id} name={c.username ? `@${c.username}` : c.name || "this contact"} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SaveForm action={updateContact.bind(null, c.id)} className="card p-5 space-y-3">
          <h2 className="card-title">Details</h2>
          <div><label className="label">Email</label><input name="email" defaultValue={c.email || ""} className="input private" /></div>
          <div><label className="label">Tags (comma separated)</label><input name="tags" defaultValue={(c.tags || []).join(", ")} className="input" /></div>
          <div>
            <label htmlFor="may-email" className="label">May you email them?</label>
            <select id="may-email" name="newsletter_status" defaultValue={c.newsletter_status} className="input">
              {Object.entries(MAY_EMAIL).filter(([k]) => k !== "pending" || c.newsletter_status === k).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
        </SaveForm>

        <div className="card p-5">
          <h2 className="card-title mb-2">Consent & record</h2>
          <Row k="Name" hide v={c.name} />
          <Row k="Follows you" v={c.is_follower === null ? "unknown" : c.is_follower ? "yes" : "no"} />
          <Row k="Email collected" v={c.email_collected_at && new Date(c.email_collected_at).toLocaleString()} />
          <Row k="Said yes to emails" v={c.newsletter_consent_at && new Date(c.newsletter_consent_at).toLocaleString()} />
          <Row k="Confirmed by email" v={c.newsletter_confirmed_at && new Date(c.newsletter_confirmed_at).toLocaleString()} />
          <Row k="The question they answered" v={c.newsletter_consent_text} />
          <Row k="First seen" v={new Date(c.created_at).toLocaleString()} />
          <Row k="Last interaction" v={c.last_interaction_at && new Date(c.last_interaction_at).toLocaleString()} />
          <Row k="Instagram ID" hide v={c.igsid} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="card-title mb-3">Flow runs</h2>
          <ul className="text-[15px]">
            {(runs || []).map((r) => (
              <li key={r.id} className="flex justify-between gap-3 border-t border-line py-2.5 first:border-t-0">
                <span>{(r.automations as unknown as { name: string } | null)?.name ?? "deleted"} <span className="text-muted">· step {r.step_index + 1}{r.waiting_for ? ` · waiting for ${r.waiting_for}` : ""}</span>{r.error && <span className="block text-xs text-red">{r.error}</span>}</span>
                <span className={`badge h-fit shrink-0 ${r.status === "completed" ? "bg-green/40" : r.status === "failed" ? "bg-red/15 text-red" : r.status === "waiting" ? "bg-orange/25" : "bg-fill"}`}>{r.status}</span>
              </li>
            ))}
            {!runs?.length && <li className="text-muted">Nothing yet. A line appears here each time this person triggers one of your automations.</li>}
          </ul>
        </div>
        <div className="card p-5">
          <h2 className="card-title mb-3">Timeline</h2>
          <ul className="space-y-1.5 text-[13px]">
            {(events || []).map((e, i) => (
              <li key={i}><span className="text-muted mr-2">{new Date(e.created_at).toLocaleString()}</span>{e.type}</li>
            ))}
          </ul>
        </div>
      </div>
    </RevealPage>
  );
}

function Row({ k, v, hide }: { k: string; hide?: boolean; v: string | null | undefined | false }) {
  return (
    <div className="flex justify-between gap-4 border-t border-line py-2 text-[14px] first:border-t-0">
      <span className="shrink-0 text-muted">{k}</span>
      <span className="text-right break-all">{v ? hide ? <span className="private">{v}</span> : v : "–"}</span>
    </div>
  );
}
