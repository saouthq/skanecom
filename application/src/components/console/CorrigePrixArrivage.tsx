"use client";

import { useState } from "react";
import { QuestionPrix } from "./QuestionPrix";
import { chiffresLatins } from "@/lib/chiffres";
import { millimes } from "@/lib/console/import";
import { prixSurprenants } from "@/lib/gestion/achats";
import type { LigneArrivage } from "@/lib/gestion/arrivages";
import { enNombre } from "@/lib/gestion/mots";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   CORRIGER LES PRIX D'UN ARRIVAGE DÉJÀ REÇU — la virgule oubliée se voit
   souvent après : Mourad refaisait la moyenne lui-même pour la taper sur la
   fiche (alpha, N100). Seulement les prix, seulement ce qui est entré ; les
   pièces, elles, se corrigent au stock. La base refait la moyenne et garde la
   trace (gestion_corriger_prix_arrivage) ; les mois passés ne bougent pas.

   Un formulaire ordinaire : sans JavaScript, on corrige et on envoie.
   ========================================================================== */

export function CorrigePrixArrivage({ action, arrivageId, lignes, achats }: {
  action: string; arrivageId: string;
  /** Les lignes entrées en stock, avec ce qui est vraiment arrivé. */
  lignes: (LigneArrivage & { recue: number })[];
  achats: { prix: Record<string, number>; couts: Record<string, number | null>; ventes: Record<string, number>; sans_tva: boolean };
}) {
  const [prix, setPrix] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(achats.prix).map(([k, m]) => [k, formateMontant(m)])));
  const ht = achats.sans_tva ? "" : " HT";
  const lu = (id: string) => millimes(prix[id] ?? "");
  const illisibles = lignes.filter((l) => Number.isNaN(lu(l.variante_id) ?? 0)).length;
  const changees = lignes.filter((l) => { const m = lu(l.variante_id); return m !== null && !Number.isNaN(m) && m !== achats.prix[l.variante_id]; });
  // À quoi comparer : le prix de vente, pas la moyenne du jour. C'est elle que le mauvais prix a faussée.
  const surprenants = prixSurprenants(changees.map((l) => ({
    nom: `${l.produit}${l.libelle ? `, ${l.libelle}` : ""}`, prix: lu(l.variante_id), connu: null, vente: achats.ventes[l.variante_id],
  })));

  return (
    <form method="post" action={action} className="ar-recevoir ar-corriger" data-prix="">
      <input type="hidden" name="geste" value="prix" />
      <input type="hidden" name="arrivage_id" value={arrivageId} />
      <p className="aide">
        Le bon disait un autre prix : corrigez-le ici. Le prix d&apos;achat moyen, la marge et les ventes de ce mois suivent. Les mois passés ne bougent pas.
      </p>
      <p className="ar-entetes discret" aria-hidden="true"><span>Article</span><span>Prix d&apos;achat{ht}</span></p>
      <ul className="rc-lignes" role="list">
        {lignes.map((l) => (
          <li key={l.variante_id} className="rc-ligne" data-saisie="">
            <label htmlFor={`pc-${arrivageId}-${l.variante_id}`} className="rc-quoi">
              <b>{l.produit}</b>
              <span className="discret tabular-nums">{[l.libelle, l.sku].filter(Boolean).join(" · ")}</span>
            </label>
            <input type="hidden" name={`a:${l.variante_id}`} value={l.variante_id in achats.prix ? formateMontant(achats.prix[l.variante_id]) : ""} />
            <span className="rc-stock tabular-nums">{enNombre(l.recue)} reçue{l.recue > 1 ? "s" : ""}</span>
            <input id={`pc-${arrivageId}-${l.variante_id}`} name={`p:${l.variante_id}`} className="entree ar-prix tabular-nums" inputMode="decimal" autoComplete="off"
                   value={prix[l.variante_id] ?? ""} placeholder="Prix" aria-invalid={Number.isNaN(lu(l.variante_id) ?? 0) || undefined}
                   aria-label={`Prix d'achat unitaire${ht}, TND : ${l.produit}${l.libelle ? `, ${l.libelle}` : ""}`}
                   onChange={(e) => setPrix((a) => ({ ...a, [l.variante_id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))} />
          </li>
        ))}
      </ul>
      {illisibles ? <p className="rc-total ar-total" aria-live="polite"><span className="rc-invalide">{illisibles > 1 ? `${enNombre(illisibles)} prix illisibles` : "Un prix illisible"} : écrivez par exemple 12,500.</span></p> : null}
      <QuestionPrix id={`pc-${arrivageId}`} surprenants={surprenants} ht={ht} disabled={changees.length === 0 || illisibles > 0}>
        {changees.length > 1 ? "Corriger ces prix" : "Corriger ce prix"}
      </QuestionPrix>
    </form>
  );
}
