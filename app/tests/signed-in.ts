// Stand-ins for tests of server actions: the owner is signed in, and there are no pages to refresh.
export const requireOwner = async () => {};
export const authClient = async () => ({});
export const revalidatePath = () => {};
export const revalidateTag = () => {};
export const unstable_cache = <T>(f: T) => f;
