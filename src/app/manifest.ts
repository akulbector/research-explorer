import type { MetadataRoute } from "next";

// Lets the site be added to a phone's home screen and open without the browser's address bar.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Research Explorer",
    short_name: "Research",
    description: "A personal feed of new, classic and rising research in the topics I follow.",
    start_url: "/",
    display: "standalone",
    background_color: "#161514",
    theme_color: "#161514",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
