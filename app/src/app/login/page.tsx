import { redirect } from "next/navigation";
import { authClient } from "@/lib/supabase/server";
import { isOwnerEmail, loginState } from "@/lib/auth";
import { loginTry } from "@/lib/login-tries";
import { Logo } from "@/components/logo";
import { SubmitButton } from "@/components/submit-button";
import { APP } from "@/lib/name";

async function login(formData: FormData) {
  "use server";
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const right = await loginTry("password");
  if (!right) redirect("/login?error=wait");
  if (!isOwnerEmail(email)) redirect("/login?error=1");
  const supabase = await authClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(error.status === 429 ? "/login?error=wait" : "/login?error=1");
  await right();
  redirect("/");
}

async function checkCode(formData: FormData) {
  "use server";
  const { email } = await loginState();
  if (!email) redirect("/login");
  const right = await loginTry("code");
  if (!right) redirect("/login?error=wait");
  const { mfa } = (await authClient()).auth;
  const { data } = await mfa.listFactors();
  const factor = data?.totp[0];
  const { error } = factor ? await mfa.challengeAndVerify({ factorId: factor.id, code: String(formData.get("code") || "").replace(/\D/g, "") }) : { error: true };
  if (error) redirect("/login?error=code");
  await right();
  redirect("/");
}

async function startOver() {
  "use server";
  await (await authClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}

export default async function LoginPage(props: PageProps<"/login">) {
  const [sp, { needsCode }] = await Promise.all([props.searchParams, loginState()]);
  return (
    <main className="flex min-h-dvh items-center justify-center p-5">
      <form action={needsCode ? checkCode : login} className="card w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-3">
          <Logo height={48} />
          <div>
            <h1 className="text-[24px] font-bold leading-tight tracking-[-0.02em]">{APP}</h1>
            <p className="text-[13px] text-muted">Owner login</p>
          </div>
        </div>
        {sp.error && <p className="rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">{sp.error === "wait" ? "Too many tries. Wait 15 minutes and try again." : needsCode ? "That code isn't right. Wait for the next one and try again." : "Wrong email or password."}</p>}
        {needsCode ? (
          <>
            <div>
              <label className="label" htmlFor="code">The 6 numbers from the app on your phone</label>
              <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus className="input num" />
            </div>
            <SubmitButton pendingText="Checking…" className="btn-primary w-full py-3">Continue</SubmitButton>
            <button type="submit" formAction={startOver} formNoValidate className="btn w-full">Use another login</button>
          </>
        ) : (
          <>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required placeholder="you@example.com" autoComplete="username" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" name="password" type="password" required placeholder="Password" autoComplete="current-password" className="input" />
        </div>
        <SubmitButton pendingText="Logging in…" className="btn-primary w-full py-3">Log in</SubmitButton>
          </>
        )}
      </form>
    </main>
  );
}
