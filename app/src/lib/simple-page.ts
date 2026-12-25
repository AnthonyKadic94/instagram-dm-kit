/** Minimal standalone HTML response for public confirmation pages. button: sends the same address again, as a real choice. */
export function simplePage(title: string, body: string, status = 200, button = "") {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#f6f6f7;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center">
<div style="background:#fff;border-radius:12px;padding:40px;max-width:440px;text-align:center"><h1 style="font-size:22px;margin:0 0 12px">${title}</h1><p style="color:#555;line-height:1.6;margin:0">${body}</p>${button ? `<form method="post" style="margin:24px 0 0"><button style="background:#111;color:#fff;border:0;border-radius:999px;padding:14px 24px;font-size:16px;cursor:pointer">${button}</button></form>` : ""}</div></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
