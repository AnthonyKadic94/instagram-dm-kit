// Stand-ins for tests of server actions: the owner is signed in, and there are no pages to refresh.
export const requireOwner = async () => ({ email: "owner@example.com" });
/** What the login of this device does; a test fills it in. */
export const login: { auth: Record<string, unknown> } = { auth: {} };
export const authClient = async () => login;
export const revalidatePath = () => {};
export const revalidateTag = () => {};
export const unstable_cache = <T>(f: T) => f;
export const headers = async () => new Headers({ "x-forwarded-for": "192.0.2.1" });
export const cookies = async () => { throw new Error("no visit"); };
