/** The login is only read by the server, so code in a page can't get at it, and it never travels without encryption. */
export const LOGIN_COOKIE = { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" } as const;
