"use client";

import { Prix } from "@/components/Prix";
import { t } from "@/lib/i18n";
import { formatePrix } from "@/lib/prix";
import { deduitDe, partsEchange, sortiDe } from "@/lib/rendu";
import { jourDit } from "@/lib/suites";

/* ============================================================================
   LE DÉTAIL D'UNE COMMANDE, VU DU CLIENT (bêta, Hajer H013) — sous « Mes
   commandes » et au suivi sans compte : chaque article, combien, à quel prix ;
   la livraison, la remise, le total. Replié : la carte dit déjà l'essentiel.
   Livrée ou payée, et dans son compte, son reçu à imprimer (/compte/recu).
   ========================================================================== */

export type LigneDetail = { produit_nom: string; variante_libelle: string | null; quantite: number; prix_unitaire_millimes?: number; total_millimes?: number; lot?: string | null };

/** Ce qui a été rendu au client : combien, quand, comment. */
export type Rendu = { le: string; montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number; mode: string; code: string | null };

export type MontantsCommande = {
  sous_total_millimes?: number;
  frais_livraison_millimes?: number;
  remise_millimes?: number;
  total_millimes: number;
  /** Dans son compte seulement : le code, ce qu'un avoir a réglé. */
  code_promo?: string | null;
  par_avoir_millimes?: number;
  echange_de?: string | null;
  /** Un échange : ce que l'ancienne pièce couvre (lib/rendu.ts, partsEchange). */
  echange_credit_millimes?: number | null;
  mode_livraison: "domicile" | "retrait";
};

/** « Rendu le 29 janvier : 95,000 TND, en espèces. » */
export function phraseRemboursement(r: Rendu): string {
  const x = t.compte.detail;
  return [
    deduitDe(r) > 0 ? x.deduit(formatePrix(deduitDe(r)), jourDit(r.le)) : "",
    sortiDe(r) > 0 ? x.rendu(formatePrix(sortiDe(r)), jourDit(r.le), r.mode === "avoir" ? x.enAvoir(r.code) : x.comment[r.mode] ?? "") : "",
  ].filter(Boolean).join(" ");
}

/** Du sous-total au total : ce que le détail et le reçu écrivent. */
export function lignesDeTotal(c: MontantsCommande): { cle: string; libelle: string; montant: number | null }[] {
  const x = t.compte.detail;
  const avoir = c.par_avoir_millimes ?? 0;
  const { livraison, ancienne, offert } = partsEchange({ sous_total_millimes: c.sous_total_millimes ?? 0, frais_livraison_millimes: c.frais_livraison_millimes ?? 0, remise_millimes: c.remise_millimes ?? 0 }, c.echange_credit_millimes);
  const remise = ancienne - avoir;
  return [
    { cle: "sous-total", libelle: x.sousTotal, montant: c.sous_total_millimes ?? 0 },
    // Gratuite : on l'écrit, plutôt que « 0,000 ».
    c.mode_livraison === "retrait"
      ? { cle: "retrait", libelle: t.commande.modeRetrait, montant: null }
      : { cle: "livraison", libelle: t.commande.livraison, montant: livraison || null },
    ...(remise > 0 ? [{ cle: "remise", libelle: c.echange_de ? x.ancienne : c.code_promo && !avoir ? x.code(c.code_promo) : x.remise, montant: -remise }] : []),
    ...(offert > 0 ? [{ cle: "offert", libelle: x.offert, montant: -offert }] : []),
    ...(avoir > 0 ? [{ cle: "avoir", libelle: x.avoir(c.code_promo ?? null), montant: -avoir }] : []),
  ];
}

export function DetailCommande({ c, recu, facture }: {
  c: MontantsCommande & { lignes: LigneDetail[] };
  /** L'adresse de son reçu, s'il y en a un. */
  recu?: string | null;
  /** Demander une facture : ouvre son message à la boutique, déjà commencé. */
  facture?: (() => void) | null;
}) {
  const x = t.compte.detail;
  if (c.sous_total_millimes === undefined || c.lignes.some((l) => l.total_millimes === undefined)) return null;
  return (
    <details className="compte-detail">
      <summary>{x.ouvrir}</summary>
      <ul className="compte-detail-lignes">
        {c.lignes.map((l, i) => (
          <li key={i}>
            <span>
              {l.produit_nom}
              <span className="legende compte-detail-combien">
                {l.variante_libelle ? `${l.variante_libelle} · ` : ""}{l.quantite} × <Prix millimes={Math.round((l.total_millimes ?? 0) / Math.max(1, l.quantite))} />{l.lot ? ` · ${x.lot(l.lot)}` : ""}
              </span>
            </span>
            <Prix millimes={l.total_millimes ?? 0} />
          </li>
        ))}
      </ul>
      <dl className="compte-detail-totaux">
        {lignesDeTotal(c).map((l) => (
          <div key={l.cle}><dt>{l.libelle}</dt><dd>{l.montant === null ? (l.cle === "retrait" ? t.commande.gratuit : t.commande.livraisonOfferte) : <Prix millimes={l.montant} />}</dd></div>
        ))}
        <div className="compte-detail-total"><dt>{t.commande.total}</dt><dd><Prix millimes={c.total_millimes} /></dd></div>
      </dl>
      {recu || facture ? (
        <p className="compte-dire">
          {recu ? <a className="btn-lien" href={recu}>{x.recu}</a> : null}
          {facture ? <button type="button" className="btn-lien" onClick={facture}>{x.facture}</button> : null}
        </p>
      ) : null}
    </details>
  );
}
