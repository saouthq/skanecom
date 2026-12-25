import type { ReactNode } from "react";
import { Prix } from "./Prix";
import { Vendeur, type VendeurDevis } from "./FeuilleDevis";
import { montantEnLettres } from "@/lib/en-lettres";
import { jourFacture, mentionDite, netAPayer, oteDeLaLigne, phrasePaiement, phraseRendu, sansTva, timbreEnPlus, type DocumentFacture } from "@/lib/factures";
import { t } from "@/lib/i18n";
import { nomJuridique, numeroLisible } from "@/lib/legal";
import { ratioLogo, urlFichier } from "@/lib/photos";
import { formateMontant } from "@/lib/prix";
import { libelleTva } from "@/lib/tva";

/* ============================================================================
   LA FEUILLE D'UNE FACTURE, OU D'UN AVOIR — la même au backoffice, sur le lien du
   client et sur le papier (feuille-devis.css) : ce que l'article 18 du Code de la
   TVA demande d'y lire. Rien n'est relu dans la boutique : le document dit ce que
   la base a figé le jour où il a été fait, logo compris (celui d'aujourd'hui pour
   une facture d'avant …136200, qui ne le gardait pas), et avec les règles de ce
   jour-là : changer un mot ou un montant ici change des factures déjà données.

   Une boutique qui ne facture pas la TVA : ni taux ni hors taxe, et aucune
   mention inventée. La sienne s'écrit dans les réglages (facture.mention).
   ========================================================================== */

export function FeuilleFacture({ d, logo = null, bandeau }: { d: DocumentFacture; logo?: VendeurDevis["logo"]; bandeau?: ReactNode }) {
  const x = t.feuilleFacture;
  const { vendeur: v, client, commande: c, lignes, taux } = d.contenu;
  const avoir = d.genre === "avoir";
  const nu = sansTva(d.contenu);
  // Un avoir partiel : une ligne par taux, sans quantité ni prix.
  const detaille = lignes.some((l) => l.genre !== "avoir");
  const mention = mentionDite(d);
  const enPlus = timbreEnPlus(d);
  const duJour = v.logo === undefined ? logo : v.logo && { src: urlFichier(v.logo.chemin), image: v.logo.mode === "image", ratio: ratioLogo(v.logo.ratio) };
  const paiement = avoir ? phraseRendu(d.contenu.rendu, d.total_millimes) : phrasePaiement(d);
  return (
    <article className="fd ff" aria-label={x.titreNumero(d.genre, d.numero)} data-detaille={detaille ? "" : undefined}>
      {bandeau ? <p className="fd-bandeau">{bandeau}</p> : null}
      <header className="fd-tete">
        <Vendeur vendeur={{ nom: v.nom, raison: nomJuridique({ raisonSociale: v.raison_sociale, forme: v.forme_juridique ?? null }), adresse: v.adresse, telephone: v.telephone ?? null, email: v.email ?? null, matricule: v.matricule_fiscal, rne: v.rne && !v.matricule_fiscal?.startsWith(v.rne) ? v.rne : null, logo: duJour }} />
        <div className="fd-ref">
          <p className="fd-titre">{avoir ? x.avoir : x.facture}</p>
          <p className="fd-num">{d.numero}</p>
          <p>{x.le(jourFacture(d.emise_le))}</p>
          {d.contenu.facture ? <p>{x.surFacture(d.contenu.facture.numero, jourFacture(d.contenu.facture.emise_le))}</p> : null}
          <p>{c.sur_place ? x.vendue(c.numero, jourFacture(c.cree_le)) : x.commande(c.numero, jourFacture(c.cree_le))}</p>
          {c.livree_le && !c.sur_place ? <p>{c.mode_livraison === "retrait" ? x.retiree(jourFacture(c.livree_le)) : x.livree(jourFacture(c.livree_le))}</p> : null}
        </div>
      </header>

      <section className="fd-client" aria-label={x.pour}>
        <p className="fd-etiquette">{x.pour}</p>
        <p className="fd-client-nom">{client.nom}</p>
        {client.matricule_fiscal ? <p>{x.matricule(client.matricule_fiscal)}</p> : null}
        {client.adresse ? <p>{client.adresse}</p> : null}
        {client.telephone ? <p>{numeroLisible(client.telephone)}</p> : null}
      </section>

      {avoir && d.motif ? <p className="ff-motif">{x.motif(d.motif)}</p> : null}

      <table className="fd-lignes">
        <thead>
          <tr>
            <th scope="col">{x.article}</th>
            {detaille ? <><th scope="col">{x.quantite}</th><th scope="col">{nu ? x.unitaire : x.unitaireTtc}</th></> : null}
            {nu ? null : <><th scope="col">{x.tva}</th><th scope="col">{x.totalLigneHt}</th></>}
            <th scope="col">{nu ? x.totalLigne : x.totalLigneTtc}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => {
            const ote = oteDeLaLigne(l);
            const tva = nu || l.taux === null ? null : `${x.tva} ${libelleTva(l.taux)} · ${x.totalLigneHt} ${formateMontant(l.ht)}`;
            return (
              <tr key={i}>
                <td>
                  {l.nom}
                  {l.detail || l.sku || l.remise_millimes ? (
                    <span className="fd-detail">{[l.detail, l.sku, ote.rendue ? x.dontRendue(formateMontant(ote.rendue)) : null, ote.remise ? x.dontRemise(formateMontant(ote.remise)) : null].filter(Boolean).join(" · ")}</span>
                  ) : null}
                  {/* Étroite (un téléphone) : la quantité, le prix et le taux se lisent ici. */}
                  <span className="fd-detail fd-pu">{[detaille ? `${l.quantite ?? 1} × ${formateMontant(l.prix_millimes ?? l.ttc)}` : null, tva].filter(Boolean).join(" · ")}</span>
                </td>
                {detaille ? <><td>{l.quantite ?? 1}</td><td>{formateMontant(l.prix_millimes ?? l.ttc)}</td></> : null}
                {nu ? null : <><td>{l.taux === null ? "" : libelleTva(l.taux)}</td><td>{formateMontant(l.ht)}</td></>}
                <td>{formateMontant(l.ttc)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <dl className="fd-totaux">
        {nu ? null : (
          <>
            <div><dt>{x.totalHt}</dt><dd><Prix millimes={d.ht_millimes} /></dd></div>
            {taux.map((l) => l.taux === null ? null : <div key={l.taux}><dt>{x.tvaDe(libelleTva(l.taux), formateMontant(l.ht))}</dt><dd><Prix millimes={l.ttc - l.ht} /></dd></div>)}
          </>
        )}
        <div className="fd-total"><dt>{avoir ? x.totalAvoir : nu ? x.total : x.totalTtc}</dt><dd><Prix millimes={d.total_millimes} /></dd></div>
        {d.timbre_millimes ? (
          <>
            <div><dt>{enPlus ? x.timbreEnPlus : x.timbre}</dt><dd><Prix millimes={d.timbre_millimes} /></dd></div>
            <div className="ff-net"><dt>{enPlus ? x.avecTimbre : x.net}</dt><dd><Prix millimes={netAPayer(d)} /></dd></div>
          </>
        ) : null}
      </dl>

      <div className="ff-bas">
        <p>{x.arretee(d.genre, montantEnLettres(netAPayer(d)))}</p>
        {paiement ? <p className="ff-paiement">{paiement}</p> : null}
        {!avoir && c.echange_de ? <p>{x.echange(c.echange_de)}</p> : null}
        {!avoir && c.code_promo ? <p>{x.code(c.code_promo)}</p> : null}
        {mention ? <p className="fd-note-texte">{mention}</p> : null}
        <p>{x.enDinars}</p>
      </div>
      <div className="fd-signature ff-cachet"><p className="fd-signature-place">{x.cachet}</p></div>
    </article>
  );
}
