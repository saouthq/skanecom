"use client";

import { useState } from "react";
import { caracteres } from "@/lib/caracteres";

/* ============================================================================
   « DANS GOOGLE » — le titre et la description qu'un moteur affiche d'une
   page (un rayon, une page de la boutique, un conseil), avec l'aperçu du
   résultat (celui de la fiche produit : .pf-google) qui suit la frappe, et
   les longueurs conseillées : 60 caractères pour le titre (70 au plus),
   150 pour la description (200 au plus). Vides, la vitrine compose : l'aperçu
   montre alors ce qu'elle écrira.

   Deux usages : dans un formulaire ordinaire (`noms` : les champs partent
   avec lui, l'aperçu suit tout seul), ou tenu par l'écran (`valeurs` et
   `changer` : l'éditeur de la vitrine l'écrit dans son brouillon).
   ========================================================================== */

export const CONSEILLE = { titre: 60, description: 150 } as const;
export const MAXIMUM = { titre: 70, description: 200 } as const;

type Valeurs = { titre: string; description: string };

export function ChampsGoogle({
  id, adresse, titreCompose, descriptionComposee, valeurs, changer, initiales, noms, desactive = false, erreurs = {},
}: {
  /** Le préfixe des identifiants des champs. */
  id: string;
  /** Ce que Google montre au-dessus du titre (« maymar.tn › categorie »). */
  adresse: string;
  /** Ce que la vitrine écrit sans rien de saisi : le titre (avec le nom de la boutique), la description. */
  titreCompose: string;
  descriptionComposee: string;
  valeurs?: Valeurs;
  changer?: (v: Partial<Valeurs>) => void;
  initiales?: Valeurs;
  noms?: { titre: string; description: string };
  desactive?: boolean;
  erreurs?: { titre?: string; description?: string };
}) {
  const [locales, setLocales] = useState<Valeurs>(initiales ?? { titre: "", description: "" });
  const v = valeurs ?? locales;
  const poser = (x: Partial<Valeurs>) => (changer ? changer(x) : setLocales((a) => ({ ...a, ...x })));
  const titre = v.titre.trim() || titreCompose;
  const description = v.description.trim() || descriptionComposee;
  const compte = (champ: "titre" | "description") => {
    const n = caracteres(v[champ].trim());
    const trop = n > CONSEILLE[champ];
    return (
      <span id={`${id}-${champ}-compte`} className="cg-compte" data-trop={trop ? "" : undefined} aria-live="polite">
        {n ? `${n} / ${CONSEILLE[champ]}${trop ? " : Google le coupera" : ""}` : "vide : composé par la vitrine"}
      </span>
    );
  };

  return (
    <div className="cg">
      <div className="pf-google" aria-label="Aperçu du résultat dans Google">
        <span className="pf-google-adresse">{adresse}</span>
        <span className="pf-google-titre">{titre}</span>
        <span className="pf-google-texte">{description || "La description, quand le texte sera écrit."}</span>
      </div>
      <div className="champ">
        <label htmlFor={`${id}-titre`}>Titre pour Google <span className="facultatif">(facultatif, {CONSEILLE.titre} caractères conseillés)</span></label>
        <input id={`${id}-titre`} type="text" name={noms?.titre} value={v.titre} maxLength={MAXIMUM.titre} disabled={desactive}
          placeholder={titreCompose.slice(0, CONSEILLE.titre)} aria-invalid={erreurs.titre ? true : undefined}
          aria-describedby={`${id}-titre-compte${erreurs.titre ? ` ${id}-titre-erreur` : ""}`}
          onChange={(e) => poser({ titre: e.currentTarget.value })} />
        {compte("titre")}
        {erreurs.titre ? <p id={`${id}-titre-erreur`} className="pg-erreur">{erreurs.titre}</p> : null}
      </div>
      <div className="champ">
        <label htmlFor={`${id}-description`}>Description pour Google <span className="facultatif">(facultatif, {CONSEILLE.description} caractères conseillés)</span></label>
        <textarea id={`${id}-description`} name={noms?.description} value={v.description} maxLength={MAXIMUM.description} rows={2} disabled={desactive}
          placeholder="Ce qui donne envie de cliquer : à quoi sert la page, ce qu'on y trouve." aria-invalid={erreurs.description ? true : undefined}
          aria-describedby={`${id}-description-compte${erreurs.description ? ` ${id}-description-erreur` : ""}`}
          onChange={(e) => poser({ description: e.currentTarget.value })} />
        {compte("description")}
        {erreurs.description ? <p id={`${id}-description-erreur`} className="pg-erreur">{erreurs.description}</p> : null}
      </div>
    </div>
  );
}
