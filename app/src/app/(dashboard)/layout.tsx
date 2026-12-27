import { requireOwner } from "@/lib/auth";
import { APP } from "@/lib/name";
import { accounts, currentAccount } from "@/lib/accounts";
import { db } from "@/lib/supabase/admin";
import { Dock, HomeLink, LogoButton, MenuButton, SettingsButton } from "@/components/nav";
import { Tour } from "@/components/tour";
import { AccountMenu, AccountWatch } from "@/components/accounts";
import { HealthProvider, HeaderStatus } from "@/components/health";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  await requireOwner(); // first: nothing is read for somebody who isn't logged in
  const [account, list, { data: s }] = await Promise.all([
    currentAccount(),
    accounts(),
    db().from("settings").select("global_pause").eq("id", 1).single(),
  ]);
  const names = list.map((a) => ({ id: a.id, name: a.username || `Account ${a.id}` }));
  const several = names.length > 1 ? names : [];
  return (
    <HealthProvider account={account}>
    <div id="room" className="min-h-dvh pl-[var(--side)]">
      <header className="mx-auto side:md:hidden flex max-w-[1600px] items-center gap-3 px-5 pt-[calc(env(safe-area-inset-top)+20px)] md:px-8 md:pt-5 lg:px-12">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <LogoButton />
          <HomeLink className="flex h-9 min-w-0 flex-col justify-center gap-[3px] active:opacity-70">
            <span className="text-[15px] font-semibold leading-none">{APP}</span>
            <HeaderStatus />
          </HomeLink>
        </div>
        <AccountMenu list={several} current={account} place="top" />
        <SettingsButton />
        <MenuButton />
      </header>

      <main className="mx-auto max-w-[1600px] px-5 pb-36 pt-6 side:pb-28 md:px-8 md:pt-8 lg:px-12">
        {s?.global_pause && (
          <div className="mb-4 rounded-2xl bg-orange/20 px-4 py-3 text-sm text-ink">⏸ All automations are paused. Turn it back on in Settings → Global pause.</div>
        )}
        {children}
      </main>

      <Dock accounts={several.length ? <AccountMenu list={several} current={account} place="side" /> : null} />
      <AccountWatch list={names} current={account} />
      <Tour />
    </div>
    </HealthProvider>
  );
}
