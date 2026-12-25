import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { etatAchats } from "@/lib/gestion/achats";
import { lignesDuMois, reservesDuMois, titreDuMois, type BilanMois } from "@/lib/gestion/bilan-mois";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { COMPTES, ecranFerme } from "@/lib/gestion/roles";
import { moisDeTva } from "@/lib/gestion/tva-mois";
import { formateMontant, formatePrix } from "@/lib/prix";

export const metadata: Metadata = { title: "Le mois en argent" };

/* ============================================================================
   LE MOIS EN ARGENT — « combien j'ai gagné en janvier ? » (bêta, Slim S035).
   Ce qui a été livré dans le mois, moins la TVA, les prix d'achat et ce que
   gardent les livreurs ; et ce que ce chiffre ne compte pas. Les mêmes sommes
   que l'objectif du mois, les marges, la TVA et les encaissements, réunies.
   La direction et la comptabilité (qui ne voit pas les prix d'achat).
   ========================================================================== */

export default async function MoisEnArgent({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mois?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=encaissements`);
  const mois = moisDeTva(r.mois, new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()));
  const sb = await clientSession();
  const [{ data, error }, achats] = await Promise.all([
    sb.rpc("gestion_bilan_mois", { p_boutique_id: boutique.boutique_id, p_mois: mois.du }),
    etatAchats(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Bilan du mois illisible : ${error.message}`);
  const b = data as BilanMois;
  const lignes = lignesDuMois(b);
  const lien = (m: string) => `/gestion/${slug}/encaissements/mois?mois=${m}`;
  // (un mois sans livraison peut avoir un versement : ses frais comptent ce jour-là)
  const vide = !b.commandes && !b.livre_millimes && !b.livreurs.versements && !b.livreurs.perdu_millimes;
  const regle = ecranFerme(boutique, `/gestion/${slug}/reglages`) === null;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/encaissements`}><Icone nom="retour" taille={14} /> Encaissements</Link>}
        titre={titreDuMois(mois.nom)}
        description="Ce qui a été remis aux clients dans le mois, et ce qu'il en reste une fois payés la TVA, les articles et les livreurs."
        actions={
          <nav className="tva-mois" aria-label="Le mois">
            {b.premier && mois.cle > b.premier ? <Link className="btn btn-second" href={lien(mois.avant)}><Icone nom="gauche" taille={15} /> Mois d&apos;avant</Link> : null}
            {mois.apres ? <Link className="btn btn-second" href={lien(mois.apres)}>Mois d&apos;après <Icone nom="droite" taille={15} /></Link> : null}
          </nav>
        }
      />
      <div className="pile">
        {vide ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
            <strong>Rien de livré {mois.enCours ? "pour l'instant" : `en ${mois.nom}`}</strong>
            <p>Le mois se remplit dès la première commande remise à un client.</p>
          </div>
        ) : (
          <section className="carte bm" aria-labelledby="t-bilan">
            <div className="carte-tete">
              <div>
                <h2 id="t-bilan" className="carte-titre-icone"><Icone nom="tendance" /> Du vendu à ce qu&apos;il reste</h2>
                <p>{mois.enCours ? "Le mois n'est pas fini : ces chiffres montent encore. " : ""}Montants en dinars.</p>
              </div>
            </div>
            <table className="tb-table bm-table">
              <caption className="sr-only">{titreDuMois(mois.nom)}, ligne par ligne</caption>
              <tbody>
                {lignes.map((l) => (
                  <tr key={l.cle} data-sens={l.millimes < 0 ? "moins" : undefined}>
                    <th scope="row">{l.nom}{l.detail ? <span className="discret">{l.detail}</span> : null}</th>
                    <td className="tabular-nums">{l.millimes < 0 ? "−" : ""}{formateMontant(Math.abs(l.millimes))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row">Il reste{b.achats_millimes === null ? ", avant vos achats" : ""}</th><td className="tabular-nums">{formatePrix(b.reste_millimes)}</td></tr>
              </tfoot>
            </table>
            <div className="bm-reserves">
              <h3>À savoir</h3>
              <ul>
                {reservesDuMois(b, formatePrix, { ...achats, ouvrables: boutique.role === "comptable" }).map((x) => <li key={x}>{x}</li>)}
              </ul>
              {!achats.actif && regle ? <p><Link className="lien" href={lienReglages(slug, "achats")}>Suivre les prix d&apos;achat</Link></p> : null}
            </div>
          </section>
        )}
        <p className="discret">
          Le détail : <Link className="lien" href={`/gestion/${slug}/encaissements/tva?mois=${mois.cle}`}>la TVA du mois</Link>
          {achats.lisible ? <>, <Link className="lien" href={`/gestion/${slug}/marges`}>les marges</Link></> : null}, <Link className="lien" href={`/gestion/${slug}/encaissements`}>les versements des livreurs</Link>.
        </p>
      </div>
    </>
  );
}
