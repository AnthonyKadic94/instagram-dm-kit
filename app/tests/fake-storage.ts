/* eslint-disable @typescript-eslint/no-explicit-any */
/* In-memory stand-in for Supabase Storage. */
export const files: Map<string, { body: any; type: string; size: number }> = ((globalThis as any).__files ||= new Map());
export const state: { bucket: boolean; broken: boolean } = ((globalThis as any).__store ||= { bucket: false, broken: false });
const err = (message: string) => ({ data: null, error: { message } });
/** Like Supabase: one level deep, and a folder has no id. */
const inDir = (dir: string) => {
  const names = [...files.keys()].filter((k) => k.startsWith(dir + "/")).map((k) => k.slice(dir.length + 1).split("/"));
  return [...new Map(names.map((n) => [n[0], { name: n[0], id: n.length > 1 ? null : n[0] }])).values()];
};
export const storage = {
  createBucket: async () => (state.bucket ? err("The resource already exists") : ((state.bucket = true), { data: {}, error: null })),
  from: () => ({
    list: async (dir: string) => (state.broken ? err("offline") : !state.bucket ? err("Bucket not found") : { data: inDir(dir), error: null }),
    download: async (p: string) => (files.has(p) ? { data: new Blob([files.get(p)!.body]), error: null } : err("Object not found")),
    upload: async (p: string, body: string, o: any) => (!state.bucket ? err("Bucket not found") : files.has(p) ? err("Duplicate") : (files.set(p, { body, type: o.contentType, size: body.length }), { data: {}, error: null })),
    remove: async (list: string[]) => { list.forEach((p) => files.delete(p)); return { data: [], error: null }; },
    info: async (p: string) => (files.has(p) ? { data: { size: files.get(p)!.size }, error: null } : err("Object not found")),
    createSignedUploadUrl: async (p: string) => ({ data: { signedUrl: `/store/${p}` }, error: null }),
    createSignedUrl: async (p: string) => (files.has(p) ? { data: { signedUrl: `/store/${p}` }, error: null } : err("Object not found")),
  }),
};
