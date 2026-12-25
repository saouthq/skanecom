"use client";

import { problemesReglages, type CleBascule, type CleReglageEditeur, type ReglagesVitrine } from "@/lib/apparence";
import { DernierJour, type FinDePromotion } from "@/components/console/DernierJour";
import { caracteres } from "@/lib/caracteres";
import { jourLisible, jourTunis } from "@/lib/jours";
import { estFini } from "@/lib/theme";

/* ============================================================================
   L'EN-TÊTE ET LE PIED DE PAGE, DANS L'ÉDITEUR DE LA VITRINE — l'annonce en
   tête de toutes les pages, les réseaux, le bouton WhatsApp et le nom en
   grand du pied de page, les horaires du service client (page Contact). Chaque geste remonte
   à l'éditeur (`regler`), qui l'inscrit dans le brouillon : l'aperçu suit,
   « Publier » met le tout en ligne. Une valeur que la base refuserait est
   dite sous son champ et ne part pas.
   ========================================================================== */

const LIMITE_ANNONCE = 140;

export function PanneauCadre({
  reglages, ecrit, whatsapp, signature, lienReglages, fins, regler,
}: {
  /** Les réglages tels que l'éditeur les montre (publiés, ou changés). */
  reglages: ReglagesVitrine;
  ecrit: boolean;
  /** La boutique a-t-elle un numéro WhatsApp (écran Réglages) ? */
  whatsapp: boolean;
  /** La structure a-t-elle un pied de page qui peut finir par le nom en
   *  très grand (toutes, sauf Technique, Commerce et Studio) ? */
  signature: boolean;
  /** L'écran Réglages, où se règle le numéro WhatsApp. */
  lienReglages: string;
  /** Les promotions en cours qui ont une fin : leur dernier jour se propose pour l'annonce. */
  fins: FinDePromotion[];
  regler: <K extends CleReglageEditeur>(cle: K, valeur: ReglagesVitrine[K]) => void;
}) {
  const problemes = problemesReglages(reglages);
  const annonce = reglages["vitrine.annonce"];
  const finieLe = estFini({ jusquau: reglages["vitrine.annonce_jusquau"] || undefined }, jourTunis()) ? reglages["vitrine.annonce_jusquau"] : null;

  const champ = (cle: Exclude<CleReglageEditeur, CleBascule>, libelle: string, aide: string, placeholder: string, max = 200) => {
    const erreur = problemes[cle];
    const id = `pc-${cle.replace(".", "-")}`;
    return (
      <div className="champ">
        <label htmlFor={id}>{libelle}</label>
        <input id={id} type="text" value={reglages[cle]} maxLength={max} placeholder={placeholder} spellCheck={false}
          aria-invalid={erreur ? true : undefined} aria-describedby={`${id}-aide`}
          onChange={(e) => regler(cle, e.currentTarget.value)} />
        <p id={`${id}-aide`} className={erreur ? "aide pc-erreur" : "aide"} role={erreur ? "alert" : undefined}>{erreur ?? aide}</p>
      </div>
    );
  };

  return (
    <div className="pc-cadre">
      <section className="carte ap-groupe" aria-labelledby="pc-t-entete" data-zone-editeur="entete">
        <h2 id="pc-t-entete">En-tête</h2>
        <fieldset className="ac-champs" disabled={!ecrit}>
          <legend className="sr-only">L&apos;en-tête de la vitrine</legend>
          <div className="champ">
            <label htmlFor="pc-annonce">Annonce en tête du site</label>
            <input id="pc-annonce" type="text" value={annonce} maxLength={LIMITE_ANNONCE + 20} placeholder="La collection d'été est arrivée"
              aria-invalid={problemes["vitrine.annonce"] ? true : undefined} aria-describedby="pc-annonce-aide"
              onChange={(e) => regler("vitrine.annonce", e.currentTarget.value)} />
            <p id="pc-annonce-aide" className={problemes["vitrine.annonce"] ? "aide pc-erreur" : "aide"}>
              <span>{problemes["vitrine.annonce"] ?? "Une phrase courte, sur toutes les pages. Vide : vos faits de service (livraison, paiement à la livraison)."}</span>
              <span className="pc-compte" aria-live="polite">{caracteres(annonce.trim())}/{LIMITE_ANNONCE}</span>
            </p>
          </div>
          {annonce.trim() || reglages["vitrine.annonce_jusquau"] ? (
            <DernierJour id="pc-annonce-jusquau" valeur={reglages["vitrine.annonce_jusquau"] || undefined} fins={fins} texte={annonce}
              aide={finieLe ? `Finie le ${jourLisible(finieLe)} : vos clients ne la voient plus.` : "Pour une promotion, une fête : ce jour-là compris. Le lendemain, l'annonce s'en va toute seule."}
              changer={(j) => regler("vitrine.annonce_jusquau", j ?? "")} />
          ) : null}
        </fieldset>
        <p className="aide pc-note">Le menu des rayons suit le catalogue.</p>
      </section>

      <section className="carte ap-groupe" aria-labelledby="pc-t-pied" data-zone-editeur="pied">
        <h2 id="pc-t-pied">Pied de page</h2>
        <fieldset className="ac-champs" disabled={!ecrit}>
          <legend className="sr-only">Le pied de page de la vitrine</legend>
          {champ("contact.instagram", "Instagram", "Le compte (« @maison.selma ») ou l'adresse du profil.", "@votre.boutique")}
          {champ("contact.facebook", "Facebook", "Le nom de la page (facebook.com/…) ou son adresse.", "votre.boutique")}
          {champ("contact.tiktok", "TikTok", "Le compte (« @maison.selma ») ou l'adresse du profil.", "@votre.boutique")}
          <label className="pc-bascule">
            <input type="checkbox" checked={reglages["vitrine.whatsapp_flottant"]} disabled={!whatsapp}
              onChange={(e) => regler("vitrine.whatsapp_flottant", e.currentTarget.checked)} aria-describedby="pc-whatsapp-aide" />
            <span>
              <b>Bouton WhatsApp sur toutes les pages</b>
              <span id="pc-whatsapp-aide" className="aide">
                {whatsapp ? "Un bouton rond, en bas de l'écran, ouvre la conversation." : <>Ajoutez d&apos;abord le numéro WhatsApp de la boutique, dans les <a href={lienReglages}>Réglages</a>.</>}
              </span>
            </span>
          </label>
          {signature ? (
            <label className="pc-bascule">
              <input type="checkbox" checked={reglages["vitrine.signature_pied"]}
                onChange={(e) => regler("vitrine.signature_pied", e.currentTarget.checked)} aria-describedby="pc-signature-aide" />
              <span>
                <b>Nom en grand au bas de la page</b>
                <span id="pc-signature-aide" className="aide">
                  Votre nom (ou votre logo) sur toute la largeur, sous les colonnes. À réserver à un logo dessiné : un nom simplement écrit répète le haut de la page.
                </span>
              </span>
            </label>
          ) : null}
          {champ("contact.horaires", "Horaires du service client", "Vos horaires de tous les jours, sur la page Contact. Pour le ramadan ou l'été : Réglages, Contact, « Horaires d'une période ».", "Du lundi au samedi, de 9 h à 19 h", 180)}
        </fieldset>
      </section>
    </div>
  );
}
