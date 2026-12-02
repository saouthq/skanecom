import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { BonCommande } from "@/components/console/BonCommande";
import { Icone } from "@/components/console/Icone";
import { ScanVersFiche } from "@/components/console/ScanVersFiche";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { formateMontant } from "@/lib/prix";
import { urlFichier } from "@/lib/photos";
import type { TableauStock } from "@/lib/gestion/stock";
import { etatAchats } from "@/lib/gestion/achats";

export const metadata: Metadata = { title: "Stock" };

const JOUR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/* ============================================================================
   LE STOCK, EN UN ÉCRAN — ce que le commerçant demande le lundi matin :
   combien vaut ce que j'ai, qu'est-ce que je commande au fournisseur, qu'est-
   ce qui dort. Les chiffres en tête (chacun mène à sa liste) ; « À commander »
   (ce qui ne tiendra pas trois semaines au rythme des ventes, avec la
   quantité suggérée pour 45 jours, modifiable, et le bon à imprimer, copier
   pour WhatsApp ou exporter) ; « Ce qui dort » (en stock, rien de vendu
   depuis 60 jours, le plus d'argent immobilisé d'abord). Les gestes du stock
   (réception, inventaire, journal) en haut. La base calcule tout
   (…_stock_tableau.sql).
   ========================================================================== */
export default async function Stock({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { boutique } = await exigeMembre(slug);
  const stocke = PEUT_STOCKER.includes(boutique.role);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_stock_tableau", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Stock illisible : ${error.message}`);
  const t = data as TableauStock;
  const achats = await etatAchats(sb, boutique.boutique_id);
  const { data: pm } = await sb.rpc("gestion_promotions_etat", { p_boutique_id: boutique.boutique_id });
  const promotions = Boolean((pm as { actif?: boolean } | null)?.actif);
  const c = t.chiffres;
  const catalogue = `/gestion/${slug}/produits`;

  return (
    <>
      <EnTetePage
        titre="Stock"
        description="Ce que vous avez, ce qu'il faut commander, ce qui ne part pas. Calculé sur les ventes des 60 derniers jours."
        actions={stocke ? (
          <>
            <ScanVersFiche base={catalogue} />
            <Link className="btn btn-second" href={`/gestion/${slug}/stock/journal`}><Icone nom="journal" taille={16} /> Journal</Link>
            <Link className="btn btn-second" href={`/gestion/${slug}/stock/inventaire`}><Icone nom="coche" taille={16} /> Faire un inventaire</Link>
            <Link className="btn btn-primaire" href={`${catalogue}/reception`}><Icone nom="colis" taille={16} /> Réception d&apos;un arrivage</Link>
          </>
        ) : null}
      />
      <div className="pile">
        <section className="tb-chiffres st-chiffres" aria-label="Le stock en un coup d'œil">
          <article className="carte tb-chiffre tb-chiffre-fort">
            <p className="tb-libelle">En stock</p>
            <p className="tb-valeur tabular-nums">{c.pieces.toLocaleString("fr-FR")} <span>pièces</span></p>
            <p className="tb-detail">{formateMontant(c.valeur_millimes)} TND au prix de vente · {c.references} références</p>
            {achats.lisible ? <p className="tb-detail"><Link href={`/gestion/${slug}/marges`}>Sa valeur au prix d&apos;achat, les marges</Link></p> : null}
          </article>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#a-commander" data-alerte={c.a_commander ? "" : undefined}>
            <p className="tb-libelle">À commander</p>
            <p className="tb-valeur tabular-nums">{c.a_commander}</p>
            <p className="tb-detail">{c.a_commander ? "ruptures et ce qui ne tiendra pas trois semaines" : "rien d'urgent"}</p>
          </Link>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#a-commander" data-alerte={c.ruptures ? "" : undefined}>
            <p className="tb-libelle">En rupture</p>
            <p className="tb-valeur tabular-nums">{c.ruptures}</p>
            <p className="tb-detail">{c.ruptures ? "dans « À commander » · " : ""}{c.bas} autre{c.bas > 1 ? "s" : ""} sous le seuil d&apos;alerte</p>
          </Link>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#dormants">
            <p className="tb-libelle">Ce qui dort</p>
            <p className="tb-valeur tabular-nums">{c.dormants}</p>
            <p className="tb-detail">rien de vendu depuis 60 jours</p>
          </Link>
        </section>

        <section className="carte" id="a-commander" aria-labelledby="t-a-commander">
          <div className="carte-tete">
            <div>
              <h2 id="t-a-commander" className="carte-titre-icone"><Icone nom="tendance" /> À commander</h2>
              <p>Les ruptures, et ce qui ne tiendra pas trois semaines au rythme des ventes ou passe sous son seuil d&apos;alerte. La quantité proposée couvre 45 jours ; ajustez-la, puis envoyez le bon au fournisseur. Une rupture qui ne se vend pas part décochée : à vous de voir.</p>
            </div>
          </div>
          {t.a_commander.length === 0 ? (
            <div className="vide">
              <span className="vide-icone"><Icone nom="succes" taille={20} /></span>
              <strong>Rien à commander pour l&apos;instant</strong>
              <p>Au rythme des ventes, tout tient au moins trois semaines.</p>
            </div>
          ) : (
            <BonCommande
              boutique={boutique.nom}
              arrivage={stocke ? `${catalogue}/arrivages/nouveau` : undefined}
              lignes={t.a_commander.map((l) => ({
                ...l,
                vignette: l.photo ? <Image src={urlFichier(l.photo)} alt="" width={44} height={44} /> : null,
                lien: `${catalogue}/${l.produit_id}`,
              }))}
            />
          )}
        </section>

        {t.retours.length ? (
          <section className="carte" id="retours" aria-labelledby="t-retours">
            <div className="carte-tete">
              <div>
                <h2 id="t-retours" className="carte-titre-icone"><Icone nom="refus" /> Colis refusés qui reviennent</h2>
                <p>Leurs pièces ne sont pas encore en stock. Quand le livreur rapporte le colis, « Colis revenu » les remet en vente.</p>
              </div>
            </div>
            <ul className="st-liste" role="list">
              {t.retours.map((r) => (
                <li key={r.numero} className="st-ligne st-retour">
                  <span className="ss-produit">
                    <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(r.numero)}`}>{r.numero}</Link>
                    <span className="discret">{r.client}{r.le ? ` · refusée le ${JOUR.format(new Date(r.le))}` : ""}</span>
                  </span>
                  <span className="st-dort"><b className="tabular-nums">{r.pieces} pièce{r.pieces > 1 ? "s" : ""}</b><span className="discret">à remettre en stock</span></span>
                  <span className="st-valeur tabular-nums">{formateMontant(r.total_millimes)} <span className="discret">TND</span></span>
                  {stocke ? (
                    /* Le colis est là : un geste, sans ouvrir la commande. */
                    <form action={`/gestion/${slug}/commandes/${encodeURIComponent(r.numero)}/action`} method="post" className="st-retour-geste">
                      <input type="hidden" name="action" value="colis-revenu" />
                      <button type="submit" className="btn btn-second btn-petit"><Icone nom="rendre" taille={14} /> Colis revenu</button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="carte" id="dormants" aria-labelledby="t-dormants">
          <div className="carte-tete">
            <div>
              <h2 id="t-dormants" className="carte-titre-icone"><Icone nom="horloge" /> Ce qui dort</h2>
              <p>En stock, rien de vendu depuis 60 jours : le plus d&apos;argent immobilisé d&apos;abord. Une promotion, une mise en avant, ou ne plus en recommander.</p>
            </div>
            {/* Sans le module Promotions, le lien menait à « module fermé ». */}
            {promotions ? <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/promotions`}>Faire une promotion</Link> : null}
          </div>
          {t.dormants.length === 0 ? (
            <p className="discret">Tout se vend : rien ne dort depuis 60 jours.</p>
          ) : (
            <ul className="st-liste" role="list">
              {t.dormants.map((d) => (
                <li key={d.variante_id} className="st-ligne">
                  <span className="ss-vignette" aria-hidden="true">{d.photo ? <Image src={urlFichier(d.photo)} alt="" width={44} height={44} /> : null}</span>
                  <span className="ss-produit">
                    <Link href={`${catalogue}/${d.produit_id}`}>{d.nom}{d.libelle ? ` · ${d.libelle}` : ""}</Link>
                    <span className="discret">{[d.sku, d.rayon].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="st-dort">
                    <b className="tabular-nums">{d.stock} en stock</b>
                    <span className="discret">{d.derniere_vente ? `dernière vente le ${JOUR.format(new Date(d.derniere_vente))}` : "jamais vendu"}</span>
                  </span>
                  <span className="st-valeur tabular-nums">{formateMontant(d.valeur_millimes)} <span className="discret">TND</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
