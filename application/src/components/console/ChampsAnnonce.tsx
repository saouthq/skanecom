"use client";

import { useState } from "react";
import { DernierJour } from "@/components/console/DernierJour";

/** L'annonce et son dernier jour, dans Réglages → Vitrine : les mêmes propositions que dans l'éditeur (« jusqu'au 28 février »
 *  écrit dans la phrase propose de la retirer ce jour-là). Les deux champs partent avec le formulaire autour, et gardent leur
 *  valeur de départ : c'est à elle que la garde des modifications compare (GardeModifications). */
export function ChampsAnnonce({ annonce, jusquau }: { annonce: string; jusquau: string }) {
  const [texte, setTexte] = useState(annonce);
  const [jour, setJour] = useState(jusquau);
  return (
    <>
      <div className="champ">
        <label htmlFor="annonce">Annonce <span className="discret">(facultatif)</span></label>
        <input id="annonce" name="vitrine.annonce" defaultValue={annonce} onChange={(e) => setTexte(e.currentTarget.value)} maxLength={140} placeholder="Ex. La collection d'été est arrivée" />
        <span className="aide">Une phrase courte, avant les faits de service (paiement à la livraison, délais…). Vide : les faits seuls.</span>
      </div>
      <DernierJour id="annonce-jusquau" formulaire={{ nom: "vitrine.annonce_jusquau", enregistre: jusquau }} valeur={jour || undefined} texte={texte} changer={(j) => setJour(j ?? "")}
        aide="Pour une promotion, une fête : ce jour-là compris. Le lendemain, l'annonce s'en va toute seule. Vide : elle reste." />
    </>
  );
}
