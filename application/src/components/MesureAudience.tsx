"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { PANIER_AJOUT } from "@/lib/panier-contrat";
import { ETAPE_VISITE, type EtapeVisite } from "@/lib/etapes-visite";
import { pagePrivee } from "@/lib/page-privee";

/* ============================================================================
   LA MESURE D'AUDIENCE (réglage vitrine.statistiques) — à chaque page vue,
   un signal au serveur (/stats) : le chemin, et pour la première, le site
   d'où l'on vient et la campagne du lien d'arrivée (utm_campaign,
   utm_source). Un article ajouté au panier envoie aussi le sien (l'étape
   « panier » de l'entonnoir) ; la page de vente, le produit regardé et la
   commande commencée (lib/etapes-visite.ts). Ni cookie, ni stockage dans le navigateur : le
   serveur reconnaît le visiteur le temps d'une journée seulement, par une
   empreinte salée du jour (…_visites_vitrine.sql). Un navigateur qui
   demande à ne pas être suivi (Do Not Track, Global Privacy Control)
   n'envoie rien.
   ========================================================================== */

function suivi(): boolean {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  // Dans un cadre (l'aperçu de l'écran « Apparence ») : l'équipe, pas un visiteur.
  if (window.self !== window.top) return false;
  return !(n.doNotTrack === "1" || n.globalPrivacyControl === true);
}

function signale(corps: Record<string, string>): void {
  if (pagePrivee(corps.chemin)) return; // (le lien d'un devis : son adresse est sa clé)
  const texte = JSON.stringify(corps);
  const envoye = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/stats", new Blob([texte], { type: "text/plain" }));
  if (!envoye) void fetch("/stats", { method: "POST", body: texte, keepalive: true }).catch(() => {});
}

export function MesureAudience() {
  const chemin = usePathname();
  const premiere = useRef(true);

  useEffect(() => {
    if (!suivi()) return;
    if (premiere.current) {
      const p = new URLSearchParams(location.search);
      signale({ chemin, source: document.referrer, campagne: p.get("utm_campaign") ?? "", support: p.get("utm_source") ?? "" });
    } else {
      signale({ chemin, source: "" });
    }
    premiere.current = false;
  }, [chemin]);

  useEffect(() => {
    if (!suivi()) return;
    const ajout = () => signale({ chemin: location.pathname, evenement: "panier" });
    const etape = (e: Event) => signale({ chemin: location.pathname, evenement: (e as CustomEvent<EtapeVisite>).detail });
    window.addEventListener(PANIER_AJOUT, ajout);
    window.addEventListener(ETAPE_VISITE, etape);
    return () => {
      window.removeEventListener(PANIER_AJOUT, ajout);
      window.removeEventListener(ETAPE_VISITE, etape);
    };
  }, []);

  /* La vitesse réelle de la page (migration …_referencement_vitesse) : ce que le navigateur a
     mesuré pendant cette visite — l'affichage du plus grand élément (LCP), la stabilité (CLS),
     la réaction au toucher (INP) — envoyé une fois, quand le visiteur quitte la page. Les trois
     mesures que Google regarde, vues depuis les vrais téléphones. Seulement pour une page
     chargée pour de bon (pas une navigation interne : le navigateur n'y mesure pas l'affichage). */
  useEffect(() => {
    if (!suivi() || typeof PerformanceObserver === "undefined") return;
    const depart = location.pathname;
    let lcp = 0;
    let cls = 0;
    let fenetre = 0, debutFenetre = 0, dernier = 0;
    const interactions = new Map<number, number>();
    const observateurs: PerformanceObserver[] = [];
    const observe = (type: string, lit: (e: PerformanceEntry) => void, options: PerformanceObserverInit = {}) => {
      try {
        const o = new PerformanceObserver((liste) => liste.getEntries().forEach(lit));
        o.observe({ type, buffered: true, ...options });
        observateurs.push(o);
      } catch {
        // une mesure que ce navigateur ne connaît pas : elle manquera, c'est tout
      }
    };
    observe("largest-contentful-paint", (e) => { lcp = e.startTime; });
    // La stabilité : la pire « fenêtre » de décalages (une seconde entre deux, cinq au plus), hors ceux qui suivent un geste.
    observe("layout-shift", (e) => {
      const d = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (d.hadRecentInput) return;
      if (fenetre > 0 && e.startTime - dernier < 1000 && e.startTime - debutFenetre < 5000) fenetre += d.value;
      else { fenetre = d.value; debutFenetre = e.startTime; }
      dernier = e.startTime;
      if (fenetre > cls) cls = fenetre;
    });
    // La réaction : la plus lente des interactions (chacune vaut son événement le plus long).
    observe("event", (e) => {
      const d = e as PerformanceEntry & { interactionId?: number };
      if (!d.interactionId) return;
      interactions.set(d.interactionId, Math.max(interactions.get(d.interactionId) ?? 0, e.duration));
    }, { durationThreshold: 40 } as PerformanceObserverInit);

    let envoye = false;
    const envoie = () => {
      if (envoye || document.visibilityState !== "hidden") return;
      envoye = true;
      const inp = interactions.size ? Math.max(...interactions.values()) : 0;
      if (lcp <= 0 && inp <= 0) return;
      signale({ chemin: depart, evenement: "vitesse", lcp: String(Math.round(lcp)), inp: String(Math.round(inp)), cls: cls.toFixed(3) });
    };
    document.addEventListener("visibilitychange", envoie);
    return () => {
      document.removeEventListener("visibilitychange", envoie);
      observateurs.forEach((o) => o.disconnect());
    };
  }, []);

  return null;
}
