import { db } from "@/lib/supabase/admin";
import { emailEnabled } from "@/lib/email";
import { getMe, type IgAccount } from "@/lib/instagram";
import { requireOwner } from "@/lib/auth";
import { getHide, getMenu, getTheme, THEME_COLOR } from "@/lib/theme";
import { waitHours } from "@/lib/wait";
import { canConnect } from "@/lib/connect";
import { logout, saveSettings, subscribeWebhooks } from "../actions";
import { HealthAlert, HealthList } from "@/components/health";
import { BackFromSettings } from "@/components/nav";
import { HideSwitch } from "@/components/hide-switch";
import { Eye, Private, RevealArea } from "@/components/private";
import { UpdateSettings } from "@/components/update";
import { updateStatus } from "@/lib/update";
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
  const [{ email }, { data: s }, igResult, { count: queue }, theme, hide, menu, wait, update, twoStep, measures] = await Promise.all([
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
  ]);
  const { me, error: igError } = igResult;
  const app = (process.env.APP_URL || "https://YOUR-APP.vercel.app").replace(/\/$/, "");

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <BackFromSettings />
      <h1 className="page-title mb-2">Settings</h1>
      {sp.saved && <div role="status" className="flex items-center gap-2 rounded-2xl bg-green/30 px-4 py-3 text-sm font-medium"><DrawnCheck /> Saved</div>}
      {sp.subscribed && <div className="rounded-2xl bg-green/30 px-4 py-3 text-sm">✓ Your account is subscribed to comments, messages and button taps</div>}
      {sp.error && <div className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">{String(sp.error)}</div>}

      {update && <UpdateSettings status={update} />}

      <HealthAlert />
      <div id="health" className="scroll-mt-6" />
      <HealthList recheck={sp.saved || sp.subscribed ? String(s?.updated_at) + !!sp.subscribed : undefined} />

      <section className="card p-5"><HideSwitch on={hide} /></section>

      <section data-tour="appearance" className="card space-y-4 p-5">
        <h2 className="card-title">Appearance</h2>
        <ThemeSwitch theme={theme} colors={THEME_COLOR} />
        <MenuChoice place={menu} />
      </section>

      <section id="overview" className="card scroll-mt-6 space-y-2 p-5">
        <h2 className="card-title">Overview graph</h2>
        <p className="text-[13px] text-muted">What you see under Activity on the Overview.</p>
        <MeasureSettings saved={measures} />
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="card-title">Instagram connection</h2>
        {me ? (
          <div className="flex items-center gap-3">
            {me.profile_picture_url ? <img src={me.profile_picture_url} alt="" loading="lazy" className="h-12 w-12 rounded-full" /> : null}
            <div>
              <div className="font-semibold">@{me.username}</div>
              <div className="flex items-center gap-1.5 text-[13px] text-muted">
                <i className="h-1.5 w-1.5 rounded-full bg-green" /> Connected · <span className="num">{me.followers_count?.toLocaleString()}</span> followers
              </div>
            </div>
          </div>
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

      <form action={saveSettings} className="space-y-4">
        <section id="token" className="card scroll-mt-6 space-y-3 p-5">
          <h2 className="card-title">Access token</h2>
          <p className="text-[13px] text-muted">Paste a new Instagram token to replace the current one. It is checked with Instagram before saving. Leave empty to keep the current token.</p>
          <input name="access_token" type="password" className="input font-mono" placeholder="EAA…" autoComplete="off" />
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="card-title">Email</h2>
          <p className="text-[13px] text-muted">For sending someone their link by email too. Newsletters go out through your own mailing service: see Contacts.</p>
          <p className="flex items-center gap-1.5 text-[13px] text-muted">
            <i className={`h-1.5 w-1.5 rounded-full ${emailEnabled() ? "bg-green" : "bg-orange"}`} />
            {emailEnabled() ? "Resend API key found." : "RESEND_API_KEY / EMAIL_FROM are missing, so emails are skipped."}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <RevealArea className="md:col-span-2"><label className="label">From (must be on your verified Resend domain) <Eye /></label><input name="email_from" defaultValue={s?.email_from || ""} placeholder="Your Name <hello@yourdomain.com>" className="input private" /></RevealArea>
            <RevealArea><label className="label">Reply-to <Eye /></label><input name="email_reply_to" defaultValue={s?.email_reply_to || ""} className="input private" /></RevealArea>
            <div><label className="label">Brand name (email footer)</label><input name="brand_name" defaultValue={s?.brand_name || ""} className="input" /></div>
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="card-title">Automations</h2>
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
              <span className="block text-[13px] text-muted">Counts for all your automations.</span>
            </label>
            <span className="flex shrink-0 items-center gap-2">
              <input id="wait-hours" name="wait_hours" type="number" inputMode="numeric" min={0} max={8760} step={1} required defaultValue={wait} className="input num !w-20 text-center" />
              hours
            </span>
          </div>
          <div>
            <label className="label">Default reply to DMs that match no keyword (optional, at most once per 24 hours per person)</label>
            <textarea name="default_reply" defaultValue={s?.default_reply || ""} rows={2} className="input" />
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="card-title">Privacy</h2>
          <div className="max-w-xs">
            <label className="label">Delete inactive contacts after (days)</label>
            <input name="retention_days" type="number" inputMode="numeric" min={30} defaultValue={s?.retention_days ?? 730} className="input" />
          </div>
          <p className="text-[13px] text-muted">GDPR storage limitation. People who left their email and said yes to emails are kept until you delete them.</p>
        </section>
        <SubmitButton pendingText="Saving…" className="btn-primary w-full py-3 md:w-auto">Save settings</SubmitButton>
      </form>

      <section className="card space-y-4 p-5">
        <h2 className="card-title">Login</h2>
        <TwoStep on={twoStep} />
        <div className="text-[13px] text-muted">
          Signed in as <Private className="font-medium text-ink">{email}</Private>
        </div>
        <form action={logout}>
          <SubmitButton className="w-full rounded-full bg-red/15 py-3.5 font-semibold text-red transition active:scale-[0.98] disabled:opacity-60" pendingText="Logging out…">
            Log out
          </SubmitButton>
        </form>
      </section>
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
