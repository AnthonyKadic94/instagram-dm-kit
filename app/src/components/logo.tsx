import logo from "./logo.png";

/** The orange logo from agenticimpala.com (header and login). The Home Screen and browser icons are src/app/apple-icon.png and icon.png. */
export function Logo({ height }: { height: number }) {
  return <img src={logo.src} alt="" width={logo.width} height={logo.height} style={{ height, width: "auto" }} className="shrink-0" />;
}
