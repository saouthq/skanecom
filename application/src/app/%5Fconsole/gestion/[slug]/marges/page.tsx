import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { ecranFerme } from "@/lib/gestion/roles";
import { etatAchats, libelleTaux, sansTva, tauxMarge, type EtatTva, type Marges } from "@/lib/gestion/achats";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";

export const metadata: Metadata = { title: "Marges" };

/* ============================================================================
   LES MARGES (réglage achats.suivi) — ce que rapportent les ventes livrées,
   mois par mois ; les produits qui rapportent le plus ; ce que vaut le
   stock au prix d'achat. Une vente dont on ne connaît pas le prix d'achat
   n'entre pas dans la marge : la page dit combien il en manque.
   La marge est hors taxe (vente HT moins achat HT) dès que le taux de TVA
   d'un article est connu ; sinon elle se compte sur son prix TTC, et la page
   le dit (migration 134200).
   ========================================================================== */

const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function PageMarges({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const achats = await etatAchats(sb, boutique.boutique_id);
  // Le suivi des achats coupé : l'écran « fonction coupée » dit où l'allumer (revue de Luna n° 2, G3).
  // Allumé, mais réservé à la direction (un employé, SkanEcom qui « regarde ») : le dire, au lieu de « coupé »
  // (alpha, console N056 et mourad N046).
  if (achats.actif && !achats.lisible) redirect(`/gestion/${slug}?reserve=marges`);
  if (!achats.lisible) notFound();
  const [{ data, error }, { data: lusTaux }] = await Promise.all([
    sb.rpc("gestion_marges", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_tva_etat", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`Marges illisibles : ${error.message}`);
  const m = data as Marges;
  // La comptabilité, quand on les lui ouvre (equipe.comptable_achats), n'a ni les réglages ni les fiches : pas de lien fermé.
  const dirige = ecranFerme(boutique, `/gestion/${slug}/reglages`) === null;
  // Les mois avant la première vente livrée ne disent rien : le tableau part de la première.
  const premier = m.mois.findIndex((x) => x.ventes > 0);
  const mois = (premier < 0 ? m.mois.slice(-1) : m.mois.slice(premier)).reverse();
  const courant = m.mois[m.mois.length - 1];
  const precedent = m.mois[m.mois.length - 2];
  const marge = (x: { base: number; cout: number }) => x.base - x.cout;
  const annee = m.mois.reduce((t, x) => ({ base: t.base + x.base, cout: t.cout + x.cout, sansTva: t.sansTva + x.sans_tva }), { base: 0, cout: 0, sansTva: 0 });
  // Une seule vente au taux connu, et la colonne « hors taxe » a quelque chose à dire.
  const enHt = m.mois.some((x) => x.base !== x.ventes_couvertes);
  // Les articles sans taux, ni le leur ni celui de la boutique : chacun le sien, il n'y a plus rien à indiquer
  // (alpha, console N055 : 18 articles sur 18 avaient le leur, et la page réclamait encore la TVA).
  // Une boutique qui ne s'occupe pas de TVA n'a rien à indiquer du tout (bêta, Slim S007).
  const taux = lusTaux as EtatTva | null;
  const horsTva = sansTva(taux);
  const sansTaux = !horsTva && taux && taux.defaut === null ? taux.articles - taux.avec_taux : 0;
  const ht = horsTva ? "" : " HT", ttc = horsTva ? "" : " TTC";
  const couverture = (x: { ventes: number; ventes_couvertes: number }) => (x.ventes > 0 ? Math.round((x.ventes_couvertes / x.ventes) * 100) : 100);

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/tableau`}><Icone nom="retour" taille={14} /> Tableau de bord</Link>}
        titre="Marges"
        description={`Ce que rapportent les commandes livrées : leur prix de vente${horsTva ? "" : " hors taxe"} moins ${horsTva ? "ce que les articles vous ont coûté" : "le prix d'achat HT des articles"}, au moment de la commande. Une remise baisse la vente, un retour compte le mois où il est fait. Frais de livraison à part.`}
        actions={<Link className="btn btn-second" href={`/gestion/${slug}/encaissements/mois`}><Icone nom="billet" taille={16} /> Le mois en argent</Link>}
      />
      <div className="pile">
        <div className="mg-tuiles">
          <section className="carte mg-tuile" aria-labelledby="mg-mois">
            <h2 id="mg-mois" className="mg-tuile-titre">Ce mois-ci</h2>
            <p className="mg-tuile-valeur"><Prix millimes={courant ? marge(courant) : 0} fort /></p>
            <p className="discret">
              {courant?.commandes ? `${libelleTaux(tauxMarge(courant.base, courant.cout))} des ventes · ${courant.commandes} commande${courant.commandes > 1 ? "s" : ""} livrée${courant.commandes > 1 ? "s" : ""}` : "Aucune commande livrée ce mois-ci"}
            </p>
            {precedent?.commandes ? (
              <p className="discret">Le mois dernier : <Prix millimes={marge(precedent)} /> ({libelleTaux(tauxMarge(precedent.base, precedent.cout))})</p>
            ) : null}
          </section>
          <section className="carte mg-tuile" aria-labelledby="mg-annee">
            <h2 id="mg-annee" className="mg-tuile-titre">Sur 12 mois</h2>
            <p className="mg-tuile-valeur"><Prix millimes={annee.base - annee.cout} fort /></p>
            <p className="discret">{libelleTaux(tauxMarge(annee.base, annee.cout))} de <Prix millimes={annee.base} /> de ventes{enHt && !annee.sansTva ? " hors taxe" : ""} au prix d&apos;achat connu</p>
          </section>
          <section className="carte mg-tuile" aria-labelledby="mg-stock">
            <h2 id="mg-stock" className="mg-tuile-titre">Le stock vaut</h2>
            <p className="mg-tuile-valeur"><Prix millimes={m.stock.valeur_achat} fort /></p>
            {/* La moyenne des arrivages de chaque déclinaison, appliquée à toutes ses pièces (revue de Luna n° 2, G7 ;
                alpha, Mourad N085) : le même prix que les marges et « Stock à une date ». */}
            <p className="discret">au prix d&apos;achat moyen{ht} d&apos;aujourd&apos;hui · <Prix millimes={m.stock.valeur_vente} /> au prix de vente{ttc} · {m.stock.pieces.toLocaleString("fr-FR")} pièce{m.stock.pieces > 1 ? "s" : ""}</p>
          </section>
        </div>

        {horsTva ? null : annee.sansTva > 0 || sansTaux > 0 ? (
          <p className="message message-attention" role="note" id="mg-tva">
            <span>
              <b>{sansTaux > 0 ? `${sansTaux.toLocaleString("fr-FR")} article${sansTaux > 1 ? "s" : ""} sans taux de TVA.` : "Des articles vendus n'ont pas de taux de TVA."}</b>{" "}
              Leur marge soustrait un prix d&apos;achat hors taxe d&apos;un prix de vente TTC : elle est trop belle.
              {" "}{dirige ? <><Link className="lien" href={lienReglages(slug, "tva")}>Choisir le taux de la boutique</Link>, ou <Link className="lien" href={`/gestion/${slug}/produits/saisie?manque=tva`}>celui de chaque article</Link>.</>
                : "La direction peut donner un taux à la boutique, ou à chaque article."}
            </span>
          </p>
        ) : null}

        {m.stock.declinaisons_sans_cout > 0 ? (
          <p className="message message-attention" role="note">
            <span>
              {m.stock.declinaisons_sans_cout} version{m.stock.declinaisons_sans_cout > 1 ? "s" : ""} en stock sans prix d&apos;achat : ni leur marge ni leur valeur ne sont comptées.
              {" "}Le prix d&apos;achat s&apos;écrit sur la fiche (onglet Prix et stock), ou arrive avec un arrivage reçu.
            </span>
          </p>
        ) : null}

        <section className="carte" aria-labelledby="mg-t-mois">
          <div className="carte-tete"><div><h2 id="mg-t-mois" className="carte-titre-icone"><Icone nom="calendrier" /> Mois par mois</h2></div></div>
          <div className="mg-table-cadre">
            <table className="mg-table">
              <thead>
                <tr>
                  <th scope="col">Mois</th><th scope="col">Ventes livrées{ttc}</th>{enHt ? <th scope="col">Hors taxe</th> : null}
                  <th scope="col">Prix d&apos;achat{ht}</th><th scope="col">Marge</th><th scope="col">Taux</th>
                </tr>
              </thead>
              <tbody>
                {mois.map((x) => (
                  <tr key={x.mois}>
                    <th scope="row">
                      {MOIS.format(new Date(`${x.mois}-01T00:00:00Z`))}
                      {x.ventes > 0 && couverture(x) < 100 ? <span className="discret mg-couv"> · {couverture(x)} % au prix connu</span> : null}
                    </th>
                    <td>{x.ventes ? <Prix millimes={x.ventes} /> : <span className="discret">—</span>}</td>
                    {enHt ? <td>{x.base ? <Prix millimes={x.base} /> : <span className="discret">—</span>}</td> : null}
                    <td>{x.cout ? <Prix millimes={x.cout} /> : <span className="discret">—</span>}</td>
                    <td>{x.ventes_couvertes ? <b><Prix millimes={marge(x)} /></b> : <span className="discret">—</span>}</td>
                    <td className="tabular-nums">{x.ventes_couvertes ? libelleTaux(tauxMarge(x.base, x.cout)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="carte" aria-labelledby="mg-t-produits">
          <div className="carte-tete"><div>
            <h2 id="mg-t-produits" className="carte-titre-icone"><Icone nom="tendance" /> Ce qui rapporte le plus</h2>
            <p>Les 90 derniers jours, commandes livrées.</p>
          </div></div>
          {m.produits.length ? (
            <ol className="mg-produits">
              {m.produits.map((p) => (
                <li key={p.produit_id}>
                  {dirige ? <Link href={`/gestion/${slug}/produits/${p.produit_id}`}>{p.produit}</Link> : <span>{p.produit}</span>}
                  <span className="discret tabular-nums">{p.pieces} vendue{p.pieces > 1 ? "s" : ""} · {libelleTaux(tauxMarge(p.base, p.base - p.marge))}{p.sans_tva && !horsTva ? " sur TTC" : ""}</span>
                  <b className="tabular-nums"><Prix millimes={p.marge} /></b>
                </li>
              ))}
            </ol>
          ) : <p className="discret">Aucune vente livrée au prix d&apos;achat connu ces 90 derniers jours.</p>}
        </section>
        {horsTva ? (
          <p className="aide">Votre boutique ne s&apos;occupe pas de TVA : la marge est ce que vous vendez, moins ce que vous avez payé.{dirige ? <> Si cela change, <Link className="lien" href={lienReglages(slug, "tva")}>indiquez son taux</Link>.</> : null}</p>
        ) : null}
      </div>
    </>
  );
}
