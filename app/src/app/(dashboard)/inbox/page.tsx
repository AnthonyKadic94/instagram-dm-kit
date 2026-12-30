import { requireOwner } from "@/lib/auth";
import { withAccount } from "@/lib/account-scope";
import { currentAccount } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { after } from "next/server";
import { nextMessages } from "@/lib/engine-continue";
import { profileIsOld, refreshProfile } from "@/lib/engine-data";
import { publicProfile, type PublicProfile } from "@/lib/instagram";
import { sharedItems } from "@/lib/shared";
import { Chat, FreshInbox, type ChatMessage } from "./chat";
import { LinkButton } from "@/components/nav";
import { RevealButton, RevealPage } from "@/components/private";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { SwipeRow } from "@/components/swipe-row";

export const dynamic = "force-dynamic";

export default async function Inbox(props: PageProps<"/inbox">) {
  await requireOwner();
  const sp = await props.searchParams;
  const chosen = typeof sp.c === "string" ? sp.c : null;
  // The list and the open conversation load at the same time.
  const [{ data: recent }, { data: chosenMsgs }] = await Promise.all([
    db().from("contacts").select("id, igsid, username, name, email, custom, last_inbound_at, last_interaction_at").order("last_interaction_at", { ascending: false }).limit(60),
    chosen ? db().from("messages").select("*").eq("contact_id", chosen).order("created_at", { ascending: true }).limit(200) : Promise.resolve({ data: null }),
  ]);
  // Names and pictures: people without a name right away (briefly), older pictures in the background.
  const known = (recent || []).filter((c) => c.last_inbound_at && profileIsOld(c));
  const nameless = known.filter((c) => !c.username).slice(0, 8);
  if (nameless.length) await Promise.race([Promise.all(nameless.map(refreshProfile)), new Promise((r) => setTimeout(r, 2500))]);
  const old = known.filter((c) => c.username && profileIsOld(c)).slice(0, 20);
  const account = await currentAccount(); // after() runs when the visit is over, and with it the choice of the owner
  if (old.length) after(() => withAccount(account, () => Promise.all(old.map(refreshProfile))));

  const selected = chosen ?? recent?.[0]?.id;
  const msgs = chosen
    ? chosenMsgs
    : selected
      ? (await db().from("messages").select("*").eq("contact_id", selected).order("created_at", { ascending: true }).limit(200)).data
      : [];
  // Name and picture for shared profile links. Never lets the page wait long; without them the card still works.
  const profiles: Record<string, PublicProfile> = {};
  const usernames = [...new Set(((msgs || []) as ChatMessage[]).flatMap(sharedItems).flatMap((i) => (i.kind === "profile" ? [i.username] : [])))].slice(-10);
  const lookups = Promise.all(usernames.map((u) => publicProfile(u).then((p) => void (p && (profiles[u] = p)), () => {})));
  if (usernames.length) await Promise.race([lookups, new Promise((r) => setTimeout(r, 2000))]);
  const contact = recent?.find((r) => r.id === selected);
  const windowOpen = isWithin24h(contact?.last_inbound_at);
  const upNext = contact && windowOpen ? await nextMessages(contact.id) : [];
  const who = (c: { username: string | null; name: string | null }) => (c.username ? `@${c.username}` : c.name || "Unknown");

  return (
    <RevealPage className="space-y-4">
      <FreshInbox at={now()} />
      <div className={`mb-2 items-center justify-between gap-3 ${chosen ? "hidden md:flex" : "flex"}`}>
        <h1 className="page-title">Inbox</h1>
        <RevealButton />
      </div>
      {/* phone: list OR conversation (?c=…); desktop: both side by side */}
      <div className="grid h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-13.5rem)] min-h-[420px] grid-cols-1 gap-4 side:-mb-16 side:md:-mb-20 side:h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-9rem)] md:h-[calc(100dvh-15rem)] side:md:h-[calc(100dvh-7.25rem)] md:grid-cols-[320px_1fr]">
        <div className={`card overflow-y-auto ${chosen ? "hidden md:block" : ""}`}>
          <ul>
            {(recent || []).map((c) => (
              <SwipeRow key={c.id} id={c.id} name={who(c)}>
                <LinkButton href={`/inbox?c=${c.id}`} scroll={false} className={`flex items-center gap-3 px-4 py-3 transition active:bg-fill ${c.id === selected ? "bg-ink/[0.06]" : "hover:bg-tint/40"}`}>
                  <Avatar name={c.username || c.name || "?"} src={c.custom?.pic} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium"><span className="private">{who(c)}</span></span>
                    <span className="block truncate text-[13px] text-muted">{c.email ? <span className="private">{c.email}</span> : "no email yet"}</span>
                  </span>
                </LinkButton>
              </SwipeRow>
            ))}
          </ul>
          {!recent?.length && (
            <EmptyState icon="💬" title="No conversations yet" text="Messages show up here when someone sends you a DM or an automation messages them. Make sure at least one automation is on.">
              <LinkButton href="/automations" className="btn-primary">Go to automations</LinkButton>
            </EmptyState>
          )}
        </div>

        <div key={selected} className={`card min-h-0 flex-col overflow-hidden ${chosen ? "flex" : "hidden md:flex"}`}>
          {contact && (
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <LinkButton href="/inbox" scroll={false} aria-label="Back to conversations" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fill transition active:scale-90 md:hidden">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
              </LinkButton>
              <Avatar name={contact.username || contact.name || "?"} src={contact.custom?.pic} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold"><span className="private">{who(contact)}</span></div>
                <div className="flex items-center gap-1.5 text-[12px] text-muted">
                  <i className={`h-1.5 w-1.5 shrink-0 rounded-full ${windowOpen ? "bg-green" : "bg-muted/40"}`} />
                  <span>{windowOpen ? "You can reply" : "24h window closed"}<span className="max-md:hidden">{windowOpen ? " (within 24 hours)" : ": Instagram only allows replies within 24 hours of their last message"}</span></span>
                </div>
              </div>
              {/* On a phone an open conversation has no title above it. */}
              <RevealButton small className="md:hidden" />
              <LinkButton href={`/contacts/${contact.id}`} className="btn btn-sm shrink-0">Details</LinkButton>
            </div>
          )}
          {contact && <Chat key={contact.id} contactId={contact.id} messages={(msgs || []) as ChatMessage[]} windowOpen={windowOpen} upNext={upNext} username={contact.username} name={contact.name} profiles={profiles} />}
        </div>
      </div>
    </RevealPage>
  );
}

const now = () => Date.now();

function isWithin24h(iso: string | null | undefined) {
  return !!iso && Date.now() - new Date(iso).getTime() < 24 * 3600_000;
}
