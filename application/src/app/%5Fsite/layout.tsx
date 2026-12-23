import type { Viewport } from "next";
import { cleSiteTurnstile } from "@/lib/turnstile";

/* ============================================================================
   LE SITE PUBLIC DE SKANECOM — racine (skanecom.com ; la façade réécrit son
   adresse vers /_site/…). Il vend SkanEcom aux commerçants : l'offre, les
   modèles, les formules, « Demander ma boutique ».

   Sa feuille (site.css) est importée par ses pages, pas ici : le CSS des
   layouts racines part dans une seule feuille commune (voir le layout de la
   console). Aucune feuille des vitrines ni de la console n'y est chargée.
   ========================================================================== */

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FFFFFF" };

export default function RacineSite({ children }: { children: React.ReactNode }) {
  const cle = cleSiteTurnstile();
  return (
    <html lang="fr" dir="ltr">
      <head>{cle ? <meta name="skanecom-turnstile" content={cle} /> : null}</head>
      <body className="sp">{children}</body>
    </html>
  );
}
