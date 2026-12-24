"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { formateMontant, valeurRendue, type LigneRendue } from "@/lib/prix";

/* Le montant rendu suit les pièces qui reviennent (alpha, Mourad N065 : « 2 disjoncteurs à 7,500,
   et c'est à moi de calculer ») : ce que valent les pièces qui reviennent, au plus ce qui reste à rendre. Corrigé à la
   main, il ne bouge plus. Il prévient le formulaire (« rendu ») : la phrase d'à côté suit (CompteRendu). Sans JavaScript,
   il garde la valeur proposée par la page. */
export function MontantRendu({ lignes, plafond, fige = false, ...props }: ComponentProps<"input"> & {
  /** Chaque ligne (q_<ligne>), en millimes. */
  lignes: Record<string, LigneRendue>;
  plafond: number;
  /** Déjà connu (le livreur l'a remis) : on ne le recalcule pas. */
  fige?: boolean;
}) {
  const champ = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const f = champ.current?.form;
    if (!f || fige) return;
    let touche = false;
    const suit = (e: Event) => {
      const c = e.target as HTMLInputElement;
      if (c === champ.current) { touche = c.value.trim() !== ""; return; }
      if (touche || !c.name?.startsWith("q_") || !champ.current) return;
      const total = Object.entries(lignes).reduce((s, [id, l]) => {
        const q = Number.parseInt((f.elements.namedItem(`q_${id}`) as HTMLInputElement | null)?.value ?? "", 10);
        return s + (q > 0 ? valeurRendue(l, Math.min(q, l.quantite - l.deja)) : 0);
      }, 0);
      const rendu = Math.min(total, plafond);
      champ.current.value = rendu > 0 ? formateMontant(rendu) : "";
      f.dispatchEvent(new Event("rendu"));
    };
    const remet = () => { touche = false; };
    f.addEventListener("input", suit);
    f.addEventListener("reset", remet);
    return () => { f.removeEventListener("input", suit); f.removeEventListener("reset", remet); };
  }, [lignes, plafond, fige]);
  return <input {...props} ref={champ} />;
}
