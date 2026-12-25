import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { BonCommande } from "@/components/console/BonCommande";
import { Icone } from "@/components/console/Icone";
import { ScanVersFiche } from "@/components/console/ScanVersFiche";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { NavStock } from "@/components/console/NavStock";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { formateMontant } from "@/lib/prix";
import { urlFichier } from "@/lib/photos";
import type { TableauStock } from "@/lib/gestion/stock";
import { PucesLieux } from "@/components/console/PucesLieux";
import { lieuDemande } from "@/lib/gestion/lieux";
import { enNombre } from "@/lib/gestion/mots";
import { etatAchats } from "@/lib/gestion/achats";
import { dateFr } from "@/lib/dates";

export const metadata: Metadata = { title: "Stock" };

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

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
export default async function Stock({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ lieu?: string }> }) {
  const [{ slug }, { lieu: demande }] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const stocke = PEUT_STOCKER.includes(boutique.role);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_stock_tableau", { p_boutique_id: boutique.boutique_id, p_lieu: lieuDemande(demande) });
  if (error) throw new Error(`Stock illisible : ${error.message}`);
  const t = data as TableauStock;
  // Un seul lieu : le sien, pour qui ne travaille qu'à un ; celui qu'on choisit, pour les autres (…_un_magasin_a_la_fois).
  const ici = t.lieu ?? null;
  const achats = await etatAchats(sb, boutique.boutique_id);
  // Plusieurs lieux de stock (réglage stock.lieux) : l'entrée « Lieux » paraît.
  const { data: rl } = await sb.rpc("gestion_lieux", { p_boutique_id: boutique.boutique_id });
  const lieuxActifs = Boolean((rl as { actif?: boolean } | null)?.actif);
  const { data: pm } = await sb.rpc("gestion_promotions_etat", { p_boutique_id: boutique.boutique_id });
  const promotions = Boolean((pm as { actif?: boolean } | null)?.actif);
  // D'où vient chaque pièce à commander (son fournisseur, sinon sa marque) : un bon par fournisseur.
  const { data: lusOrigines } = t.a_commander.length && !ici
    ? await sb.rpc("gestion_origine_variantes", { p_boutique_id: boutique.boutique_id })
    : { data: null };
  const origines = (lusOrigines ?? {}) as Record<string, { fournisseur?: string; marque?: string }>;
  const c = t.chiffres;
  const reserve = c.reserve ?? 0;
  const rupturesACommander = c.ruptures_a_commander ?? Math.min(c.ruptures, c.a_commander);
  // Trois raisons d'être là : en rupture, plus de trois semaines de ventes devant soi, ou seulement sous son seuil d'alerte (bêta, Slim S016).
  const bientot = c.bientot ?? Math.max(0, c.a_commander - rupturesACommander);
  const sousSeuil = Math.max(0, c.a_commander - rupturesACommander - bientot);
  const enCommande = c.en_commande ?? 0;
  const horsVente = t.hors_vente ?? [];
  const pl = (n: number, un: string, plusieurs: string) => `${enNombre(n)} ${n > 1 ? plusieurs : un}`;
  // Sous leur seuil, sans rien vendre depuis longtemps : comptées sur Aujourd'hui, pas proposées ici. On le dit (alpha, Mourad N083).
  const sansVente = c.bas_sans_vente ?? 0;
  const phraseSansVente = `${pl(sansVente, "autre référence est", "autres références sont")} sous ${sansVente > 1 ? "leur" : "son"} seuil d'alerte sans vente récente : pas proposée${sansVente > 1 ? "s" : ""}.`;
  const catalogue = `/gestion/${slug}/produits`;

  return (
    <>
      <EnTetePage
        titre={ici && !t.lieux ? `Stock de ${ici.nom}` : "Stock"}
        description={ici ? `Ce que ${ici.nom} a, ce qu'il faut y remettre, ce qui ne part pas. Calculé sur ses ventes des 60 derniers jours.` : "Ce que vous avez, ce qu'il faut commander, ce qui ne part pas. Calculé sur les ventes des 60 derniers jours."}
        actions={stocke ? (
          <>
            <ScanVersFiche base={catalogue} />
            <Link className="btn btn-primaire" href={`${catalogue}/reception`}><Icone nom="colis" taille={16} /> Réception d&apos;un arrivage</Link>
          </>
        ) : null}
      />
      <div className="pile">
        <NavStock slug={slug} actif="apercu" lieux={lieuxActifs} plusieurs={boutique.plusieurs_lieux} saisie={stocke} />
        <PucesLieux lieux={t.lieux} ici={ici?.id ?? null} lien={(l) => `/gestion/${slug}/stock${l ? `?lieu=${l}` : ""}`} />
        <section className="tb-chiffres st-chiffres" aria-label="Le stock en un coup d'œil">
          <Link className="carte tb-chiffre tb-chiffre-fort st-chiffre-lien" href={`/gestion/${slug}/stock/etat${ici && t.lieux ? `?lieu=${ici.id}` : ""}`}>
            <p className="tb-libelle">En stock{ici ? ` à ${ici.nom}` : ""}</p>
            <p className="tb-valeur tabular-nums">{c.pieces.toLocaleString("fr-FR")} <span>pièces</span></p>
            <p className="tb-detail">à vendre · {formateMontant(c.valeur_millimes)} TND au prix de vente · {pl(c.references, "référence", "références")}</p>
            {reserve > 0 ? <p className="tb-detail">+ {pl(reserve, "pièce promise", "pièces promises")} à des commandes pas encore parties : encore sur l&apos;étagère</p> : null}
            <p className="tb-detail st-voir">Voir tout le stock, article par article</p>
          </Link>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#a-commander" data-alerte={c.a_commander ? "" : undefined}>
            <p className="tb-libelle">{ici ? "À réassortir" : "À commander"}</p>
            <p className="tb-valeur tabular-nums">{enNombre(c.a_commander)}</p>
            <p className="tb-detail">
              {c.a_commander
                ? [rupturesACommander ? pl(rupturesACommander, "rupture", "ruptures") : null, bientot ? `${bientot} qui ne tiendr${bientot > 1 ? "ont" : "a"} pas trois semaines` : null, sousSeuil ? `${sousSeuil} sous ${sousSeuil > 1 ? "leur" : "son"} seuil d'alerte` : null].filter(Boolean).join(" + ")
                : "rien d'urgent"}
            </p>
            {enCommande ? <p className="tb-detail">{pl(enCommande, "autre déjà commandée", "autres déjà commandées")} (arrivage annoncé)</p> : null}
          </Link>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#a-commander" data-alerte={c.ruptures ? "" : undefined}>
            <p className="tb-libelle">En rupture</p>
            <p className="tb-valeur tabular-nums">{enNombre(c.ruptures)}</p>
            <p className="tb-detail">{c.ruptures ? `${c.ruptures > 1 ? "références" : "référence"} sans une pièce à vendre${ici ? " ici" : ""}` : "tout est disponible"}</p>
          </Link>
          <Link className="carte tb-chiffre st-chiffre-lien" href="#dormants">
            <p className="tb-libelle">Ce qui dort</p>
            <p className="tb-valeur tabular-nums">{c.trop_tot ? "—" : c.dormants}</p>
            <p className="tb-detail">{c.trop_tot ? "trop tôt pour le dire : aucun article n'a encore 60 jours de stock" : "en stock depuis 60 jours, sans une vente"}</p>
          </Link>
        </section>

        {achats.lisible ? <p className="discret st-marges"><Link className="lien" href={`/gestion/${slug}/marges`}>La valeur du stock au prix d&apos;achat, les marges</Link></p> : null}

        <section className="carte" id="a-commander" aria-labelledby="t-a-commander">
          <div className="carte-tete">
            <div>
              <h2 id="t-a-commander" className="carte-titre-icone"><Icone nom="tendance" /> {ici ? `À réassortir à ${ici.nom}` : "À commander"}</h2>
              <p>{ici ? <>Ce qui manque ici, au rythme de ses ventes. « Ailleurs » : vos autres magasins en ont, faites-les venir avant de commander.</> : <>Les ruptures, ce qui ne tiendra pas trois semaines au rythme des ventes, et ce qui passe sous son seuil d&apos;alerte. Ajustez les quantités, puis envoyez le bon au fournisseur.</>}</p>
              {/* Le détail du calcul, pour qui le veut : replié, la liste commence plus haut (au téléphone surtout). */}
              {ici ? null : <details className="st-calcul">
                <summary>Comment c&apos;est calculé</summary>
                <p>
                  Chaque quantité proposée dit sa raison : 45 jours de ventes, repasser au-dessus du seuil d&apos;alerte, ou servir les clients qui attendent.
                  Ce qui est déjà commandé (un arrivage annoncé) est déduit. Une rupture qui ne se vend pas part décochée : à vous de voir.
                  {sansVente ? ` ${phraseSansVente}` : ""}
                </p>
              </details>}
              {ici && sansVente ? <p>{phraseSansVente} <Link className="lien" href={`/gestion/${slug}/stock/etat?filtre=bas${ici && t.lieux ? `&lieu=${ici.id}` : ""}`}>Les voir</Link></p> : null}
            </div>
          </div>
          {t.a_commander.length === 0 ? (
            <div className="vide">
              <span className="vide-icone"><Icone nom="succes" taille={20} /></span>
              <strong>{ici ? "Rien à réassortir pour l'instant" : "Rien à commander pour l'instant"}</strong>
              <p>Au rythme des ventes, tout tient au moins trois semaines.</p>
            </div>
          ) : ici ? (
            <>
              <ul className="st-liste" role="list">
                {t.a_commander.map((l) => (
                  <li key={l.variante_id} className="st-ligne st-reassort">
                    <span className="ss-vignette" aria-hidden="true">{l.photo ? <Image src={urlFichier(l.photo)} alt="" width={44} height={44} /> : null}</span>
                    <span className="ss-produit">
                      <Link href={`${catalogue}/${l.produit_id}#prix`}><span className="ss-nom">{l.nom}</span>{l.libelle ? <b className="ss-decl">{l.libelle}</b> : null}</Link>
                      <span className="discret">{[l.sku, l.vendus ? `${pl(l.vendus, "vendue", "vendues")} ici en ${l.jours ?? 60} jours` : null].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="st-dort">
                      <b className="tabular-nums">{l.stock > 0 ? `${enNombre(l.stock)} ici` : "Aucune ici"}</b>
                      <span className={l.ailleurs ? "st-ailleurs" : "discret"}>{l.ailleurs ? `${enNombre(l.ailleurs)} ailleurs` : "aucune ailleurs"}</span>
                    </span>
                    <span className="st-valeur tabular-nums">+ {enNombre(l.suggere)} <span className="discret">conseillée{l.suggere > 1 ? "s" : ""}</span></span>
                  </li>
                ))}
              </ul>
              {stocke && !boutique.lieu_id ? <p><Link className="btn btn-second btn-petit" href={`/gestion/${slug}/stock/transfert?vers=${ici.id}`}><Icone nom="echange" taille={14} /> Transférer des pièces à {ici.nom}</Link></p> : null}
            </>
          ) : (
            <BonCommande
              boutique={boutique.nom}
              arrivage={stocke ? `${catalogue}/arrivages/nouveau` : undefined}
              lignes={t.a_commander.map((l) => ({
                ...l,
                ...(origines[l.variante_id] ?? {}),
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
                <h2 id="t-retours" className="carte-titre-icone"><Icone nom="refus" /> Colis qui reviennent</h2>
                <p>Leurs pièces ne sont pas encore en stock. Quand le livreur rapporte le colis, « Colis revenu » les remet en vente.</p>
              </div>
            </div>
            <ul className="st-liste" role="list">
              {t.retours.map((r) => (
                <li key={r.numero} className="st-ligne st-retour">
                  <span className="ss-produit">
                    <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(r.numero)}`}>{r.numero}</Link>
                    <span className="discret">{r.client}{r.le ? ` · ${r.annulee ? "annulée" : "refusée"} le ${JOUR.format(new Date(r.le))}` : ""}</span>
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

        {(t.bloquees ?? []).length ? (
          <section className="carte" id="bloquees" aria-labelledby="t-bloquees">
            <div className="carte-tete">
              <div>
                <h2 id="t-bloquees" className="carte-titre-icone"><Icone nom="horloge" /> Des commandes retiennent du stock</h2>
                <p>Ni confirmées ni annulées depuis plus de trois jours : leurs pièces ne se vendent plus à personne. Rappelez le client, ou annulez pour les remettre en vente.</p>
              </div>
            </div>
            <ul className="st-liste" role="list">
              {(t.bloquees ?? []).map((b) => (
                <li key={b.numero} className="st-ligne st-retour">
                  <span className="ss-produit">
                    <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(b.numero)}`}>{b.numero}</Link>
                    <span className="discret">{b.client} · reçue le {JOUR.format(new Date(b.le))}</span>
                  </span>
                  <span className="st-dort"><b className="tabular-nums">{pl(b.pieces, "pièce retenue", "pièces retenues")}</b></span>
                  <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/commandes/${encodeURIComponent(b.numero)}`}>Ouvrir</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="carte" id="dormants" aria-labelledby="t-dormants">
          <div className="carte-tete">
            <div>
              <h2 id="t-dormants" className="carte-titre-icone"><Icone nom="horloge" /> Ce qui dort</h2>
              <p>En stock depuis plus de 60 jours, sans une vente depuis : le plus d&apos;argent immobilisé d&apos;abord. Une promotion, une mise en avant, ou ne plus en recommander.</p>
            </div>
            {/* Sans le module Promotions, le lien menait à « module fermé ». */}
            {promotions ? <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/promotions`}>Faire une promotion</Link> : null}
          </div>
          {t.dormants.length === 0 ? (
            <p className="discret">{c.trop_tot ? "Trop tôt pour le dire : aucun article n'a encore 60 jours de stock. Revenez dans quelques semaines." : "Tout se vend : rien ne dort depuis 60 jours."}</p>
          ) : (
            <ul className="st-liste" role="list">
              {t.dormants.map((d) => (
                <li key={d.variante_id} className="st-ligne">
                  <span className="ss-vignette" aria-hidden="true">{d.photo ? <Image src={urlFichier(d.photo)} alt="" width={44} height={44} /> : null}</span>
                  <span className="ss-produit">
                    <Link href={`${catalogue}/${d.produit_id}`}><span className="ss-nom">{d.nom}</span>{d.libelle ? <b className="ss-decl">{d.libelle}</b> : null}</Link>
                    <span className="discret">{[d.sku, d.rayon].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="st-dort">
                    <b className="tabular-nums">{enNombre(d.stock)} en stock</b>
                    <span className="discret">{d.derniere_vente ? `dernière vente le ${JOUR.format(new Date(d.derniere_vente))}` : "jamais vendu"}</span>
                  </span>
                  <span className="st-valeur tabular-nums">{formateMontant(d.valeur_millimes)} <span className="discret">TND</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {horsVente.length ? (
          <section className="carte" id="hors-vente" aria-labelledby="t-hors-vente">
            <div className="carte-tete">
              <div>
                <h2 id="t-hors-vente" className="carte-titre-icone"><Icone nom="colis" /> Du stock que la vitrine ne propose pas</h2>
                <p>
                  {pl(c.hors_vente_pieces ?? horsVente.reduce((n, h) => n + h.stock, 0), "pièce", "pièces")} sur {pl(c.hors_vente_references ?? horsVente.length, "référence", "références")} :
                  une version mise hors vente, ou un produit retiré de la vitrine. Elles ne comptent pas dans les chiffres du haut.
                </p>
              </div>
            </div>
            <ul className="st-liste" role="list">
              {horsVente.map((h) => (
                <li key={h.variante_id} className="st-ligne">
                  <span className="ss-vignette" aria-hidden="true">{h.photo ? <Image src={urlFichier(h.photo)} alt="" width={44} height={44} /> : null}</span>
                  <span className="ss-produit">
                    <Link href={`${catalogue}/${h.produit_id}`}><span className="ss-nom">{h.nom}</span>{h.libelle ? <b className="ss-decl">{h.libelle}</b> : null}</Link>
                    <span className="discret">{[h.sku, h.raison === "produit" ? "produit hors vitrine" : "version hors vente"].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="st-dort"><b className="tabular-nums">{h.stock} en stock</b></span>
                  <span className="st-valeur tabular-nums">{formateMontant(h.valeur_millimes)} <span className="discret">TND</span></span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
