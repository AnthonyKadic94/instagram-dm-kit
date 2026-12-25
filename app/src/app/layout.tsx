import type { Metadata, Viewport } from "next";
import { getHide, getMenu, getTheme, THEME_COLOR } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "DM Automation for Instagram",
  description: "Instagram comment-to-DM automation",
  robots: { index: false, follow: false },
  // iPhone: "Add to Home Screen" opens it full-screen like an app
  appleWebApp: { capable: true, title: process.env.APP_NAME || "DM Automation for Instagram", statusBarStyle: "default" },
};

export async function generateViewport(): Promise<Viewport> {
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover", // use the whole iPhone screen; layouts pad for the notch / home bar
    themeColor: THEME_COLOR[await getTheme()],
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme={await getTheme()} data-menu={await getMenu()} data-hide={(await getHide()) ? "" : undefined} className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
