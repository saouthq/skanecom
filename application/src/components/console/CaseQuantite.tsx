"use client";

import { useState, type ComponentProps } from "react";
import { MOT_ENTIER, saisieQuantite } from "@/lib/gestion/quantite";

/* La quantité d'une ligne (commande saisie, devis), entre ses deux boutons « − » et « + ». Ce qui se
   tape reste à l'écran : « 2,5 » se dit faux et le formulaire ne part pas, il ne devient pas 25. Vidée
   puis quittée, la case reprend la dernière quantité. */
export function CaseQuantite({ valeur, max, onQuantite, ...reste }: {
  valeur: number; max: number; onQuantite: (q: number) => void;
} & Omit<ComponentProps<"input">, "value" | "onChange" | "onBlur" | "max" | "type">) {
  // Ce qui est tapé et ne se lit pas encore comme une quantité ; null : la case montre `valeur`.
  const [brut, setBrut] = useState<{ t: string; pour: number } | null>(null);
  // (un geste sur « + » ou « − » pendant ce temps : la quantité a changé, la frappe s'efface)
  const montre = brut && brut.pour === valeur ? brut.t : null;
  const faux = !!montre;
  const mot = faux ? (/^\d+$/.test(montre) && Number(montre) > max ? `${max} au plus.` : MOT_ENTIER) : "";
  return (
    <input {...reste} inputMode="numeric" autoComplete="off" value={montre ?? valeur} aria-invalid={faux || undefined} title={mot || reste.title}
           ref={(c) => c?.setCustomValidity(mot)}
           onChange={(e) => {
             const t = saisieQuantite(e.target.value);
             const q = /^\d+$/.test(t) ? Number(t) : 0;
             if (q >= 1 && q <= max) { setBrut(null); onQuantite(q); } else setBrut({ t, pour: valeur });
           }}
           onBlur={() => { if (montre === "") setBrut(null); }} />
  );
}
