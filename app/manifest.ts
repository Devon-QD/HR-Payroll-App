import type { MetadataRoute } from "next";

import { productBrand } from "@/src/config/brand";

/**
 * Lets a phone add the app to its home screen and open it without the
 * browser's bars. The same for everyone, so it holds no organisation details.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: productBrand.name,
    short_name: productBrand.name,
    description: productBrand.tagline,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#f5f6f8",
    icons: [
      { src: "/brand/edgeconnect/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/edgeconnect/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/edgeconnect/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
