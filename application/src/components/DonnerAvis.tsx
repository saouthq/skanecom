"use client";

import { useEffect, useRef, useState } from "react";
import { Coche } from "./Icones";
import { Etoiles } from "./Etoiles";
import { PHOTOS_MAX, PhotosJointes, envoyerPhotos, usePhotosJointes, type EnvoiPhotos } from "./PhotosJointes";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { t } from "@/lib/i18n";
import { avisDeLaLigne } from "@/lib/avis-communs";
import type { MonAvis } from "@/lib/avis";

/* ============================================================================
   « DONNER MON AVIS » (module avis) — dans « Mes commandes », sous une
   commande livrée : chaque article reçu, noté ou à noter. Noter : cinq
   étoiles (des boutons radio, donc les flèches du clavier), un mot
   facultatif, « Publier mon avis ». La base revérifie tout (public.
   donner_avis : client connecté, commande livrée à lui) et dit si l'avis
   paraît aussitôt ou après relecture.

   Un client, un avis par article : déjà noté, dans cette commande ou une
   autre (l'échange d'une pièce cassée), il le change au lieu d'en donner un
   second (bêta, Hajer H017). Et il lit sous quel nom il paraîtra (H020).

   Avec le réglage avis.photos : jusqu'à trois photos de l'article reçu,
   vues avant l'envoi et retirables. Réduites dans le navigateur, elles
   partent juste après l'avis (compte/avis/photos) ; si l'une n'y arrive
   pas, l'avis reste donné et le message le dit.
   ========================================================================== */

type Ligne = { id: string; produit_nom: string; variante_libelle: string | null };

const ETOILE = "M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.3l-5.8 3.1 1.2-6.5L2.6 9.4l6.5-.8z";

export function AvisCommande({ boutiqueId, numero, lignes, mesAvis, surAvis, photos = false, signature = null }: {
  boutiqueId: string;
  numero: string;
  lignes: Ligne[];
  mesAvis: MonAvis[];
  surAvis: () => void;
  /** Réglage avis.photos : on peut joindre des photos à son avis. */
  photos?: boolean;
  /** « Hajer M. » : le nom sous lequel l'avis paraîtra. */
  signature?: string | null;
}) {
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [merci, setMerci] = useState<{ ligne: string; publie: boolean; change: boolean; photos: number; erreur: string | null } | null>(null);
  /** Le formulaire refermé emporte le focus : il revient au bouton (Annuler) ou au remerciement (envoyé). */
  const rendreFocus = useRef<{ ligne: string; vers: "bouton" | "merci" } | null>(null);
  const prendFocus = (ligne: string, vers: "bouton" | "merci", options?: FocusOptions) => (el: HTMLElement | null) => {
    if (el && rendreFocus.current?.ligne === ligne && rendreFocus.current.vers === vers) {
      rendreFocus.current = null;
      el.focus(options);
    }
  };
  return (
    <div className="avis-commande">
      <p className="avis-commande-titre">{t.avis.vosArticles}</p>
      <ul role="list">
        {lignes.map((l) => {
          const mien = avisDeLaLigne(mesAvis, l.id);
          return (
            <li key={l.id} className="avis-commande-ligne" data-note={mien ? "" : undefined}>
              <span className="avis-commande-article">
                <b>{l.produit_nom}</b>
                {l.variante_libelle ? <span className="legende">{l.variante_libelle}</span> : null}
              </span>
              {mien ? (
                <span className="avis-commande-etat">
                  <Etoiles note={mien.note} taille={14} />
                  <span className="legende">{t.avis.statut[mien.statut]}</span>
                </span>
              ) : null}
              {ouverte === l.id ? null : (
                <button type="button" className="btn-lien avis-noter" ref={prendFocus(l.id, "bouton")}
                        aria-label={mien ? t.avis.changerDe(l.produit_nom) : undefined}
                        onClick={() => { setMerci(null); setOuverte(l.id); }}>
                  {mien ? t.avis.changer : t.avis.noter}
                </button>
              )}
              {merci?.ligne === l.id ? (
                <p className="avis-merci" role="status" tabIndex={-1} ref={prendFocus(l.id, "merci", { preventScroll: true })}
                   data-erreur={merci.erreur ? "" : undefined}>
                  <Coche taille={16} /> {merci.change ? (merci.publie ? t.avis.changePublie : t.avis.changeRelu) : merci.publie ? t.avis.merciPublie : t.avis.merciRelu}
                  {merci.photos > 0 ? ` ${t.avis.merciPhotos(merci.photos)}` : null}
                  {merci.erreur ? ` ${t.avis.photoRatee(merci.erreur)}` : null}
                </p>
              ) : null}
              {ouverte === l.id ? (
                <Formulaire
                  boutiqueId={boutiqueId}
                  numero={numero}
                  ligne={l}
                  mien={mien}
                  signature={signature}
                  photos={photos && !mien}
                  fermer={() => { rendreFocus.current = { ligne: l.id, vers: "bouton" }; setOuverte(null); }}
                  envoye={(publie, envoi) => {
                    rendreFocus.current = { ligne: l.id, vers: "merci" };
                    setOuverte(null);
                    setMerci({ ligne: l.id, publie, change: mien !== undefined, ...envoi });
                    surAvis();
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Formulaire({ boutiqueId, numero, ligne, mien, signature, photos, fermer, envoye }: {
  boutiqueId: string;
  numero: string;
  ligne: Ligne;
  /** L'avis qu'il a déjà donné sur cet article : le formulaire en part. Ses photos y restent. */
  mien: MonAvis | undefined;
  signature: string | null;
  photos: boolean;
  fermer: () => void;
  envoye: (publie: boolean, envoi: EnvoiPhotos) => void;
}) {
  const [note, setNote] = useState(mien?.note ?? 0);
  const [survol, setSurvol] = useState<number | null>(null);
  const [texte, setTexte] = useState(mien?.texte ?? "");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const { choisies, setChoisies } = usePhotosJointes();
  const refFormulaire = useRef<HTMLFormElement>(null);
  const id = `avis-${ligne.id}`;
  const allumees = survol ?? note;

  // Ouvert d'un geste : le curseur va aux étoiles (le bouton pressé a disparu,
  // le focus tombait sur la page) et le formulaire vient à l'écran — au
  // téléphone, il s'ouvrait sous le bord.
  useEffect(() => {
    const radios = refFormulaire.current?.querySelectorAll<HTMLInputElement>("input[type=radio]");
    ([...(radios ?? [])].find((r) => r.checked) ?? radios?.[0])?.focus({ preventScroll: true });
    refFormulaire.current?.scrollIntoView({ block: "nearest" });
  }, []);

  async function envoyer() {
    if (note < 1) {
      setErreur(t.avis.noteRequise);
      return;
    }
    setEnvoi(true);
    setErreur(null);
    const { data, error } = await supabaseNavigateur().rpc("donner_avis", {
      p_boutique_id: boutiqueId,
      p_numero_commande: numero,
      p_ligne_id: ligne.id,
      p_note: note,
      p_texte: texte.trim() || null,
    });
    if (error) {
      setEnvoi(false);
      setErreur(["deja", "statut", "note", "texte", "ligne", "module"].includes(error.hint ?? "") ? error.message : t.avis.erreur);
      return;
    }
    const rendu = data as { statut: string; id?: string; photos?: boolean };
    const suite = photos && rendu.photos && rendu.id && choisies.length > 0
      ? await envoyerPhotos("/compte/avis/photos", "avis_id", rendu.id, choisies)
      : { photos: 0, erreur: null };
    setEnvoi(false);
    envoye(rendu.statut === "publie", suite);
  }

  return (
    <form
      ref={refFormulaire}
      className="avis-formulaire"
      aria-labelledby={`${id}-titre`}
      onSubmit={(e) => {
        e.preventDefault();
        void envoyer();
      }}
    >
      <h3 id={`${id}-titre`} className="sr-only">{t.avis.formulaireTitre(ligne.produit_nom)}</h3>
      <fieldset className="avis-saisie">
        <legend>{t.avis.votreNote}</legend>
        <div className="avis-saisie-etoiles" onMouseLeave={() => setSurvol(null)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} data-allumee={n <= allumees ? "" : undefined} onMouseEnter={() => setSurvol(n)}>
              <input
                type="radio"
                className="sr-only"
                name={`${id}-note`}
                value={n}
                checked={note === n}
                onChange={() => {
                  setNote(n);
                  if (erreur === t.avis.noteRequise) setErreur(null);
                }}
              />
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ETOILE} /></svg>
              <span className="sr-only">{t.avis.etoiles(n)}</span>
            </label>
          ))}
        </div>
        <span className="avis-saisie-mot" aria-live="polite">{allumees ? t.avis.qualificatif[allumees - 1] : t.avis.choisirNote}</span>
      </fieldset>
      <div className="champ">
        <label htmlFor={`${id}-texte`}>{t.avis.texte} <span className="legende">({t.commande.facultatif})</span></label>
        <textarea
          id={`${id}-texte`}
          rows={3}
          maxLength={1000}
          value={texte}
          placeholder={t.avis.texteExemple}
          onChange={(e) => setTexte(e.target.value)}
        />
      </div>
      {photos ? <PhotosJointes id={id} titre={t.avis.photosTitre} aide={t.avis.photosAide(PHOTOS_MAX)} choisies={choisies} setChoisies={setChoisies} /> : null}
      {signature ? <p className="legende avis-signature">{t.avis.signature(signature)}</p> : null}
      <p className="champ-erreur" role={erreur ? "alert" : undefined}>{erreur}</p>
      <div className="avis-gestes">
        <button type="submit" className="btn btn-primaire" disabled={envoi}>{envoi ? t.avis.envoi : mien ? t.avis.publierChange : t.avis.publier}</button>
        <button type="button" className="btn-lien" onClick={fermer}>{t.avis.annuler}</button>
      </div>
    </form>
  );
}
