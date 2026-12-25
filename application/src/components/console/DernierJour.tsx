"use client";

import { useState } from "react";
import { estUnJour, jourLisible } from "@/lib/jours";

/** Une promotion en cours qui a une fin : son nom, et son dernier jour. */
export type FinDePromotion = { nom: string; jour: string };

/** Le dernier jour d'un bloc de la vitrine ou de l'annonce : passé ce jour, il s'en va tout seul (alpha, Nadia N104 :
 *  « Soldes jusqu'au 31 janvier » restait en grand en février). Les promotions en cours proposent leur dernier jour. */
export function DernierJour({ id, valeur, aide, fins = [], changer }: {
  id: string;
  /** « 2027-01-31 », ou rien. */
  valeur: string | undefined;
  /** Ce qui se passe ensuite. */
  aide: string;
  fins?: FinDePromotion[];
  changer: (jour: string | undefined) => void;
}) {
  // Une année tapée chiffre par chiffre passe par « 0002 » : la saisie reste ici, et ne remonte qu'un vrai jour.
  const [vu, setVu] = useState(valeur ?? "");
  const [saisie, setSaisie] = useState(valeur ?? "");
  if ((valeur ?? "") !== vu) { setVu(valeur ?? ""); setSaisie(valeur ?? ""); }
  const poser = (v: string) => { setSaisie(v); if (v === "" || estUnJour(v)) changer(v || undefined); };
  const proposees = fins.filter((f) => f.jour !== valeur).slice(0, 3);
  return (
    <div className="champ">
      <label htmlFor={id}>Afficher jusqu&apos;au <span className="discret">(facultatif)</span></label>
      <input id={id} type="date" value={saisie} aria-describedby={`${id}-aide`} onChange={(e) => poser(e.currentTarget.value)} />
      <p id={`${id}-aide`} className="aide">{aide}</p>
      {proposees.length ? (
        <p className="dj-fins">
          {proposees.map((f) => (
            <button key={`${f.nom}-${f.jour}`} type="button" className="btn btn-second btn-petit" onClick={() => changer(f.jour)}>
              {jourLisible(f.jour)}, fin de « {f.nom} »
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}
