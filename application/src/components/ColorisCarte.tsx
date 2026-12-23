"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";

/* ============================================================================
   LES PASTILLES DE COULEUR D'UNE CARTE — elles montrent la pièce dans leur
   couleur : au survol (souris) la photo de la carte passe à cette couleur, et
   revient quand on quitte les pastilles ; un appui la garde, et la carte ouvre
   alors la fiche sur cette couleur (?couleur=…, comme depuis une liste filtrée).

   La carte reste rendue par le serveur : la photo est celle du <img> de la
   carte, dont on change l'adresse (et qu'on rend telle quelle en sortant).
   ========================================================================== */

export type ColorisDeCarte = { nom: string; teinte: string; image?: string };

/** Les deux tailles servies par convention (« …-600.webp », « …-1200.webp »). */
function jeu(image: string): string {
  return /-1200\.webp$/.test(image) ? `${image.replace(/-1200\.webp$/, "-600.webp")} 600w, ${image} 1200w` : "";
}

export function ColorisCarte({ couleurs, reste, piece }: { couleurs: ColorisDeCarte[]; reste: number; piece: string }) {
  const racine = useRef<HTMLSpanElement>(null);
  const origine = useRef<{ src: string; srcset: string } | null>(null);
  const [choisie, setChoisie] = useState<string | null>(null);

  const carte = () => racine.current?.closest<HTMLElement>(".ed-carte") ?? null;
  const montrer = (nom: string | null) => {
    const c = carte();
    const img = c?.querySelector<HTMLImageElement>("img.photo-principale");
    if (!c || !img) return;
    if (!origine.current) origine.current = { src: img.src, srcset: img.srcset };
    const image = nom ? couleurs.find((x) => x.nom === nom)?.image : undefined;
    if (image) {
      img.srcset = jeu(image);
      img.src = image;
      c.setAttribute("data-coloris", "");
    } else {
      img.srcset = origine.current.srcset;
      img.src = origine.current.src;
      c.removeAttribute("data-coloris");
    }
  };

  // Une couleur gardée : la carte ouvre la fiche sur elle. Le clic est repris avant le lien (en
  // capture, sur la carte) : lui ne connaît que l'adresse sans couleur.
  useEffect(() => {
    const c = carte();
    const lien = c?.querySelector<HTMLAnchorElement>("a.ed-carte-lien");
    if (!c || !lien || !choisie) return;
    const ouvrir = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !lien.contains(e.target)) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const u = new URL(lien.href);
      u.searchParams.set("couleur", choisie);
      window.location.assign(u.pathname + u.search);
    };
    c.addEventListener("click", ouvrir, true);
    return () => c.removeEventListener("click", ouvrir, true);
  }, [choisie]);

  return (
    <span ref={racine} className="ed-coloris" onPointerLeave={(e) => { if (e.pointerType === "mouse") montrer(choisie); }}>
      {couleurs.map((c) => (
        <button key={c.nom} type="button" className="ed-coloris-choix" aria-label={t.catalogue.voirEnCouleur(c.nom, piece)} title={c.nom} aria-pressed={choisie === c.nom}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") montrer(c.nom); }}
          onFocus={() => montrer(c.nom)}
          onBlur={() => montrer(choisie)}
          onClick={() => { const suivante = choisie === c.nom ? null : c.nom; setChoisie(suivante); montrer(suivante); }}>
          <i style={{ background: c.teinte }} aria-hidden="true" />
        </button>
      ))}
      {reste > 0 ? <span aria-hidden="true">+{reste}</span> : null}
    </span>
  );
}
