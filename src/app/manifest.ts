import type { MetadataRoute } from "next";

// installability identity: the TWA shell and browser install prompts read everything
// from here — name, colors, icons. display standalone is what makes it an app, not a tab.
export default function manifest(): MetadataRoute.Manifest {
  return {
    // pin app identity: without an explicit id Chromium derives it from start_url,
    // and the move to /play would read as a different app — duplicate installs,
    // orphaned shortcuts. identity must survive launch-target changes
    id: "/",
    name: "LiteDnD",
    short_name: "LiteDnD",
    description: "A text-first AI world simulation and RPG.",
    // installed users are players, not visitors: open straight into the game
    start_url: "/play",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#141312",
    theme_color: "#141312",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
