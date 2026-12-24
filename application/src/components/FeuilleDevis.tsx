import type { ReactNode } from "react";
import { Prix } from "./Prix";
import { t } from "@/lib/i18n";
import { formateMontant } from "@/lib/prix";
import { numeroLisible } from "@/lib/legal";
import { htDe, libelleTva, ventilation } from "@/lib/tva";
import { direReglement, jourLong, type Reglement } from "@/lib/reglement";
import "@/app/feuille-devis.css";

/* ============================================================================
   LA FEUILLE D'UN DEVIS — ce que le client lit sur son lien, et ce qui
   s'imprime depuis le backoffice : la même. Qui vend (raison sociale, adresse,
   matricule fiscal), à qui, chaque article avec son prix hors taxe, son taux et
   son total, puis HT, TVA par taux et TTC, le transport, le règlement convenu,
   jusqu'à quand c'est valable, et de quoi signer.

   Un article sans taux de TVA : le hors taxe ne se devine pas, la feuille
   montre les prix TTC et le dit. Une feuille A4 ; au téléphone, chaque article
   se lit sur deux lignes.
   ========================================================================== */

export type VendeurDevis = {
  nom: string; raison: string | null; adresse: string | null; telephone: string | null; email: string | null; matricule: string | null; rne?: string | null;
  logo?: { src: string; image: boolean; ratio: number } | null;
};
export type DevisImprime = {
  numero: string;
  /** AAAA-MM-JJ… : envoyé le, sinon commencé le. */
  date: string;
  valide: string | null;
  note: string | null;
  frais: number | null;
  tvaLivraison: number | null;
  reglement: Reglement | null;
  client: { nom: string | null; raison_sociale: string | null; matricule_fiscal: string | null; telephone: string | null; email: string | null };
  lignes: { id: string; nom: string; libelle: string | null; sku: string | null; quantite: number; prix: number; tva: number | null }[];
};

/** Qui vend : le logo (ou le nom), la raison sociale, l'adresse, le matricule fiscal. Sur le devis, et sur le reçu du client. */
export function Vendeur({ vendeur }: { vendeur: VendeurDevis }) {
  return (
    <div className="fd-vendeur">
      {vendeur.logo ? (
        // Le logo tel que la vitrine le montre ; monochrome, il s'imprime en noir.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={vendeur.logo.src} alt={vendeur.nom} className={vendeur.logo.image ? "fd-logo" : "fd-logo fd-logo-mono"}
             style={{ aspectRatio: String(vendeur.logo.ratio), inlineSize: `min(46mm, ${(13 * vendeur.logo.ratio).toFixed(1)}mm)` }} />
      ) : <p className="fd-nom">{vendeur.nom}</p>}
      {vendeur.raison && vendeur.raison !== vendeur.nom ? <p>{vendeur.raison}</p> : null}
      {vendeur.adresse ? <p>{vendeur.adresse}</p> : null}
      {vendeur.telephone || vendeur.email ? (
        <p>{vendeur.telephone ? numeroLisible(vendeur.telephone) : null}{vendeur.telephone && vendeur.email ? " · " : ""}{vendeur.email ? <span className="fd-entier">{vendeur.email}</span> : null}</p>
      ) : null}
      {vendeur.matricule ? <p>{t.feuilleDevis.matricule(vendeur.matricule)}</p> : null}
      {vendeur.rne ? <p>{t.feuilleFacture.rne(vendeur.rne)}</p> : null}
    </div>
  );
}

export function FeuilleDevis({ vendeur, devis: d, signature = true, bandeau }: {
  vendeur: VendeurDevis;
  devis: DevisImprime;
  /** « Bon pour accord », à signer sur le papier : tant que le devis attend sa réponse. */
  signature?: boolean;
  /** Au-dessus : « Brouillon », « Accepté le… ». */
  bandeau?: ReactNode;
}) {
  const x = t.feuilleDevis;
  const articles = d.lignes.reduce((s, l) => s + l.prix * l.quantite, 0);
  const total = articles + (d.frais ?? 0);
  const v = ventilation([
    ...d.lignes.map((l) => ({ ttc: l.prix * l.quantite, tva: l.tva })),
    ...(d.frais ? [{ ttc: d.frais, tva: d.tvaLivraison }] : []),
  ]);
  const societe = d.client.raison_sociale;
  const personne = d.client.nom !== societe ? d.client.nom : null;
  return (
    <article className="fd" aria-label={x.titreNumero(d.numero)} data-ht={v ? "" : undefined}>
      {bandeau ? <p className="fd-bandeau">{bandeau}</p> : null}
      <header className="fd-tete">
        <Vendeur vendeur={vendeur} />
        <div className="fd-ref">
          <p className="fd-titre">{x.titre}</p>
          <p className="fd-num">{d.numero}</p>
          <p>{x.le(jourLong(d.date))}</p>
          {d.valide ? <p>{x.valable(jourLong(d.valide))}</p> : null}
        </div>
      </header>

      <section className="fd-client" aria-label={x.pour}>
        <p className="fd-etiquette">{x.pour}</p>
        <p className="fd-client-nom">{societe ?? d.client.nom ?? (d.client.telephone ? numeroLisible(d.client.telephone) : "")}</p>
        {d.client.matricule_fiscal ? <p>{x.matricule(d.client.matricule_fiscal)}</p> : null}
        <p>{[personne && societe ? personne : null, d.client.telephone && (societe || d.client.nom) ? numeroLisible(d.client.telephone) : null, d.client.email].filter(Boolean).join(" · ")}</p>
      </section>

      <table className="fd-lignes">
        <thead>
          <tr>
            <th scope="col">{x.article}</th>
            <th scope="col">{x.quantite}</th>
            {v ? <><th scope="col">{x.unitaireHt}</th><th scope="col">{x.tva}</th></> : null}
            <th scope="col">{x.unitaire}</th>
            <th scope="col">{x.total}</th>
          </tr>
        </thead>
        <tbody>
          {d.lignes.map((l) => (
            <tr key={l.id}>
              <td>
                {l.nom}
                {l.libelle || l.sku ? <span className="fd-detail">{[l.libelle, l.sku].filter(Boolean).join(" · ")}</span> : null}
                <span className="fd-detail fd-pu">{l.quantite} × {formateMontant(l.prix)}{v ? ` · ${x.tva} ${libelleTva(l.tva!)}` : ""}</span>
              </td>
              <td>{l.quantite}</td>
              {v ? <><td>{formateMontant(htDe(l.prix, l.tva)!)}</td><td>{libelleTva(l.tva!)}</td></> : null}
              <td>{formateMontant(l.prix)}</td>
              <td>{formateMontant(l.prix * l.quantite)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="fd-totaux">
        <div><dt>{x.articles}</dt><dd><Prix millimes={articles} /></dd></div>
        <div><dt>{x.transport}</dt><dd>{d.frais === null ? x.transportSelon : d.frais === 0 ? x.transportOffert : <Prix millimes={d.frais} />}</dd></div>
        {v ? (
          <>
            <div className="fd-ht"><dt>{t.devis.totalHt}</dt><dd><Prix millimes={v.ht} /></dd></div>
            {v.tva.map((l) => <div key={l.taux}><dt>{t.devis.tva(libelleTva(l.taux))}</dt><dd><Prix millimes={l.montant} /></dd></div>)}
          </>
        ) : null}
        <div className="fd-total"><dt>{d.frais === null ? x.totalSansTransport : x.totalTtc}</dt><dd><Prix millimes={total} /></dd></div>
      </dl>

      {d.note ? <section className="fd-note"><p className="fd-etiquette">{t.devis.noteBoutique}</p><p className="fd-note-texte">{d.note}</p></section> : null}
      <p className="fd-regles">
        {d.reglement ? `${x.reglement(direReglement(d.reglement))} ` : ""}{v ? x.enDinars : x.enDinarsTtc}
      </p>
      {signature ? (
        <div className="fd-signature">
          <p>{x.bonPourAccord}</p>
          <p className="fd-signature-place">{x.signature}</p>
        </div>
      ) : null}
    </article>
  );
}
