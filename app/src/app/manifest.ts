import type { MetadataRoute } from "next";

/** Lets you add the dashboard to your iPhone Home Screen as an app (Share → Add to Home Screen). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: process.env.APP_NAME || "DM Automation for Instagram",
    short_name: process.env.APP_NAME || "DM Automation",
    description: "Instagram comment-to-DM automation",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f1f2ec",
    theme_color: "#e4eed6",
    icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
