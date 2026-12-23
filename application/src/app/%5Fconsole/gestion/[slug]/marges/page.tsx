import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { etatAchats, libelleTaux, tauxMarge, type Marges } from "@/lib/gestion/achats";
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
  // Allumé, mais pas pour ce rôle : c'est un écran réservé, pas une fonction coupée (alpha, Mourad N046).
  if (achats.actif && !achats.lisible) redirect(`/gestion/${slug}?reserve=marges`);
  // Le suivi des achats coupé : l'écran « fonction coupée » dit où l'allumer (revue de Luna n° 2, G3).
  if (!achats.lisible) notFound();
  const { data, error } = await sb.rpc("gestion_marges", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Marges illisibles : ${error.message}`);
  const m = data as Marges;
  // Les mois avant la première vente livrée ne disent rien : le tableau part de la première.
  const premier = m.mois.findIndex((x) => x.ventes > 0);
  const mois = (premier < 0 ? m.mois.slice(-1) : m.mois.slice(premier)).reverse();
  const courant = m.mois[m.mois.length - 1];
  const precedent = m.mois[m.mois.length - 2];
  const marge = (x: { base: number; cout: number }) => x.base - x.cout;
  const annee = m.mois.reduce((t, x) => ({ base: t.base + x.base, cout: t.cout + x.cout, sansTva: t.sansTva + x.sans_tva }), { base: 0, cout: 0, sansTva: 0 });
  // Une seule vente au taux connu, et la colonne « hors taxe » a quelque chose à dire.
  const enHt = m.mois.some((x) => x.base !== x.ventes_couvertes);
  const couverture = (x: { ventes: number; ventes_couvertes: number }) => (x.ventes > 0 ? Math.round((x.ventes_couvertes / x.ventes) * 100) : 100);

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/tableau`}><Icone nom="retour" taille={14} /> Tableau de bord</Link>}
        titre="Marges"
        description="Ce que rapportent les commandes livrées : leur prix de vente hors taxe moins le prix d'achat HT des articles, au moment de la commande. Frais de livraison et remises à part."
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
            {/* Le DERNIER prix d'achat connu de chaque déclinaison, appliqué à toutes ses pièces (revue de Luna
                n° 2, G7) : le dire, plutôt que de laisser croire à une valeur au centime près. */}
            <p className="discret">au dernier prix d&apos;achat HT connu · <Prix millimes={m.stock.valeur_vente} /> au prix de vente TTC · {m.stock.pieces.toLocaleString("fr-FR")} pièce{m.stock.pieces > 1 ? "s" : ""}</p>
          </section>
        </div>

        {annee.sansTva > 0 || (m.tva_defaut === null && !enHt) ? (
          <p className="message message-attention" role="note" id="mg-tva">
            <span>
              <b>Marge sur prix TTC : indiquez votre TVA.</b> {enHt
                ? `Des articles vendus n'ont pas de taux : leur marge se compte sur le prix TTC, elle est trop belle.`
                : `Sans le taux de vos articles, la marge soustrait un prix d'achat HT d'un prix de vente TTC : elle est trop belle.`}
              {" "}<Link className="lien" href={lienReglages(slug, "tva")}>Choisir le taux de la boutique</Link>, ou celui d&apos;un article sur sa fiche (Prix et stock).
            </span>
          </p>
        ) : null}

        {m.stock.declinaisons_sans_cout > 0 ? (
          <p className="message message-attention" role="note">
            <span>
              {m.stock.declinaisons_sans_cout} version{m.stock.declinaisons_sans_cout > 1 ? "s" : ""} en stock sans prix d&apos;achat HT : ni leur marge ni leur valeur ne sont comptées.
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
                  <th scope="col">Mois</th><th scope="col">Ventes livrées TTC</th>{enHt ? <th scope="col">Hors taxe</th> : null}
                  <th scope="col">Prix d&apos;achat HT</th><th scope="col">Marge</th><th scope="col">Taux</th>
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
                  <Link href={`/gestion/${slug}/produits/${p.produit_id}`}>{p.produit}</Link>
                  <span className="discret tabular-nums">{p.pieces} vendue{p.pieces > 1 ? "s" : ""} · {libelleTaux(tauxMarge(p.base, p.base - p.marge))}{p.sans_tva ? " sur TTC" : ""}</span>
                  <b className="tabular-nums"><Prix millimes={p.marge} /></b>
                </li>
              ))}
            </ol>
          ) : <p className="discret">Aucune vente livrée au prix d&apos;achat connu ces 90 derniers jours.</p>}
        </section>
      </div>
    </>
  );
}
