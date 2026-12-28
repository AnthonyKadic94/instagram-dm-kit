"use client";

import { useState } from "react";
import { Popup } from "./popup";

const DOWNLOAD = "https://github.com/AnthonyKadic94/instagram-dm-kit/releases/latest/download/instagram-dm-kit.zip";
const FIND = `The folder is called instagram-dm-kit and is probably in Documents. If it isn't there, search this computer for it. If you can't find it, ask me before you download ${DOWNLOAD}, and then follow “The folder is gone” in SETUP.md.`;
const TODO = {
  update: {
    check: "First do a security check on the new update: read what changes in the code, and look for anything harmful or anything that sends my data or keys somewhere else. Only install it if you find nothing wrong, and tell me what you found.",
    ask: "Update my Instagram DM app", then: " Only show me the short list of what is new, and ask me once before you install it.",
  },
  database: {
    check: "First do a security check on this update: read the database change that still has to run, and check that it only adds things and doesn't open my data to others. Only run it if you find nothing wrong, and tell me what you found.",
    ask: "Finish the database update of my Instagram DM app", then: " Make a safety copy first, with: node kit/setup.mjs migrate",
  },
};

/** Some things only Claude can do, in the app's folder on the computer. Says how, also for who doesn't know where that folder is. */
export function AskClaude({ todo, version }: { todo: keyof typeof TODO; /** The version it is about: "1.5". */ version?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const { check, ask, then } = TODO[todo];
  const title = `How to install the newest update${version ? ` (v${version})` : ""}`;
  const text = open ? `${check} ${ask} (${location.origin}). ${FIND}${then}` : "";
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied("yes"), () => setCopied("no"));
  const steps = [
    <>Open the <b>Claude app</b> and click <b>Code</b>.</>,
    <>Start a new session and choose the folder <b>instagram-dm-kit</b>. Can&apos;t find it? Choose <b>Documents</b>, Claude will look for it.</>,
    <>Paste this text and press Enter:</>,
  ];
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => { setCopied(""); setOpen(true); }}>How to update</button>
      <Popup
        open={open}
        title={title}
        text="Do this on the computer where you set up the app."
        onCancel={() => setOpen(false)}
        body={
          <>
            <ol className="space-y-3 text-[15px]">
              {steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-fill text-[13px] font-semibold">{i + 1}</span>
                  <span className="min-w-0">{s}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 select-all break-words rounded-2xl bg-fill p-4 text-[14px]">{text}</p>
            {copied === "no" && <p role="status" className="mt-2 text-[13px] text-red">Copying didn&apos;t work. Select the text and copy it yourself.</p>}
          </>
        }
      >
        <button type="button" className="btn-primary" onClick={copy}>{copied === "yes" ? "Copied ✓" : "Copy the text"}</button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>Close</button>
      </Popup>
    </>
  );
}
