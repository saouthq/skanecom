"use client";

import { useEffect, useState } from "react";
import { aUnRecu, type CommandeMienne } from "@/components/Compte";
import { lignesDeTotal, phraseRemboursement } from "@/components/DetailCommande";
import { Vendeur, type VendeurDevis } from "@/components/FeuilleDevis";
import { Prix } from "@/components/Prix";
import { dateFr } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { numeroLisible } from "@/lib/legal";
import { ouEnEstSaCommande } from "@/lib/reglement";
import { formatePrix } from "@/lib/prix";
import { phraseFacture } from "@/lib/suites";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";

/* ============================================================================
   LE REÇU, CÔTÉ CLIENT — la même feuille que le devis (feuille-devis.css) : qui
   vend, à qui, chaque article, la livraison, ce qui est payé et ce qui a été
   remboursé depuis. Lu avec sa session (public.mes_commandes), jamais par
   numéro seul. Une facture, elle, vient de la boutique : le reçu le dit.
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

function phrasePaye(c: CommandeMienne): string {
  const x = t.compte.recu.paye;
  if (c.reglement) return `${ouEnEstSaCommande(c.reglement, c.total_millimes, formatePrix)}.`.replace(/\.\.$/, ".").replace(/^./, (l) => l.toUpperCase());
  if (c.payee_en_ligne) return x.enLigne;
  if (c.remboursee) return x.rembourse;
  if (c.total_millimes === 0) return x.rien;
  const le = JOUR.format(new Date(c.livree_le ?? c.cree_le));
  return c.sur_place ? x.comptoir(le) : c.mode_livraison === "retrait" ? x.retrait(le) : x.livraison(le);
}

export function RecuClient({ boutiqueId, vendeur }: { boutiqueId: string; vendeur: VendeurDevis }) {
  // undefined : pas encore lue ; null : pas à lui, ou pas de reçu.
  const [commande, setCommande] = useState<CommandeMienne | null | undefined>(undefined);
  useEffect(() => {
    let actif = true;
    const numero = new URLSearchParams(window.location.search).get("n") ?? "";
    // La session se lit d'abord : sans elle, la base ne rend rien.
    const { data } = supabaseNavigateur().auth.onAuthStateChange((_evenement, s) => {
      if (!s) { if (actif) setCommande(null); return; }
      // (hors du rappel : supabase-js attend sa fin avant toute autre lecture)
      window.setTimeout(() => {
        void supabaseNavigateur().rpc("mes_commandes", { p_boutique_id: boutiqueId, p_limite: 50 }).then(({ data: lues }) => {
          if (!actif) return;
          const c = ((lues as CommandeMienne[] | null) ?? []).find((y) => y.numero === numero);
          setCommande(c && aUnRecu(c) ? c : null);
        });
      }, 0);
    });
    return () => { actif = false; data.subscription.unsubscribe(); };
  }, [boutiqueId]);

  const x = t.compte.recu;
  if (commande === undefined) return <p className="legende" role="status">{x.chargement}…</p>;
  if (commande === null) {
    return (
      <div className="listing-vide dl-fini">
        <h1>{x.introuvable}</h1>
        <p>{x.introuvableTexte}</p>
        <a className="btn btn-primaire" href="/compte#commandes">{x.retour}</a>
      </div>
    );
  }
  const c = commande;
  const qui = c.adresse?.nom ?? null;
  return (
    <>
      <header className="compte-tete dl-tete fd-ecran">
        <div>
          <h1>{x.titre}</h1>
          <p className="legende">{x.chapo}</p>
        </div>
        <span className="dl-tete-gestes">
          <button type="button" className="btn btn-primaire" onClick={() => window.print()}>{x.imprimer}</button>
          <a className="btn btn-second" href="/compte#commandes">{x.retour}</a>
        </span>
      </header>
      <article className="fd" aria-label={`${x.titre} ${c.numero}`}>
        <header className="fd-tete">
          <Vendeur vendeur={vendeur} />
          <div className="fd-ref">
            <p className="fd-titre">{x.titre}</p>
            <p className="fd-num">{c.numero}</p>
            <p>{x.le(JOUR.format(new Date(c.cree_le)))}</p>
          </div>
        </header>
        {qui ? (
          <section className="fd-client" aria-label={x.client}>
            <p className="fd-etiquette">{x.client}</p>
            <p className="fd-client-nom">{qui}</p>
            {c.adresse?.telephone ? <p>{numeroLisible(c.adresse.telephone)}</p> : null}
          </section>
        ) : null}
        <table className="fd-lignes">
          <thead><tr><th scope="col">{x.article}</th><th scope="col">{x.quantite}</th><th scope="col">{x.prix}</th><th scope="col">{x.total}</th></tr></thead>
          <tbody>
            {c.lignes.map((l) => {
              const prix = Math.round((l.total_millimes ?? 0) / Math.max(1, l.quantite));
              return (
                <tr key={l.id}>
                  <td>
                    {l.produit_nom}
                    {l.variante_libelle || l.lot ? <span className="fd-detail">{[l.variante_libelle, l.lot ? t.compte.detail.lot(l.lot) : null].filter(Boolean).join(" · ")}</span> : null}
                    <span className="fd-detail fd-pu">{l.quantite} × <Prix millimes={prix} /></span>
                  </td>
                  <td>{l.quantite}</td>
                  <td><Prix millimes={prix} /></td>
                  <td><Prix millimes={l.total_millimes ?? 0} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <dl className="fd-totaux">
          {lignesDeTotal(c).map((l) => (
            <div key={l.cle}><dt>{l.libelle}</dt><dd>{l.montant === null ? (l.cle === "retrait" ? t.commande.gratuit : t.commande.livraisonOfferte) : <Prix millimes={l.montant} />}</dd></div>
          ))}
          <div className="fd-total"><dt>{x.total}</dt><dd><Prix millimes={c.total_millimes} /></dd></div>
        </dl>
        <p>{phrasePaye(c)}</p>
        {(c.remboursements ?? []).map((r, i) => <p key={i}>{phraseRemboursement(r)}</p>)}
        <p className="fd-regles">{(c.facture && phraseFacture(c.facture)) || x.pasFacture}</p>
      </article>
    </>
  );
}
