"use client";

import { useEffect, useRef, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { choixDeRendre, compteDuRendu, modesDeRendre, type CompteDuRendu, type PeutRendre } from "@/lib/gestion/rendre";
import { millimes } from "@/lib/console/import";
import { typographie } from "@/lib/typographie";

/** Ce que fera ce rendu : ce qui se déduit, ce qui sort ; ou pourquoi ça ne se peut pas (lib/gestion/rendre.ts). */
export function PhraseDuCompte({ c }: { c: CompteDuRendu | null }) {
  if (!c) return null;
  return c.refuse
    ? <p className="aide bo-dabord" role="note"><Icone nom="alerte" taille={14} /> <span>{typographie(c.texte)}</span></p>
    : <p className="aide bo-compte">{typographie(c.texte)}</p>;
}

/** Dans un formulaire ordinaire : la phrase suit le montant et le choix, et la liste ne laisse que ce qui convient à cette
 *  somme (« déduit » ne suffit plus quand elle dépasse ce qu'il doit). Sans JavaScript, la phrase du départ reste, et la
 *  base applique la même règle. */
export function CompteRendu({ rendre, ici: numero = null, montant, mode, depart }: {
  rendre: PeutRendre | null;
  /** La commande que montre l'écran. */
  ici?: string | null;
  /** Les noms des champs : la somme, et comment. */
  montant: string; mode: string;
  depart: { montant: number; mode: string };
}) {
  const boite = useRef<HTMLDivElement>(null);
  const [lu, setLu] = useState(depart);
  useEffect(() => {
    const f = boite.current?.closest("form");
    const choix = f?.elements.namedItem(mode);
    if (!f || !rendre || !(choix instanceof HTMLSelectElement)) return;
    const suit = () => {
      const m = millimes((f.elements.namedItem(montant) as HTMLInputElement | null)?.value ?? "");
      const somme = m === null || Number.isNaN(m) ? 0 : m;
      const permis: string[] = modesDeRendre(rendre, somme > 0 ? somme : null);
      const tous: string[] = choixDeRendre(rendre, depart.montant);
      for (const o of choix.options) if (tous.includes(o.value)) o.disabled = permis.length > 0 && !permis.includes(o.value);
      const juste = permis.find((m) => [...choix.options].some((o) => o.value === m));
      if (choix.selectedOptions[0]?.disabled && juste) choix.value = juste;
      setLu({ montant: somme, mode: choix.value });
    };
    suit();
    // (« rendu » : le montant a suivi les pièces — MontantRendu)
    const quand = ["input", "change", "rendu"];
    const remis = () => window.setTimeout(suit);
    quand.forEach((e) => f.addEventListener(e, suit));
    f.addEventListener("reset", remis);
    return () => { quand.forEach((e) => f.removeEventListener(e, suit)); f.removeEventListener("reset", remis); };
  }, [rendre, montant, mode, depart.montant]);
  const dit = ["aucun", "deja"].includes(lu.mode) ? null : compteDuRendu(rendre, lu.montant, numero);
  return <div ref={boite} className="bo-compte-rendu" aria-live="polite"><PhraseDuCompte c={dit} /></div>;
}
