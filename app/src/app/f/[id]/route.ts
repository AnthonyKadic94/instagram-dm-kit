import { fileUrl, libraryItem } from "@/lib/library";

/** Public address of a library item: /f/<id> opens the link, or a temporary copy of the private file. */
export async function GET(_req: Request, ctx: RouteContext<"/f/[id]">) {
  const { id } = await ctx.params;
  const item = /^[0-9a-f-]{36}$/i.test(id) ? await libraryItem(id) : null;
  const target = item?.kind === "file" && item.file ? await fileUrl(item.file.path) : item?.kind === "link" ? item.url : null;
  if (!target) return new Response("This is no longer available.", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
