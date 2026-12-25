"use client";

import { useRef, useState } from "react";
import { finEcrite } from "@/lib/gestion/date-ecrite";
import { estUnJour, jourLisible, jourTunis } from "@/lib/jours";
import { typographie } from "@/lib/typographie";

/** Une promotion en cours qui a une fin : son nom, et son dernier jour. */
export type FinDePromotion = { nom: string; jour: string };

/** Le dernier jour d'un bloc de la vitrine ou de l'annonce : passé ce jour, il s'en va tout seul (alpha, Nadia N104 :
 *  « Soldes jusqu'au 31 janvier » restait en grand en février). Les promotions en cours proposent leur dernier jour. */
export function DernierJour({ id, valeur, aide, texte, formulaire, fins = [], changer }: {
  id: string;
  /** Dans un formulaire qui s'envoie : le nom de son champ, et le jour enregistré. */
  formulaire?: { nom: string; enregistre: string };
  /** « 2027-01-31 », ou rien. */
  valeur: string | undefined;
  /** Ce qui se passe ensuite. */
  aide: string;
  /** Ce que dit le bloc : « jusqu'au 28 février » y propose de le retirer ce jour-là (alpha, clients N076, console N114). */
  texte?: string;
  fins?: FinDePromotion[];
  changer: (jour: string | undefined) => void;
}) {
  // Une année tapée chiffre par chiffre passe par « 0002 » : la saisie reste ici, et ne remonte qu'un vrai jour.
  const [vu, setVu] = useState(valeur ?? "");
  const [saisie, setSaisie] = useState(valeur ?? "");
  if ((valeur ?? "") !== vu) { setVu(valeur ?? ""); setSaisie(valeur ?? ""); }
  const poser = (v: string) => { setSaisie(v); if (v === "" || estUnJour(v)) changer(v || undefined); };
  // Dans un formulaire, le champ garde sa valeur de départ : lié à l'état, React l'y recopierait, et « Pas encore enregistré »
  // disparaîtrait avant d'avoir enregistré (GardeModifications compare les deux). Un jour choisi d'un bouton s'y écrit donc à la main.
  const champ = useRef<HTMLInputElement>(null);
  const choisir = (jour: string) => {
    changer(jour);
    if (!formulaire || !champ.current) return;
    champ.current.value = jour;
    champ.current.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const ecrite = texte ? finEcrite(texte, jourTunis()) : null;
  const passee = ecrite !== null && ecrite.jour < jourTunis();
  // La date du texte d'abord ; une promotion qui finit le même jour ne se propose pas deux fois.
  const proposees = fins.filter((f) => f.jour !== valeur && f.jour !== ecrite?.jour).slice(0, 3);
  return (
    <div className="champ">
      <label htmlFor={id}>Afficher jusqu&apos;au <span className="discret">(facultatif)</span></label>
      <input ref={champ} id={id} name={formulaire?.nom} type="date" {...(formulaire ? { defaultValue: formulaire.enregistre } : { value: saisie })} aria-describedby={`${id}-aide`} onChange={(e) => poser(e.currentTarget.value)} />
      <p id={`${id}-aide`} className="aide">{aide}</p>
      {/* La zone est toujours là : ce qu'elle dit en cours de frappe s'entend aussi. */}
      <div className="dj-ecrite" role="status">
        {!ecrite || ecrite.jour === valeur ? null : passee ? (
          <p>{typographie(`Votre texte dit « ${ecrite.mots} », et ce jour est passé.`)}</p>
        ) : (
          <>
            <p>{typographie(`Votre texte dit « ${ecrite.mots} ».`)}{valeur ? "" : " Sans dernier jour, il y restera après."}</p>
            <button type="button" className="btn btn-second btn-petit" onClick={() => choisir(ecrite.jour)}>Le retirer après le {jourLisible(ecrite.jour)}</button>
          </>
        )}
      </div>
      {proposees.length ? (
        <p className="dj-fins">
          {proposees.map((f) => (
            <button key={`${f.nom}-${f.jour}`} type="button" className="btn btn-second btn-petit" onClick={() => choisir(f.jour)}>
              {jourLisible(f.jour)}, fin de « {f.nom} »
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}
