import "server-only";
import { cookies } from "next/headers";
import { FLOW_COOKIE, SMALL_COOKIE } from "./small-menu";

export type Theme = "light" | "dark";
export const THEME_COOKIE = "theme";
export const HIDE_COOKIE = "hide";
export type MenuPlace = "bottom" | "side";
export const MENU_COOKIE = "menu";
/** Colour of the browser bar and the iPhone status bar area. */
export const THEME_COLOR: Record<Theme, string> = { light: "#e4eed6", dark: "#111210" };

/** Settings > Hide sensitive data, for this device. Read on the server, so nothing is visible for a moment first. */
export const getHide = async () => (await cookies()).get(HIDE_COOKIE)?.value === "1";

/** Settings > Appearance > Menu, for this device. "side" is on the left on a laptop, and a button at the top right on a phone. */
export const getVisualFlow = async () => (await cookies()).get(FLOW_COOKIE)?.value === "visual";
export const getSmallMenu = async () => (await cookies()).get(SMALL_COOKIE)?.value === "1";
export const getMenu = async (): Promise<MenuPlace> => ((await cookies()).get(MENU_COOKIE)?.value === "side" ? "side" : "bottom");

/** The theme chosen on this device (Settings > Appearance). Read on the server, so a page never opens in the wrong colours first. */
export async function getTheme(): Promise<Theme> {
  return (await cookies()).get(THEME_COOKIE)?.value === "dark" ? "dark" : "light";
}
