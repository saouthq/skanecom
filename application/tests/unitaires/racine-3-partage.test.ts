import { describe, expect, test } from "bun:test";
import { imageDePartage } from "@/lib/partage";

/* L'image d'aperçu d'un lien partagé (og:image) : sa version JPEG, servie
   sous /partage/…, en 1200 × 630 — WhatsApp n'affiche pas les WebP. */

describe("imageDePartage", () => {
  test("une photo de la boutique devient sa version JPEG sous /partage, versionnée", () => {
    expect(imageDePartage("maymar/valise-1200.webp")).toEqual({
      url: "/partage/maymar/valise-1200.webp.jpg?v=1",
      width: 1200,
      height: 630,
      type: "image/jpeg",
    });
  });

  test("l'adresse reste relative (Next la complète avec le domaine de la boutique)", () => {
    expect(imageDePartage("maymar/x.webp").url.startsWith("/partage/")).toBe(true);
  });

  test("les barres de tête du chemin sont retirées : jamais « //partage »", () => {
    expect(imageDePartage("///maymar/x.webp").url).toBe("/partage/maymar/x.webp.jpg?v=1");
  });

  test("chaque segment est encodé, les barres du chemin restent", () => {
    expect(imageDePartage("dar-alia/été 2026/kilim #1.webp").url).toBe("/partage/dar-alia/%C3%A9t%C3%A9%202026/kilim%20%231.webp.jpg?v=1");
  });

  test("un « ? » ou un « & » dans un nom ne casse pas la version", () => {
    const { url } = imageDePartage("maymar/a?b&c.webp");
    expect(url).toBe("/partage/maymar/a%3Fb%26c.webp.jpg?v=1");
    expect(new URL(url, "https://maymar.tn").searchParams.get("v")).toBe("1");
  });
});
