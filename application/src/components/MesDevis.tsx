"use client";

import { useEffect, useRef, useState } from "react";
import Image from "@/components/ImageFichier";
import { Prix } from "./Prix";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { urlFichier } from "@/lib/photos";
import { t } from "@/lib/i18n";
import { ventilation } from "@/lib/tva";
import { finProche } from "@/lib/devis-lien";
import { aLaLivraison, direReglement, jourLong, type Reglement } from "@/lib/reglement";
import { TotauxTva } from "./TotauxTva";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   MES DEVIS (module devis) — dans « Mes commandes » : chaque demande et où
   elle en est (en cours de chiffrage, prête, acceptée, retirée, annulée,
   expirée). Prête, elle montre ses prix, les frais, le total, sa validité
   et le mot de la boutique : « Accepter et commander » ouvre le tunnel à ses
   prix (/commande?devis=…), « Refuser » la clôt (un motif, facultatif). Un
   devis que la boutique a fait d'elle-même y paraît dès qu'il est envoyé.
   Lu dans le navigateur avec la session de l'acheteur (public.mes_devis).
   ========================================================================== */

type LigneDevis = {
  variante_id: string;
  produit_nom: string;
  variante_libelle: string | null;
  sku: string | null;
  quantite: number;
  prix_millimes: number | null;
  prix_catalogue_millimes: number;
  image: string | null;
  tva?: number | null;
};

type Devis = {
  numero: string;
  statut: "demande" | "envoye" | "accepte" | "refuse" | "annule" | "expire";
  cree_le: string;
  envoye_le: string | null;
  valide_jusqu_au: string | null;
  message: string | null;
  motif: string | null;
  note: string | null;
  frais_livraison_millimes: number | null;
  total_millimes: number | null;
  /** Un compte professionnel validé : le devis dit aussi hors taxe et TVA, quand les taux sont connus. */
  pro?: boolean;
  tva_livraison?: number | null;
  commande: string | null;
  /** « equipe » : fait par la boutique, sans demande. */
  origine?: "client" | "equipe";
  reglement?: Reglement | null;
  /** Des pièces sont à recevoir ; leur date, si un arrivage est annoncé. */
  a_venir?: { date_prevue: string | null } | null;
  lignes: LigneDevis[];
};

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });
const jour = (iso: string) => JOUR.format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso));

export function MesDevis({ boutiqueId }: { boutiqueId: string }) {
  const [devis, setDevis] = useState<Devis[]>([]);
  const [relecture, setRelecture] = useState(0);

  useEffect(() => {
    let actif = true;
    supabaseNavigateur()
      .rpc("mes_devis", { p_boutique_id: boutiqueId })
      .then(({ data, error }) => {
        if (actif && !error) setDevis((data as Devis[] | null) ?? []);
      });
    return () => {
      actif = false;
    };
  }, [boutiqueId, relecture]);

  // Arrivé par « Voir mes devis » (/compte#mes-devis) : la section, chargée
  // après la page, est amenée à l'écran une fois là, son titre au focus.
  const amenee = useRef(false);
  const amene = (titre: HTMLHeadingElement | null) => {
    if (!titre || amenee.current || window.location.hash !== "#mes-devis") return;
    amenee.current = true;
    titre.focus({ preventScroll: true });
    titre.closest("section")?.scrollIntoView({ block: "start" });
  };

  if (devis.length === 0) return null;
  return (
    <section id="mes-devis" className="devis-mes" aria-labelledby="devis-mes-titre">
      <h2 id="devis-mes-titre" tabIndex={-1} ref={amene}>{t.devis.mesDevis}</h2>
      <ul role="list">
        {devis.map((d) => (
          <CarteDevis key={d.numero} d={d} boutiqueId={boutiqueId} relire={() => setRelecture((n) => n + 1)} />
        ))}
      </ul>
    </section>
  );
}

function CarteDevis({ d, boutiqueId, relire }: { d: Devis; boutiqueId: string; relire: () => void }) {
  const [refus, setRefus] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [motif, setMotif] = useState("");
  const chiffre = d.statut !== "demande";
  const fin = d.statut === "envoye" ? finProche(d.valide_jusqu_au) : null;
  const ouvert = d.statut === "demande" || d.statut === "envoye";
  const total = d.total_millimes !== null ? d.total_millimes + (d.frais_livraison_millimes ?? 0) : null;

  const horsTaxe = d.pro && chiffre && total !== null ? ventilation([
    ...d.lignes.map((l) => ({ ttc: (l.prix_millimes ?? 0) * l.quantite, tva: l.tva })),
    ...(d.frais_livraison_millimes ? [{ ttc: d.frais_livraison_millimes, tva: d.tva_livraison }] : []),
  ]) : null;

  async function refuser() {
    setEnvoi(true);
    setErreur(null);
    const { error } = await supabaseNavigateur().rpc("refuser_devis", { p_boutique_id: boutiqueId, p_numero: d.numero, p_motif: motif.trim() || null });
    setEnvoi(false);
    if (error) {
      setErreur(error.message);
      return;
    }
    setRefus(false);
    relire();
  }

  return (
    <li className="devis-carte" data-statut={d.statut}>
      <div className="devis-carte-tete">
        <span className="devis-carte-qui">
          <b>{d.numero}</b>
          <span className="legende">{d.origine === "equipe" ? t.devis.faitLe(jour(d.envoye_le ?? d.cree_le)) : t.devis.demandeLe(jour(d.cree_le))}</span>
        </span>
        <span className="devis-statut">{t.devis.statut[d.statut === "refuse" && !d.envoye_le ? "retire" : d.statut] ?? d.statut}</span>
      </div>

      <ul className="devis-lignes" role="list">
        {d.lignes.map((l) => (
          <li key={l.variante_id} className="devis-ligne">
            <span className="devis-vignette" aria-hidden="true">
              {l.image ? <Image src={urlFichier(l.image)} alt="" fill sizes="56px" /> : <span className="panier-vignette-attente">{l.produit_nom.trim().charAt(0)}</span>}
            </span>
            <span className="devis-ligne-corps">
              <span className="devis-ligne-nom">{l.produit_nom}{l.variante_libelle ? ` · ${l.variante_libelle}` : ""}</span>
              <span className="legende tabular-nums">{l.sku} · {t.commande.quantite(l.quantite)}</span>
            </span>
            <span className="devis-ligne-prix">
              {chiffre && l.prix_millimes !== null ? (
                <>
                  <Prix millimes={l.prix_millimes * l.quantite} />
                  {l.prix_millimes < l.prix_catalogue_millimes ? <s className="devis-ligne-catalogue"><Prix millimes={l.prix_catalogue_millimes * l.quantite} /></s> : null}
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>

      {chiffre && total !== null ? (
        <dl className="devis-totaux">
          <div>
            <dt>{t.devis.livraison}</dt>
            <dd>
              {d.frais_livraison_millimes === null ? <span className="legende">{t.devis.livraisonSelon}</span>
                : d.frais_livraison_millimes === 0 ? t.devis.livraisonOfferte
                : <Prix millimes={d.frais_livraison_millimes} />}
            </dd>
          </div>
          {horsTaxe ? <TotauxTva v={horsTaxe} /> : null}
          <div className="devis-total">
            <dt>{horsTaxe ? t.devis.totalTtc : t.devis.total}</dt>
            <dd><Prix millimes={total} fort /></dd>
          </div>
        </dl>
      ) : null}

      {chiffre && d.note ? (
        <blockquote className="devis-note">
          <span className="legende">{t.devis.noteBoutique}</span>
          <p>{d.note}</p>
        </blockquote>
      ) : null}
      {d.a_venir ? <p className="legende devis-motif">{t.lienDevis.aVenir(d.a_venir.date_prevue ? jourLong(d.a_venir.date_prevue) : null)}</p> : null}
      {d.statut === "envoye" && d.reglement && !aLaLivraison(d.reglement) ? <p className="legende devis-motif">{t.lienDevis.regleComment(direReglement(d.reglement))}</p> : null}
      {d.motif && (d.statut === "annule" || d.statut === "refuse") ? <p className="legende devis-motif">{d.motif}</p> : null}

      <div className="devis-carte-pied">
        {d.statut === "envoye" && d.valide_jusqu_au ? <span className="legende">{t.devis.valableJusquau(jour(d.valide_jusqu_au))}{fin ? <b className="devis-fin"> · {t.devis.expire(fin)}</b> : null}</span> : null}
        {d.statut === "expire" && d.valide_jusqu_au ? <span className="legende">{t.devis.expireLe(jour(d.valide_jusqu_au))}</span> : null}
        {d.statut === "accepte" && d.commande ? <span className="legende">{t.devis.commande(d.commande)}</span> : null}
        {ouvert && !refus ? (
          <span className="devis-gestes">
            {d.statut === "envoye" ? (
              <a className="btn btn-primaire" href={`/commande?devis=${encodeURIComponent(d.numero)}`}>{t.devis.accepter}</a>
            ) : null}
            <button type="button" className="btn-lien legende" onClick={() => setRefus(true)}>
              {d.statut === "envoye" ? t.devis.refuser : t.devis.retirer}
            </button>
          </span>
        ) : null}
      </div>

      {refus ? (
        <div className="devis-refus">
          <label htmlFor={`refus-${d.numero}`}>{t.devis.motifRefus}</label>
          <div className="tunnel-rangee">
            <input id={`refus-${d.numero}`} value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} />
            <button type="button" className="btn btn-second" onClick={() => void refuser()} disabled={envoi}>{t.devis.confirmerRefus}</button>
          </div>
          <button type="button" className="btn-lien legende" onClick={() => setRefus(false)}>{t.devis.annuler}</button>
          {erreur ? <p className="champ-erreur" role="alert">{erreur}</p> : null}
        </div>
      ) : null}
    </li>
  );
}
