import { db } from "@/lib/supabase/admin";
import { complete, ownerDetails } from "@/lib/details";
import { emailEnabled, senderReady } from "@/lib/email";
import { accounts, canHaveMore, currentAccount } from "@/lib/accounts";
import { accountPicture } from "@/lib/account-picture";
import { Avatar } from "@/components/avatar";
import { AddAccount } from "@/components/add-account";
import { RemoveAccount } from "@/components/remove-account";
import { AskClaude } from "@/components/ask-claude";
import { getMe, type IgAccount } from "@/lib/instagram";
import { requireOwner } from "@/lib/auth";
import { getHide, getMenu, getTheme, THEME_COLOR } from "@/lib/theme";
import { waitHours } from "@/lib/wait";
import { canConnect } from "@/lib/connect";
import { logout, saveSettings, saveToken, subscribeWebhooks, testEmail } from "../actions";
import { HealthAlert, HealthList } from "@/components/health";
import { BackFromSettings } from "@/components/nav";
import { Fold } from "@/components/fold";
import { HideSwitch } from "@/components/hide-switch";
import { Eye, Private, RevealArea } from "@/components/private";
import { UpdateSettings } from "@/components/update";
import { updateStatus } from "@/lib/update";
import { APP, FEEDBACK_EMAIL } from "@/lib/name";
import { Topic } from "@/components/topic";
import { ChangePassword } from "@/components/change-password";
import { TwoStep } from "@/components/two-step";
import { twoStepOn } from "@/lib/two-step";
import { ThemeSwitch } from "@/components/theme-switch";
import { MeasureSettings } from "@/components/measure-choice";
import { chosenMeasures } from "@/lib/overview-choice";
import { MenuChoice } from "@/components/menu-choice";
import { DrawnCheck } from "@/components/saved";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";

export default async function Settings(props: PageProps<"/settings">) {
  const sp = await props.searchParams;
  // Everything loads at the same time; the Instagram account comes from a short cache.
  const [{ email }, { data: s }, igResult, { count: queue }, theme, hide, menu, wait, update, twoStep, measures, details, emailReady, list, current, more] = await Promise.all([
    requireOwner(),
    db().from("settings").select("*").eq("id", 1).single(),
    getMe().then(
      (me) => ({ me: me as IgAccount | null, error: null as string | null }),
      (e: unknown) => ({ me: null, error: e instanceof Error ? e.message : String(e) }),
    ),
    db().from("webhook_events").select("id", { count: "exact", head: true }).is("processed_at", null),
    getTheme(),
    getHide(),
    getMenu(),
    waitHours(db()),
    updateStatus().catch(() => null),
    twoStepOn(),
    chosenMeasures(),
    ownerDetails(db()),
    senderReady(),
    accounts(),
    currentAccount(),
    canHaveMore(),
  ]);
  const { me, error: igError } = igResult;
  const feedback = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(`Feedback on ${APP}`)}&body=${encodeURIComponent(`What I would like, or what goes wrong:\n\n\n${update ? `\nApp version: ${update.name}` : ""}`)}`;
  const app = (process.env.APP_URL || "https://YOUR-APP.vercel.app").replace(/\/$/, "");

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <BackFromSettings />
      <h1 className="page-title mb-2">Settings</h1>
      {sp.saved && <div role="status" className="flex items-center gap-2 rounded-2xl bg-green/30 px-4 py-3 text-sm font-medium"><DrawnCheck /> Saved</div>}
      {sp.tested && <div role="status" className="flex items-center gap-2 rounded-2xl bg-green/30 px-4 py-3 text-sm font-medium"><DrawnCheck /> Test email sent to your login address</div>}
      {sp.subscribed && <div className="rounded-2xl bg-green/30 px-4 py-3 text-sm">✓ Your account is subscribed to comments, messages and button taps</div>}
      {sp.removed && <div role="status" className="flex items-center gap-2 rounded-2xl bg-green/30 px-4 py-3 text-sm font-medium"><DrawnCheck /> {sp.removed === "later" ? "Account removed. Deleting the rest of its data takes a bit longer and goes on by itself" : "Account removed, with all its data"}</div>}
      {sp.error && <div className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">{String(sp.error)}</div>}

      <HealthAlert />

      <Topic id="app" title="App" text="Updates, health, feedback" parts={["updates", "health"]} start={!!update?.databaseBehind}
        mark={(update?.available || update?.databaseBehind) && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${update.important || update.databaseBehind ? "bg-orange/15" : "bg-green/25"}`}>{update.databaseBehind ? "One step left" : update.important ? "Security update" : "New version"}</span>}>
        {update && <UpdateSettings status={update} />}
        <div id="health" className="scroll-mt-6"><HealthList recheck={sp.saved || sp.subscribed ? String(s?.updated_at) + !!sp.subscribed : undefined} /></div>
        <section className="card flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-5">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="card-title">Feedback and feature requests</h2>
            <p className="mt-1 text-[13px] text-muted">We truly appreciate you taking the time to send us feedback. The button opens a message in your own email app, to <span className="inline-block select-all text-ink">{FEEDBACK_EMAIL}</span>.</p>
          </div>
          <a href={feedback} className="btn-primary">Send by email</a>
        </section>
      </Topic>

      <Topic id="instagram" title="Instagram" text="Your accounts and the connection" parts={["accounts", "token"]} start={!me || !!(sp.added || sp.removed || sp.subscribed)}>
        <section id="accounts" className="card scroll-mt-6 space-y-3 p-5">
          <h2 className="card-title">Instagram accounts</h2>
          <ul className="space-y-1">
            {list.map((a) => (
              <li key={a.id} className="flex min-h-11 items-center gap-3">
                <RevealArea className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={a.username || "?"} src={a.username ? accountPicture(a.id) : null} size={36} />
                  <span className="min-w-0">
                    <span className="private block truncate font-medium">{a.username ? `@${a.username}` : "Not connected yet"}</span>
                    {list.length > 1 && a.id === current && <span className="block text-[13px] text-muted">You&apos;re here</span>}
                  </span>
                  <Eye className="-ml-1.5" />
                </RevealArea>
                {a.id !== current && (
                  // A plain link: the whole app loads again for the other account.
                  // eslint-disable-next-line @next/next/no-html-link-for-pages
                  <a href={`/api/account?to=${a.id}&next=/settings`} className="btn shrink-0">Switch</a>
                )}
                {list.length > 1 && <RemoveAccount id={a.id} name={a.username || `account ${a.id}`} here={a.id === current} />}
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-muted">Each account has its own automations, inbox, contacts, results and settings. They all keep working, whichever one you look at.</p>
          {more ? <AddAccount login={canConnect()} added={sp.added && list.length > 1 ? list.find((a) => a.id === current)?.username || "" : null} />
            : <div className="flex flex-wrap items-center gap-3"><AskClaude todo="database" version={update?.name} /><span className="text-[13px] text-muted">Needed once, before you can add another account.</span></div>}
        </section>
        <section className="card space-y-4 p-5">
          <h2 className="card-title">Instagram connection</h2>
          {me ? (
            <RevealArea className="flex items-center gap-3">
              {me.profile_picture_url ? <img src={me.profile_picture_url} alt="" loading="lazy" className="private h-12 w-12 rounded-full" /> : null}
              <div>
                <div className="font-semibold"><span className="private">@{me.username}</span><Eye className="ml-1.5" /></div>
                <div className="flex items-center gap-1.5 text-[13px] text-muted">
                  <i className="h-1.5 w-1.5 rounded-full bg-green" /> Connected · <span className="num">{me.followers_count?.toLocaleString()}</span> followers
                </div>
              </div>
            </RevealArea>
          ) : (
            <p className="rounded-2xl bg-orange/15 px-4 py-3 text-sm">Not connected: {igError}</p>
          )}
          {canConnect() && (
            // A plain link: this leaves the app for Meta's login window.
            <a href="/api/meta/connect" className={me ? "btn" : "btn-primary"}>{me ? "Connect again" : "Connect Instagram"}</a>
          )}
          <form action={subscribeWebhooks}>
            <SubmitButton className="btn" pendingText="Subscribing…">Subscribe account to webhooks</SubmitButton>
          </form>
          <div className="inset space-y-1.5 p-4 text-[13px] text-muted">
            <Url label="Webhook callback URL" v={`${app}/api/webhook`} />
            <Url label="Data deletion URL" v={`${app}/api/meta/data-deletion`} />
            <Url label="Deauthorize URL" v={`${app}/api/meta/deauthorize`} />
            <Url label="Privacy policy URL" v={`${app}/privacy`} />
            <div>
              Unprocessed webhook events in queue: <b className="num font-semibold text-ink">{queue ?? 0}</b>
            </div>
          </div>
        </section>
        <form action={saveToken} id="token" className="card scroll-mt-6 space-y-3 p-5">
          <h2 className="card-title">Access token</h2>
          <p className="text-[13px] text-muted">Only needed when Instagram is no longer connected. Paste a new token: it is checked with Instagram before it replaces the old one.</p>
          <div className="flex gap-2">
            <input name="access_token" type="password" required aria-label="New access token" className="input min-w-0 flex-1 font-mono" placeholder="EAA…" autoComplete="off" />
            <SubmitButton className="btn shrink-0" pendingText="Checking…">Save token</SubmitButton>
          </div>
        </form>
      </Topic>

      <Topic id="automations" title="Automations" text="Pause them, or set the waiting time" parts={["pause"]} mark={s?.global_pause && <span className="shrink-0 rounded-full bg-orange/15 px-2.5 py-0.5 text-[13px] font-medium">Paused</span>}>
        <form id="pause" action={saveSettings} className="card scroll-mt-6 space-y-4 p-5">
          <h2 className="card-title">How they work</h2>
          <label className="flex items-center justify-between gap-4 text-[15px]">
            <span>
              Global pause
              <span className="block text-[13px] text-muted">Stops all automations immediately.</span>
            </span>
            <input type="checkbox" role="switch" name="global_pause" defaultChecked={!!s?.global_pause} className="switch" />
          </label>
          <div className="flex items-center justify-between gap-4 text-[15px]">
            <label htmlFor="wait-hours">
              Works again for the same person after
              <span className="block text-[13px] text-muted">Counts for all your automations. With 24 hours, someone who comments a few times gets your DM only once that day. With 1 hour, they can ask for it again sooner, but may also get it several times a day.</span>
            </label>
            <span className="flex shrink-0 items-center gap-2">
              <input id="wait-hours" name="wait_hours" type="number" inputMode="numeric" min={0} max={8760} step={1} required defaultValue={wait} className="input num !w-20 text-center" />
              hours
            </span>
          </div>
          <SubmitButton pendingText="Saving…" className="btn-primary">Save</SubmitButton>
        </form>
      </Topic>

      <Topic id="email" title="Emails and your details" text="Your name, address and sending emails" parts={["details", "email"]} start={!!sp.tested}>
        <form action={saveSettings} className="space-y-3">
          <section id="details" className="card scroll-mt-6 space-y-3 p-5">
            <h2 className="card-title">Your details</h2>
            <p className="text-[13px] text-muted">Shown on your public <a href="/privacy" target="_blank" className="link">privacy page</a>, and your name under your emails.</p>
            {!complete(details) && <p className="flex items-center gap-1.5 text-[13px] text-muted"><i className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange" /> Only needed once an automation asks people for their email.</p>}
            <div className="grid gap-3 md:grid-cols-2">
              <div><label className="label" htmlFor="details-name">Your name or business name</label><input id="details-name" name="details_name" maxLength={120} defaultValue={details.name} className="input" /></div>
              <RevealArea><label className="label" htmlFor="details-email">Contact email <Eye /></label><input id="details-email" name="details_email" type="email" maxLength={200} defaultValue={details.email} placeholder="hello@yourdomain.com" className="input private" /></RevealArea>
              <RevealArea className="md:col-span-2"><label className="label" htmlFor="details-address">Business address (in the EU you normally need this) <Eye /></label><input id="details-address" name="details_address" maxLength={300} defaultValue={details.address} className="input private" /></RevealArea>
            </div>
          </section>
          <section id="email" className="card scroll-mt-6 space-y-3 p-5">
            <h2 className="card-title">Email</h2>
            <p className="text-[13px] text-muted">Sends people their link by email too, from your own address. For newsletters, see Contacts.</p>
            <p className="flex items-center gap-1.5 text-[13px] text-muted">
              <i className={`h-1.5 w-1.5 shrink-0 rounded-full ${emailReady ? "bg-green" : "bg-orange"}`} />
              {emailReady ? "Resend is set up." : emailEnabled() ? "Fill in the address below: until then, no emails are sent." : "Not set up yet, so no emails are sent. People still get their link in the DM."}
            </p>
            {!emailReady && <p className="text-[13px] text-muted">Your address alone is not enough: a free Resend account sends the emails for you, and you prove there that the domain is yours. An address at Gmail or Outlook can&apos;t be used. Ask Claude Code in the folder of this app: “Help me set up Resend for the emails.”</p>}
            <div className="grid gap-3 md:grid-cols-2">
              <RevealArea className="md:col-span-2"><label className="label">Send from (an address on your own domain) <Eye /></label><input name="email_from" defaultValue={s?.email_from || ""} placeholder="Your Name <hello@yourdomain.com>" className="input private" /></RevealArea>
              <RevealArea><label className="label">Reply-to <Eye /></label><input name="email_reply_to" defaultValue={s?.email_reply_to || ""} className="input private" /></RevealArea>
            </div>
            {emailReady && <button type="submit" formAction={testEmail} formNoValidate className="btn">Send me a test email</button>}
          </section>
          <SubmitButton pendingText="Saving…" className="btn-primary">Save</SubmitButton>
        </form>
      </Topic>

      <Topic id="look" title="Look and privacy" text="Colours, menu, graph and hiding data">
        <section data-tour="appearance" className="card space-y-4 p-5">
          <h2 className="card-title">Appearance</h2>
          <ThemeSwitch theme={theme} colors={THEME_COLOR} />
          <MenuChoice place={menu} />
        </section>
        <Fold title="Overview graph">
          <p className="mb-2 text-[13px] text-muted">What you see under Activity on the Overview.</p>
          <MeasureSettings saved={measures} />
        </Fold>
        <section className="card p-5"><HideSwitch on={hide} /></section>
        <form action={saveSettings} className="card space-y-4 p-5">
          <h2 className="card-title">Old contacts</h2>
          <div className="max-w-xs">
            <label className="label">Delete inactive contacts after (days)</label>
            <input name="retention_days" type="number" inputMode="numeric" min={30} defaultValue={s?.retention_days ?? 730} className="input" />
          </div>
          <p className="text-[13px] text-muted">GDPR storage limitation. People who left their email and said yes to emails are kept until you delete them.</p>
          <SubmitButton pendingText="Saving…" className="btn-primary">Save</SubmitButton>
        </form>
      </Topic>

      <Topic id="login" title="Login" text="Two-step login, password, log out" parts={["login"]}>
        <section id="login" className="card scroll-mt-28 space-y-5 p-5">
          <TwoStep on={twoStep} />
          <ChangePassword email={email} />
          <div className="text-[13px] text-muted">
            Signed in as <Private className="font-medium text-ink">{email}</Private>
          </div>
          <form action={logout}>
            <SubmitButton className="w-full rounded-full bg-red/15 py-3.5 font-semibold text-red transition active:scale-[0.98] disabled:opacity-60" pendingText="Logging out…">
              Log out
            </SubmitButton>
          </form>
        </section>
      </Topic>
    </div>
  );
}

function Url({ label, v }: { label: string; v: string }) {
  return (
    <div className="break-all">
      {label}: <Private><code className="select-all text-ink">{v}</code></Private>
    </div>
  );
}
