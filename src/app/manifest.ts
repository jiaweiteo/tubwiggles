import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tubwiggles — Social Running & Run Clubs",
    short_name: "Tubwiggles",
    description:
      "Join social runs, discover local running clubs, pick pace groups, and access meetup routes offline.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF8F4",
    theme_color: "#C63B19",
    orientation: "portrait",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
