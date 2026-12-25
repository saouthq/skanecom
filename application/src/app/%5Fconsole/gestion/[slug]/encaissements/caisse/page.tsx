import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { PucesLieux } from "@/components/console/PucesLieux";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { dateFr } from "@/lib/dates";
import { colonnesDeCaisse, detailDuJour, montantDe, ventesEtRetraits, type CaissePeriode } from "@/lib/gestion/caisse-mois";
import { lieuDemande } from "@/lib/gestion/lieux";
import { COMPTES, REGLER } from "@/lib/gestion/roles";
import { duMois, moisDeTva } from "@/lib/gestion/tva-mois";
import { formateMontant } from "@/lib/prix";

export const metadata: Metadata = { title: "La caisse du mois" };

/* ============================================================================
   LA CAISSE DU MOIS — chaque magasin, jour par jour : les espèces qui devaient
   être dans le tiroir, la carte, le chèque, le virement (alpha, Mourad N093 : il
   avait la caisse de ce soir et celle d'hier, et a compté janvier à la main).
   Un jour dit ce que l'écran du soir disait ce soir-là : même source.
   La direction et la comptabilité. (…_caisse_du_mois.sql)
   ========================================================================== */

const JOUR = dateFr({ weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

export default async function CaisseDuMois({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mois?: string; lieu?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=encaissements`);
  const mois = moisDeTva(r.mois, new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()));
  const ici = lieuDemande(r.lieu);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_caisse_periode", { p_boutique_id: boutique.boutique_id, p_du: mois.du, p_au: mois.au, p_lieu: ici });
  if (error) throw new Error(`Caisse du mois illisible : ${error.message}`);
  const p = data as CaissePeriode;
  const lien = (m: string, l = ici) => `/gestion/${slug}/encaissements/caisse?mois=${m}${l ? `&lieu=${l}` : ""}`;
  const nomIci = p.lieux?.find((l) => l.id === ici)?.nom;
  const vide = !p.caisses.length;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/encaissements`}><Icone nom="retour" taille={14} /> Encaissements</Link>}
        titre={`La caisse ${duMois(mois.nom)}`}
        description="L'argent entré et rendu au magasin, jour par jour : les ventes au comptoir, les commandes retirées, ce qui a été rendu aux clients."
        actions={<>
          <nav className="tva-mois" aria-label="Le mois">
            <Link className="btn btn-second" href={lien(mois.avant)}><Icone nom="gauche" taille={15} /> Mois d&apos;avant</Link>
            {mois.apres ? <Link className="btn btn-second" href={lien(mois.apres)}>Mois d&apos;après <Icone nom="droite" taille={15} /></Link> : null}
          </nav>
          {REGLER.includes(boutique.role) && !vide ? (
            <a className="btn btn-primaire" href={`/gestion/${slug}/export/caisse?${new URLSearchParams({ du: mois.du, au: mois.au, ...(ici ? { lieu: ici } : {}) })}`} download>
              <Icone nom="fichier" taille={16} /> Dans un tableur
            </a>
          ) : null}
        </>}
      />
      <div className="pile">
        <PucesLieux lieux={p.lieux} ici={ici} lien={(l) => lien(mois.cle, l)} />
        {mois.enCours && !vide ? <p className="message" role="note">Le mois n&apos;est pas fini : ces chiffres montent encore.</p> : null}
        {vide ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
            <strong>Rien à la caisse {mois.enCours ? "pour l'instant" : `en ${mois.nom}`}</strong>
            <p>Aucune vente au comptoir, aucun retrait{nomIci ? ` à ${nomIci}` : ""}, rien de rendu ce mois-là.</p>
          </div>
        ) : p.caisses.map((c) => {
          const colonnes = colonnesDeCaisse(c);
          const quoi = [ventesEtRetraits(c), detailDuJour(c)].filter(Boolean).join(" ; ");
          return (
            <section key={c.id ?? "la"} className="carte" aria-labelledby={`t-caisse-${c.id ?? "la"}`}>
              <div className="carte-tete">
                <div>
                  <h2 id={`t-caisse-${c.id ?? "la"}`} className="carte-titre-icone"><Icone nom="boutique" /> {c.nom ?? (p.lieux ? "Magasin non précisé" : "Jour par jour")}</h2>
                  {quoi ? <p>{quoi}.</p> : null}
                </div>
              </div>
              <table className="tb-table tva-table cm-table">
                <caption className="sr-only">La caisse {duMois(mois.nom)}{c.nom ? `, ${c.nom}` : ""}, jour par jour</caption>
                <thead><tr><th scope="col">Jour</th>{colonnes.map((m) => <th key={m.cle} scope="col">{m.titre}</th>)}</tr></thead>
                <tbody>
                  {p.jours.filter((j) => j.id === c.id).map((j) => {
                    const detail = detailDuJour(j);
                    return (
                      <tr key={j.jour}>
                        <th scope="row">{JOUR.format(new Date(`${j.jour}T12:00:00Z`))}{detail ? <span className="discret">{detail}</span> : null}</th>
                        {colonnes.map((m) => <td key={m.cle} className={m.cle === "dans_la_caisse" ? "tva-montant" : undefined}>{formateMontant(montantDe(j, m.cle))}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><th scope="row">Le mois</th>{colonnes.map((m) => <td key={m.cle}>{formateMontant(montantDe(c, m.cle))}</td>)}</tr></tfoot>
              </table>
            </section>
          );
        })}
        {vide ? null : (
          <details className="tva-calcul">
            <summary>Comment c&apos;est compté</summary>
            <ul className="tva-regles">
              <li>Les espèces sont celles qui devaient être dans la caisse ce soir-là, en plus du fond de caisse : reçues, moins rendues. Un jour où l&apos;on a rendu plus que reçu est en moins.</li>
              <li>La carte se compte pareil : reçue, moins ce qui est reparti sur des cartes. C&apos;est le total de votre terminal.</li>
              <li>Une vente compte le jour où le client est reparti avec ses articles, un paiement noté « Il a déjà payé » le jour où il est entré, un remboursement le jour où l&apos;argent est sorti, même sur une vente plus vieille.</li>
              <li>Un jour sans rien n&apos;est pas écrit.</li>
              <li>L&apos;argent des livreurs n&apos;est pas ici : il est dans leurs versements. Les chèques, les virements et les traites reçus avant ou après la remise non plus : ils sont dans « Règlements reçus ».</li>
            </ul>
          </details>
        )}
      </div>
    </>
  );
}
