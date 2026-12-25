import { requireOwner } from "@/lib/auth";
import { APP } from "@/lib/name";
import { db } from "@/lib/supabase/admin";
import { Dock, HomeLink, MenuButton, SettingsButton } from "@/components/nav";
import { Logo } from "@/components/logo";
import { HealthProvider, HeaderStatus } from "@/components/health";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const [, { data: s }] = await Promise.all([
    requireOwner(),
    db().from("settings").select("global_pause").eq("id", 1).single(),
  ]);
  return (
    <HealthProvider>
    <div className="min-h-dvh pl-[var(--side)]">
      <header className="mx-auto side:md:hidden flex max-w-[1600px] items-center gap-3 px-5 pt-[calc(env(safe-area-inset-top)+20px)] md:px-8 md:pt-5 lg:px-12">
        <HomeLink className="flex min-w-0 flex-1 items-center gap-2.5 active:opacity-70">
          <Logo height={40} />
          <span className="flex h-9 min-w-0 flex-col justify-center gap-[3px]">
            <span className="text-[15px] font-semibold leading-none">{APP}</span>
            <HeaderStatus />
          </span>
        </HomeLink>
        <SettingsButton />
        <MenuButton />
      </header>

      <main className="mx-auto max-w-[1600px] px-5 pb-36 pt-6 side:pb-28 md:px-8 md:pt-8 lg:px-12">
        {s?.global_pause && (
          <div className="mb-4 rounded-2xl bg-orange/20 px-4 py-3 text-sm text-ink">⏸ All automations are paused. Turn it back on in Settings → Global pause.</div>
        )}
        {children}
      </main>

      <Dock />
    </div>
    </HealthProvider>
  );
}
