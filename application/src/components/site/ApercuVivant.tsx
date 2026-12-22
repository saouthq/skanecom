"use client";

import { useEffect, useRef, useState } from "react";

/* ============================================================================
   UNE VITRINE DE DÉMONSTRATION, EN APERÇU VIVANT (site public de SkanEcom) —
   la vraie boutique, au format d'un ordinateur (1 280 × 800) ou d'un
   téléphone (390 × 844), ramenée à la largeur de son cadre. Elle ne se
   charge qu'en approchant de l'écran (« visible »), ou une fois la page
   prête (« apres-chargement », pour l'ouverture : la page s'affiche d'abord).
   Elle ne se manipule pas : le lien posé dessus l'ouvre dans un onglet.
   Dans un cadre, la vitrine ne compte pas la visite et ne demande pas
   l'accord pour les pixels (MesureAudience, PixelsPub).
   ========================================================================== */

const APPAREILS = {
  ordinateur: { l: 1280, h: 800 },
  telephone: { l: 390, h: 844 },
} as const;

export function ApercuVivant({ url, nom, appareil = "ordinateur", charger = "visible", lien = true }: {
  url: string;
  nom: string;
  appareil?: keyof typeof APPAREILS;
  charger?: "visible" | "apres-chargement";
  lien?: boolean;
}) {
  const d = APPAREILS[appareil];
  const boite = useRef<HTMLDivElement>(null);
  const [echelle, setEchelle] = useState(0);
  const [source, setSource] = useState<string | null>(null);
  const [pret, setPret] = useState(false);

  // L'échelle suit la largeur du cadre.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const mesure = () => setEchelle(el.getBoundingClientRect().width / d.l);
    mesure();
    const ro = new ResizeObserver(mesure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [d.l]);

  // La vitrine ne se charge qu'au moment voulu.
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    if (charger === "apres-chargement") {
      let fini = false;
      const go = () => { if (!fini) setSource(url); };
      const plusTard = () => {
        if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(go, { timeout: 2500 });
        else setTimeout(go, 600);
      };
      if (document.readyState === "complete") plusTard();
      else window.addEventListener("load", plusTard, { once: true });
      return () => { fini = true; window.removeEventListener("load", plusTard); };
    }
    const io = new IntersectionObserver((entrees) => {
      if (entrees.some((e) => e.isIntersecting)) { setSource(url); io.disconnect(); }
    }, { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [charger, url]);

  return (
    <div ref={boite} className="sp-apercu" data-appareil={appareil} data-pret={pret ? "" : undefined}
      style={{ aspectRatio: `${d.l} / ${d.h}` }}>
      {source ? (
        <iframe
          src={source}
          title={`La vitrine ${nom}, au format ${appareil === "telephone" ? "téléphone" : "ordinateur"}`}
          tabIndex={-1}
          aria-hidden="true"
          onLoad={() => setPret(true)}
          style={{ inlineSize: d.l, blockSize: d.h, transform: `scale(${echelle})` }}
        />
      ) : null}
      {lien ? (
        <a className="sp-apercu-lien" href={url} target="_blank" rel="noopener" aria-label={`Ouvrir la vitrine ${nom} dans un nouvel onglet`} />
      ) : null}
    </div>
  );
}
