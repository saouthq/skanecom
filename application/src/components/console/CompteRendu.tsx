"use client";

import { useEffect, useRef, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { compteDuRendu, modesDeRendre, type CompteDuRendu, type PeutRendre } from "@/lib/gestion/rendre";
import { millimes } from "@/lib/console/import";
import { typographie } from "@/lib/typographie";

/** Ce que fera ce rendu : ce qui se déduit, ce qui sort ; ou pourquoi ça ne se peut pas, et le chemin (lib/gestion/rendre.ts).
 *  Noter un règlement revient à la direction et à la comptabilité : les autres savent à qui le demander. */
export function PhraseDuCompte({ c, slug, peutRegler }: { c: CompteDuRendu | null; slug: string; peutRegler: boolean }) {
  if (!c) return null;
  if (!c.refuse) return <p className="aide bo-compte">{typographie(c.texte)}</p>;
  return (
    <p className="aide bo-dabord" role="note">
      <Icone nom="alerte" taille={14} />
      <span>{typographie(c.texte)}{!c.origine ? null : peutRegler
        ? <>{" "}<a className="lien" href={`/gestion/${slug}/commandes/${encodeURIComponent(c.origine)}#t-reglement`}>Noter le règlement</a></>
        : " La direction ou la comptabilité le note."}</span>
    </p>
  );
}

/** Dans un formulaire ordinaire : la phrase suit le montant et le choix, et la liste ne laisse que ce qui convient à cette
 *  somme (« déduit » ne suffit plus quand elle dépasse ce qu'il doit). Sans JavaScript, la phrase du départ reste, et la
 *  base applique la même règle. */
export function CompteRendu({ rendre, commande = null, slug, peutRegler, montant, mode, depart }: {
  rendre: PeutRendre | null;
  /** La commande dont on parle, quand l'écran n'est pas sur elle. */
  commande?: string | null;
  slug: string; peutRegler: boolean;
  /** Les noms des champs : la somme, et comment. */
  montant: string; mode: string;
  depart: { montant: number; mode: string };
}) {
  const ici = useRef<HTMLDivElement>(null);
  const [lu, setLu] = useState(depart);
  useEffect(() => {
    const f = ici.current?.closest("form");
    const choix = f?.elements.namedItem(mode);
    if (!f || !rendre || !(choix instanceof HTMLSelectElement)) return;
    const suit = () => {
      const m = millimes((f.elements.namedItem(montant) as HTMLInputElement | null)?.value ?? "");
      const somme = m === null || Number.isNaN(m) ? 0 : m;
      const permis: string[] = modesDeRendre(rendre, somme > 0 ? somme : null);
      const tous: string[] = modesDeRendre(rendre);
      for (const o of choix.options) if (tous.includes(o.value)) o.disabled = permis.length > 0 && !permis.includes(o.value);
      if (choix.selectedOptions[0]?.disabled) choix.value = permis[0];
      setLu({ montant: somme, mode: choix.value });
    };
    suit();
    // (« rendu » : le montant a suivi les pièces — MontantRendu)
    const quand = ["input", "change", "rendu"];
    const remis = () => window.setTimeout(suit);
    quand.forEach((e) => f.addEventListener(e, suit));
    f.addEventListener("reset", remis);
    return () => { quand.forEach((e) => f.removeEventListener(e, suit)); f.removeEventListener("reset", remis); };
  }, [rendre, montant, mode]);
  const dit = ["aucun", "deja"].includes(lu.mode) ? null : compteDuRendu(rendre, lu.montant, commande);
  return <div ref={ici} className="bo-compte-rendu" aria-live="polite"><PhraseDuCompte c={dit} slug={slug} peutRegler={peutRegler} /></div>;
}
