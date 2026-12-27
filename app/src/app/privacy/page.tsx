import { withAccount } from "@/lib/account-scope";
import { accounts } from "@/lib/accounts";
import { cleanDetails, ownerDetails } from "@/lib/details";
import { db } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy Policy" };

/**
 * Public privacy notice (GDPR Art. 13). Meta also requires a privacy policy URL for the app.
 * Who the owner is comes from Settings → Your details. Until that is filled in, people are pointed to the Instagram account.
 * This is a solid starting template, not legal advice: have it reviewed for your situation.
 */
export default async function Privacy() {
  // One page for all Instagram accounts of the owner. It always has to open, whatever goes wrong.
  const list = await accounts().catch(() => [{ id: 1 }]);
  const all = await Promise.all(list.map(({ id }) => withAccount(id, async () => {
    const [{ data: s }, details] = await Promise.all([db().from("settings").select("ig_username, retention_days").eq("id", 1).single(), ownerDetails(db()).catch(() => cleanDetails({}))]);
    return { username: s?.ig_username as string | undefined, days: (s?.retention_days as number | undefined) ?? 730, details };
  })));
  const names = all.flatMap((a) => (a.username ? [`@${a.username}`] : [])).join(" and ");
  const account = names ? `${names} on Instagram` : "the Instagram account that sent you here";
  const details = all.find((a) => a.details.name)?.details ?? all[0].details;
  const others = all.filter((a) => a.username && a.details.name && a.details.name !== details.name);
  const controller = [details.name || `The owner of ${account}`, details.address].filter(Boolean).join(", ");
  const days = Math.max(...all.map((a) => a.days));

  return (
    <main className="max-w-2xl mx-auto px-6 py-12 text-sm leading-relaxed space-y-4 text-ink">
      <h1 className="text-2xl font-semibold">Privacy Policy</h1>
      <p className="text-muted">Last updated: {new Date().getFullYear()}</p>

      <h2 className="font-semibold text-base pt-2">Who we are</h2>
      <p>{controller} (“we”) is the controller of the personal data described here. Contact: {details.email || `send a message to ${account}`}.</p>
      {all.length > 1 && names && <p>This page is for {names}.</p>}
      {others.map((a) => <p key={a.username}>For @{a.username}, the controller is {[a.details.name, a.details.address].filter(Boolean).join(", ")}. Contact: {a.details.email || `send a message to @${a.username}`}.</p>)}

      <h2 className="font-semibold text-base pt-2">What we collect and why</h2>
      <ul className="list-disc pl-5 space-y-1">
        <li><b>Instagram interaction data</b>: your Instagram-scoped ID, username, name, profile picture, whether you follow {names || "our account"}, your comment and the messages you send us. Purpose: to reply to your comment or message and send you what you asked for. Legal basis: Art. 6(1)(b) GDPR (your request) and 6(1)(f) (our legitimate interest in answering messages).</li>
        <li><b>Email address</b>: only if you give it to us in the chat. Purpose: to email you the resource you requested. Legal basis: Art. 6(1)(b) GDPR.</li>
        <li><b>Newsletter</b>: only if you say “yes” in the chat when we ask if we may email you. We store when you said yes and what we asked. We send newsletters through a separate mailing service, which receives your name and email address for that purpose. Legal basis: your consent, Art. 6(1)(a) GDPR. You can withdraw it at any time with the unsubscribe link in every email.</li>
        <li><b>Basic analytics</b>: whether a link we sent was opened, to measure what content is useful (Art. 6(1)(f)).</li>
      </ul>

      <h2 className="font-semibold text-base pt-2">Processors and where data is stored</h2>
      <p>Data is stored in the EU with Supabase (database, Frankfurt region). The app runs on Vercel (EU region). Emails are sent via Resend. Messages are exchanged through Meta Platforms (Instagram). These providers act as processors under data processing agreements; transfers outside the EU, if any, rely on the EU-US Data Privacy Framework or Standard Contractual Clauses.</p>

      <h2 className="font-semibold text-base pt-2">How long we keep it</h2>
      <p>Contacts with no interaction for {days} days are deleted automatically. If you said yes to our emails, we keep your details until you withdraw that or ask us to delete them.</p>

      <h2 className="font-semibold text-base pt-2">Your rights</h2>
      <p>You have the right to access, rectify, erase, restrict or object to processing of your data, to data portability, and to withdraw consent at any time. {details.email ? `Email ${details.email} or DM` : "DM"} us on Instagram and we&apos;ll act on it within 30 days. You can also lodge a complaint with your data protection authority.</p>

      <h2 className="font-semibold text-base pt-2">Deleting your data via Instagram</h2>
      <p>If you remove our app&apos;s access in Instagram settings, Meta sends us a deletion request and we delete all data we hold about your Instagram account.</p>
    </main>
  );
}
