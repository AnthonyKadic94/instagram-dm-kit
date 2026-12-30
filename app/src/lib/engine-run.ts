import "server-only";
import { db } from "./supabase/admin";
import * as ig from "./instagram";
import { appUrl, sendResourceEmail } from "./email";
import { fill, plainName } from "./variables";
import { checkFollow, claimAdvance, loadRun, logMessage, pb, track, trackOnce, vars, wait, type Loaded } from "./engine-data";
import { askInText, fitBytes, profileUrl, sendButtons, sendFollowGate, sendStep, sendText, stepButtons } from "./engine-send";
import { afterChoice, buttonAction, choices, nextStep, PLAIN_TEXT_MAX, splits, stepsAfter, waitsForTap, type Contact, type Run, type Step } from "./types";

/* Runs a conversation step by step, and tries again when something went wrong. */

/** known: the conversation as it was just read or saved, so it isn't read again. Every trip to the database makes the answer later. */
export async function executeRun(runId: string, known: Loaded | null = null): Promise<void> {
  for (let guard = 0; guard < 25; guard++) {
    const loaded = known ?? (await loadRun(runId));
    known = null;
    if (!loaded) return;
    const { run, automation } = loaded;
    let { contact } = loaded;
    if (!["active"].includes(run.status)) return;

    const step: Step | undefined = automation.steps[run.step_index];
    if (!step) {
      await db().from("runs").update({ status: "completed", completed_at: new Date().toISOString(), waiting_for: null }).eq("id", run.id);
      await track("run_completed", { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id });
      return;
    }
    const goTo = async (to: number, extra?: Record<string, unknown>) => {
      const moved = await claimAdvance(run, to, extra);
      known = moved && { run: moved, automation, contact };
    };
    const v = vars(contact, automation);
    const next = nextStep(automation.steps, run.step_index);
    const meta = { automation_id: automation.id, contact_id: contact.id, run_id: run.id, media_id: run.media_id };

    // Nobody answered yet: whatever comes now is the one DM Instagram allows after a comment.
    const first = run.comment_id && !run.data?.opened ? { recipient: { comment_id: run.comment_id }, about: meta } : undefined;
    const mustReply = !!first && stepsAfter(automation.steps, run.step_index).length > 0; // the rest has to wait until they write back

    try {
      switch (step.type) {
        case "opening_dm": {
          if (choices(step).length === 1 && buttonAction(step) === "next" && !run.comment_id) { // they wrote to us first, so "tap to continue" isn't needed
            if (!run.data?.opened) await track("opened", meta);
            await goTo(next, { data: { ...run.data, opened: true } });
            continue;
          }
          const usePrivateReply = !!run.comment_id && !run.data?.opened;
          const buttons = stepButtons(run, automation, "OPEN");
          const taps = waitsForTap(automation.steps, run.step_index);
          const last = !stepsAfter(automation.steps, run.step_index).length;
          const recipient: ig.Recipient = usePrivateReply ? { comment_id: run.comment_id! } : { id: contact.igsid };
          const text = fill(step.text, v);
          if (!buttons.length) {
            if (usePrivateReply) {
              const r = await ig.sendText(recipient, fitBytes(text, PLAIN_TEXT_MAX));
              await logMessage(contact.id, "out", text, undefined, r.message_id);
            } else await sendText(contact, fitBytes(text, PLAIN_TEXT_MAX));
            await track("dm_sent", meta);
            if (usePrivateReply && !last) {
              await wait(run, "open"); // no button to tap: the next step goes out once they reply
              return;
            }
            await goTo(next);
            continue;
          }
          if (!taps) {
            try {
              await sendButtons(contact, text, buttons, recipient);
            } catch (e) {
              if (!usePrivateReply || ig.isUnreachable(e)) throw e;
              // Fallback: plain private reply with the link in the text (kept whole; the text is shortened if needed)
              const tail = `\n\n${buttons.map((b) => (b.type === "web_url" ? `${b.title}: ${b.url}` : "")).join("\n")}`;
              const body = fitBytes(text, PLAIN_TEXT_MAX - Buffer.byteLength(tail)) + tail;
              await ig.sendText(recipient, body);
              await logMessage(contact.id, "out", body);
              await track("error", { ...meta, meta: { where: "opening_dm_template", message: String(e), recovered: true } });
            }
            await track("dm_sent", meta);
            await track("resource_delivered", meta);
            if (usePrivateReply && !last) {
              await wait(run, "open"); // opening a link is no reply for Instagram: the next step goes out once they write back
              return;
            }
            if (usePrivateReply) {
              await db().from("runs").update({ status: "completed", completed_at: new Date().toISOString(), waiting_for: null }).eq("id", run.id);
              await track("run_completed", meta);
              return;
            }
            await goTo(next);
            continue;
          }
          try {
            await sendButtons(contact, text, buttons, recipient);
          } catch (e) {
            if (!usePrivateReply || ig.isUnreachable(e)) throw e;
            // Fallback: plain private reply, any reply from them opens the chat
            const links = buttons.flatMap((b) => (b.type === "web_url" ? [`${b.title}: ${b.url}`] : []));
            const tail = `\n\n${[...links, askInText(step)].join("\n")}`;
            const fallback = fitBytes(text, PLAIN_TEXT_MAX - Buffer.byteLength(tail)) + tail;
            await ig.sendText(recipient, fallback);
            await logMessage(contact.id, "out", fallback);
            await track("error", { ...meta, meta: { where: "opening_dm_template", message: String(e), recovered: true } });
          }
          await track("dm_sent", meta);
          await wait(run, "open");
          return;
        }

        case "follow_gate": {
          const follows = await checkFollow(contact);
          if (follows === true) {
            await trackOnce(run, "follow_confirmed", { already: true });
            await goTo(afterChoice(automation.steps, run.step_index, "old"));
            continue;
          }
          // As the first step after a comment this is the one DM Instagram allows, so it goes out as the answer to that comment.
          if (run.comment_id && !run.data?.opened) {
            const recipient = { comment_id: run.comment_id };
            try {
              await sendFollowGate(loaded, step.text, recipient);
            } catch (e) {
              if (ig.isUnreachable(e)) throw e;
              // Fallback: plain private reply, any reply from them checks again
              const tail = `\n\n${await profileUrl()}\n\nDone? Reply "yes" here 👇`;
              const body = fitBytes(fill(step.text, v), PLAIN_TEXT_MAX - Buffer.byteLength(tail)) + tail;
              const r = await ig.sendText(recipient, body);
              await logMessage(contact.id, "out", body, undefined, r.message_id);
              await track("error", { ...meta, meta: { where: "follow_gate_template", message: String(e), recovered: true } });
            }
            await track("dm_sent", meta);
          } else await sendFollowGate(loaded, step.text);
          await track("follow_gate_shown", meta);
          await wait(run, "follow");
          return;
        }

        case "ask_email": {
          if (contact.email || run.data?.no_email) {
            await goTo(next); // already known, or they said "maybe later": don't ask
            continue;
          }
          const text = fill(step.text, v);
          if (step.allow_skip && !first) {
            await ig.sendQuickReplies({ id: contact.igsid }, text, [{ title: step.skip_label, payload: pb(run.id, "SKIP_EMAIL") }]);
            await logMessage(contact.id, "out", text);
          } else {
            await sendStep(contact, step, text, [], first);
          }
          await wait(run, "email");
          return;
        }

        case "deliver": {
          const link = `${appUrl()}/r/${run.id}`;
          await sendStep(contact, step, fill(step.text, v), automation.resource_url ? [{ type: "web_url", title: step.button_label, url: link }] : [], first);
          await track("resource_delivered", meta);
          if (step.send_email && contact.email && !run.data?.no_email) {
            const inEmail = vars({ ...contact, name: plainName(contact.name) || plainName(contact.username?.replaceAll(".", " ")) }, automation);
            try {
              const r = await sendResourceEmail({
                contactId: contact.id,
                to: contact.email,
                subject: fill(automation.email_subject || `Here's ${automation.resource_title || "your resource"}`, inEmail),
                body: fill(automation.email_body || `Hey {first_name},\n\nAs promised, here's {resource_title}. Enjoy!`, inEmail),
                resourceUrl: automation.resource_url ? link : null,
                resourceTitle: automation.resource_title,
              });
              if (!("skipped" in r)) await track("email_sent", meta);
            } catch (e) {
              await track("error", { ...meta, meta: { where: "resource_email", message: String(e) } });
            }
          }
          if (mustReply) {
            await wait(run, "open");
            return;
          }
          await goTo(next);
          continue;
        }

        case "newsletter_optin": {
          const emailLater = stepsAfter(automation.steps, run.step_index).some((s) => s.type === "ask_email");
          if ((!contact.email && !emailLater && !splits(step)) || contact.newsletter_status === "subscribed" || contact.newsletter_status === "pending") {
            await goTo(afterChoice(automation.steps, run.step_index, contact.newsletter_status === "subscribed" || contact.newsletter_status === "pending" ? "yes" : "no")); // nothing to ask
            continue;
          }
          await sendStep(contact, step, fill(step.text, v), [
            { type: "postback", title: step.yes_label, payload: pb(run.id, "NL_YES") },
            { type: "postback", title: step.no_label, payload: pb(run.id, "NL_NO") },
          ], first);
          await wait(run, "newsletter");
          return;
        }

        case "message": {
          const text = fill(step.text, v);
          const taps = waitsForTap(automation.steps, run.step_index);
          // A button that goes on is left out when nothing comes after it.
          const buttons = stepButtons(run, automation, "NEXT").filter((b) => taps || b.type === "web_url");
          await sendStep(contact, step, text, buttons, first);
          if (taps || mustReply) {
            await wait(run, taps ? "next" : "open");
            return;
          }
          await goTo(next);
          continue;
        }

        case "tag": {
          const tags = Array.from(new Set([...(contact.tags || []), step.tag]));
          const { data } = await db().from("contacts").update({ tags }).eq("id", contact.id).select("*").single();
          if (data) contact = data as Contact;
          await goTo(next);
          continue;
        }

        case "delay": {
          if (step.seconds <= 8) {
            await new Promise((r) => setTimeout(r, step.seconds * 1000));
            await claimAdvance(run, next); // read again: they may have done something in the meantime
            continue;
          }
          // longer delays are resumed by /api/cron
          await db()
            .from("runs")
            .update({ status: "waiting", waiting_for: "delay", resume_at: new Date(Date.now() + step.seconds * 1000).toISOString() })
            .eq("id", run.id);
          return;
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (ig.isTemporary(e) && (await tryLater(run, message))) return;
      await db().from("runs").update({ status: "failed", error: message, updated_at: new Date().toISOString() }).eq("id", run.id);
      await track("error", { ...meta, meta: { where: step.type, message } });
      return;
    }
  }
}

// Minutes until the same step is tried again after a temporary problem. After the last one the conversation has failed.
const RETRY_AFTER = [2, 5, 15, 60, 180];
const CUT_OFF_AFTER = 3 * 60_000; // longer than a function can run (60 seconds)

/** Puts the current step back in line. False when it was tried often enough. */
async function tryLater(run: Run, error: string, now = false): Promise<boolean> {
  const before = run.data?.retry as { step: number; count: number } | undefined;
  const count = before?.step === run.step_index ? before.count : 0;
  if (count >= RETRY_AFTER.length) return false;
  const wait = now ? 0 : RETRY_AFTER[count] * 60_000;
  await db()
    .from("runs")
    .update({ status: "waiting", waiting_for: "retry", resume_at: new Date(Date.now() + wait).toISOString(), error, updated_at: new Date().toISOString(), data: { ...run.data, retry: { step: run.step_index, count: count + 1 } } })
    .eq("id", run.id)
    .eq("status", "active")
    .eq("step_index", run.step_index);
  return true;
}

/** Conversations that stopped halfway because the app was cut off. Only recent ones: nobody wants a DM days later. */
async function rescueCutOff() {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const { data } = await db().from("runs").select("*").eq("status", "active").lt("updated_at", ago(CUT_OFF_AFTER)).gte("updated_at", ago(24 * 3600_000)).limit(50);
  for (const r of (data || []) as Run[]) {
    const error = "The app was cut off.";
    if (await tryLater(r, error, true)) continue;
    await db().from("runs").update({ status: "failed", error }).eq("id", r.id).eq("status", "active");
    await track("error", { automation_id: r.automation_id, contact_id: r.contact_id, run_id: r.id, meta: { where: "cut_off", message: error } });
  }
}

/** Called by cron: try again what went wrong, resume delays, expire stale runs. */
export async function resumeDueRuns() {
  await rescueCutOff();
  const now = new Date().toISOString();
  const { data: again } = await db().from("runs").select("*").eq("status", "waiting").eq("waiting_for", "retry").lte("resume_at", now).limit(50);
  for (const r of (again || []) as Run[]) {
    const { data: mine } = await db()
      .from("runs")
      .update({ status: "active", waiting_for: null, resume_at: null, error: null, updated_at: now })
      .eq("id", r.id)
      .eq("status", "waiting")
      .eq("waiting_for", "retry")
      .select("id");
    if (mine?.length) await executeRun(r.id);
  }
  const { data: due } = await db().from("runs").select("*").eq("status", "waiting").eq("waiting_for", "delay").lte("resume_at", now).limit(50);
  for (const r of (due || []) as Run[]) {
    const loaded = await loadRun(r.id);
    if (loaded && (await claimAdvance(r, nextStep(loaded.automation.steps, r.step_index), { resume_at: null }))) await executeRun(r.id);
  }
  // Instagram only allows replies within 24h of the person's last message.
  const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
  await db().from("runs").update({ status: "expired" }).eq("status", "waiting").neq("waiting_for", "delay").lt("updated_at", cutoff);
  return (due?.length || 0) + (again?.length || 0);
}
