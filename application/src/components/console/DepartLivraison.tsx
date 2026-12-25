"use client";

import { Icone } from "./Icone";
import { direDepart, libelleDepart, type DepartPropose, type LieuDuPanier } from "@/lib/gestion/lieux";

/* D'où part une livraison, quand la boutique a plusieurs lieux : le lieu qui a tout est proposé et le dit ; si aucun n'a
   tout, la question est posée, sans réponse d'office (alpha, Mourad N094). La saisie d'une commande et l'échange. */
export function DepartLivraison({ id, depart, lieux, choisi, onChoix, nom }: {
  id: string; depart: DepartPropose; lieux: LieuDuPanier[]; choisi: string; onChoix: (lieu: string) => void;
  /** Le nom du champ, dans un formulaire ordinaire. */
  nom?: string;
}) {
  const d = direDepart(depart, lieux, choisi);
  return (
    <div className="champ sc-large sc-depart" data-demande={d.demande ? "" : undefined}>
      <label htmlFor={id}>Elle part de</label>
      <select id={id} name={nom} className="entree" value={d.valeur} onChange={(e) => onChoix(e.target.value)} aria-describedby={`${id}-aide`}>
        {d.demande ? <option value="">Choisir le lieu…</option> : null}
        {lieux.map((l) => <option key={l.id} value={l.id}>{libelleDepart(l)}</option>)}
      </select>
      <p id={`${id}-aide`} className="aide" role="status"><Icone nom="lieu" taille={13} /> {d.phrase}</p>
    </div>
  );
}
