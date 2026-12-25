import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { FacturesHorsDuMois } from "@/components/console/FacturesHorsDuMois";
import { PucesLieux } from "@/components/console/PucesLieux";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { lieuDemande } from "@/lib/gestion/lieux";
import { ditLivrees } from "@/lib/gestion/tableau";
import { enNombre } from "@/lib/gestion/mots";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { COMPTES, REGLER, ecranFerme } from "@/lib/gestion/roles";
import { duMois, moisDeTva, type TvaPeriode } from "@/lib/gestion/tva-mois";
import { formateMontant } from "@/lib/prix";
import { libelleTva } from "@/lib/tva";

export const metadata: Metadata = { title: "TVA du mois" };

/* ============================================================================
   LA TVA DU MOIS — de quoi remplir la déclaration : pour chaque taux, le hors
   taxe et la TVA des ventes livrées dans le mois, moins ce qui a été rendu aux
   clients dans le mois. Le détail, vente par vente (la société, son matricule),
   se télécharge ; la somme de ses colonnes est celle de l'écran.
   La direction et la comptabilité. (…_tva_du_mois.sql)
   ========================================================================== */

const Montant = ({ m, signe = false }: { m: number; signe?: boolean }) => <>{formateMontant(signe && m ? -m : m)}</>;

export default async function TvaDuMois({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mois?: string; lieu?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=tva`);
  const mois = moisDeTva(r.mois, new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()));
  const ici = lieuDemande(r.lieu);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_tva_periode", { p_boutique_id: boutique.boutique_id, p_du: mois.du, p_au: mois.au, p_lieu: ici });
  if (error) throw new Error(`TVA illisible : ${error.message}`);
  const t = data as TvaPeriode;
  const base = `/gestion/${slug}/encaissements/tva`;
  const lien = (m: string, l = ici) => `${base}?mois=${m}${l ? `&lieu=${l}` : ""}`;
  const rendu = t.total.retours_ttc > 0;
  const vide = !t.taux.length && !t.sans_taux;
  const nomIci = t.lieux?.find((l) => l.id === ici)?.nom;
  const regle = ecranFerme(boutique, `/gestion/${slug}/reglages`) === null;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/encaissements`}><Icone nom="retour" taille={14} /> Encaissements</Link>}
        titre={`TVA ${duMois(mois.nom)}`}
        description="Ce qui a été livré, retiré ou vendu au comptoir dans le mois, moins ce qui a été rendu aux clients dans le mois. De quoi remplir la déclaration, taux par taux."
        actions={<>
          <nav className="tva-mois" aria-label="Le mois">
            <Link className="btn btn-second" href={lien(mois.avant)}><Icone nom="gauche" taille={15} /> Mois d&apos;avant</Link>
            {mois.apres ? <Link className="btn btn-second" href={lien(mois.apres)}>Mois d&apos;après <Icone nom="droite" taille={15} /></Link> : null}
          </nav>
          {REGLER.includes(boutique.role) && (!vide || t.hors_du_mois) ? (
            <a className="btn btn-primaire" href={`/gestion/${slug}/export/tva?${new URLSearchParams({ du: mois.du, au: mois.au, ...(ici ? { lieu: ici } : {}) })}`} download>
              <Icone nom="fichier" taille={16} /> Le détail, dans un tableur
            </a>
          ) : null}
        </>}
      />
      <div className="pile">
        <PucesLieux lieux={t.lieux} ici={ici} lien={(l) => lien(mois.cle, l)} />
        {mois.enCours && !vide ? <p className="message" role="note">Le mois n&apos;est pas fini : ces chiffres montent encore.</p> : null}
        {t.sans_taux ? (
          <p className="message message-attention" role="note">
            <span><b>{formateMontant(t.sans_taux.ventes_ttc)} TND d&apos;articles vendus n&apos;ont pas de taux de TVA</b>{t.sans_taux.retours_ttc ? ` (${formateMontant(t.sans_taux.retours_ttc)} TND rendus)` : ""} : ils ne sont pas dans le tableau.{" "}
              {regle ? <Link href={lienReglages(slug, "tva")}>Indiquez votre taux</Link> : "Demandez à la direction d'indiquer leur taux."}</span>
          </p>
        ) : null}

        {vide ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
            <strong>Rien à déclarer {mois.enCours ? "pour l'instant" : `en ${mois.nom}`}</strong>
            <p>Aucune vente livrée{nomIci ? ` à ${nomIci}` : ""}, aucun remboursement ce mois-là.</p>
          </div>
        ) : t.taux.length ? (
          <section className="carte" aria-labelledby="t-tva">
            <div className="carte-tete">
              <div>
                <h2 id="t-tva" className="carte-titre-icone"><Icone nom="billet" /> À déclarer{nomIci ? `, ${nomIci} seulement` : ""}</h2>
                <p>{ditLivrees(t.ventes - (t.echanges ?? 0), t.echanges, "vente")}{t.retours ? `, ${enNombre(t.retours)} remboursement${t.retours > 1 ? "s" : ""}` : ""}. Montants en dinars, au millime.</p>
              </div>
            </div>
            <table className="tb-table tva-table">
              <caption className="sr-only">La TVA {duMois(mois.nom)}, taux par taux</caption>
              <thead>
                <tr><th scope="col">Taux</th><th scope="col">Hors taxe</th><th scope="col">TVA</th><th scope="col">TTC</th></tr>
              </thead>
              <tbody>
                {t.taux.map((x) => (
                  <tr key={x.taux}><th scope="row">{libelleTva(x.taux)}</th><td><Montant m={x.ht} /></td><td className="tva-montant"><Montant m={x.tva} /></td><td><Montant m={x.ttc} /></td></tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row">Total</th><td><Montant m={t.total.ht} /></td><td className="tva-montant"><Montant m={t.total.tva} /></td><td><Montant m={t.total.ttc} /></td></tr>
              </tfoot>
            </table>
            <details className="tva-calcul">
              <summary>Comment c&apos;est compté{rendu ? ` : ${formateMontant(t.total.ventes_ttc)} vendus, ${formateMontant(t.total.retours_ttc)} rendus` : ""}</summary>
              {rendu ? (
                <table className="tb-table tva-table tva-detail">
                  <caption className="sr-only">Vendu et rendu, taux par taux</caption>
                  <thead><tr><th scope="col">Taux</th><th scope="col">Hors taxe</th><th scope="col">TVA</th><th scope="col">TTC</th></tr></thead>
                  <tbody>
                    {t.taux.flatMap((x) => [
                      <tr key={`v${x.taux}`}><th scope="row">{libelleTva(x.taux)}, vendu</th><td><Montant m={x.ventes_ht} /></td><td><Montant m={x.ventes_tva} /></td><td><Montant m={x.ventes_ttc} /></td></tr>,
                      ...(x.retours_ttc ? [<tr key={`r${x.taux}`}><th scope="row">{libelleTva(x.taux)}, rendu</th><td><Montant m={x.retours_ht} signe /></td><td><Montant m={x.retours_tva} signe /></td><td><Montant m={x.retours_ttc} signe /></td></tr>] : []),
                    ])}
                  </tbody>
                </table>
              ) : null}
              <ul className="tva-regles">
                <li>Une vente compte le jour où elle est livrée, retirée ou remise au comptoir. Annulée ou refusée, elle ne compte pas.</li>
                <li>Un remboursement compte le jour où l&apos;argent est rendu, au taux des articles rapportés.</li>
                <li>Une remise se partage entre les articles de la commande.{t.livraison.taux !== null ? ` La livraison${t.livraison.ttc ? ` (${formateMontant(t.livraison.ttc)} TND ce mois-ci)` : ""} est comptée à ${libelleTva(t.livraison.taux)}.` : ""}</li>
                {t.par_avoir ? <li>{formateMontant(t.par_avoir)} TND ont été réglés avec un avoir : ces ventes comptent en entier, l&apos;avoir a été déduit le jour du retour.</li> : null}
                <li>Le timbre fiscal de vos factures n&apos;est pas compté ici.</li>
              </ul>
            </details>
          </section>
        ) : null}
        {t.hors_du_mois ? <FacturesHorsDuMois h={t.hors_du_mois} mois={mois} slug={slug} /> : null}
        {/* Le journal des factures dit autre chose : une facture compte le jour où elle est faite (alpha, Mourad N077). */}
        {t.factures && !ici ? <p className="discret">Le total de vos factures du mois n&apos;est pas celui-ci ? <Link className="lien" href={`/gestion/${slug}/encaissements/factures?mois=${mois.cle}#rapprochement`}>Voir ce qui les sépare</Link></p> : null}
        {t.skanfact ? <p className="discret"><Icone nom="billet" taille={14} /> Vos factures partent chez SkanFact : pour la déclaration, ce sont elles qui font foi. Ce tableau aide à les rapprocher.</p> : null}
      </div>
    </>
  );
}
