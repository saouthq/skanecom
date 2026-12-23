import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { EnvoiAuChangement } from "@/components/console/EnvoiAuChangement";
import { Icone } from "@/components/console/Icone";
import { Pagination } from "@/components/console/Pagination";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { quand } from "@/lib/gestion/libelles";
import { NavStock } from "@/components/console/NavStock";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { MOTIFS, lieuxActifs, type JournalStock } from "@/lib/gestion/stock";
import { articleDuCodeBarres } from "@/lib/gestion/codes";
import { ScanDansChamp } from "@/components/console/ScanDansChamp";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Journal du stock" };

const PAR_PAGE = 100;

const PERIODES: [string, string][] = [["7", "7 jours"], ["30", "30 jours"], ["90", "3 mois"], ["365", "12 mois"]];

/* ============================================================================
   LE JOURNAL DU STOCK — chaque entrée et chaque sortie, de tout le catalogue :
   ventes, retours, réceptions, inventaires, casse. Filtré par motif, période
   et recherche (produit, référence, n° de commande) ; les entrées et les
   sorties de la période en tête. Cent lignes par page.
   ========================================================================== */
export default async function Journal({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ motif?: string; jours?: string; q?: string; page?: string; decalage?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const motif = r.motif && MOTIFS[r.motif] ? r.motif : "";
  const jours = PERIODES.some(([v]) => v === r.jours) ? r.jours! : "30";
  const q = (r.q ?? "").trim().slice(0, 80);
  // « decalage » : l'adresse d'avant les pages (un lien gardé continue de mener au même endroit).
  const page = Math.max(1, Number.parseInt(r.page ?? "", 10) || Math.floor(Math.max(0, Number(r.decalage) || 0) / PAR_PAGE) + 1);
  const decalage = (page - 1) * PAR_PAGE;
  const sb = await clientSession();
  // Un code-barres scanné : les mouvements de l'article qui le porte.
  const parCode = q ? await articleDuCodeBarres(sb, boutique.boutique_id, q) : null;
  const { data, error } = await sb.rpc("gestion_journal_stock", {
    p_boutique_id: boutique.boutique_id, p_motif: motif || null, p_jours: Number(jours), p_recherche: (parCode?.sku ?? q) || null, p_decalage: decalage,
  });
  if (error) throw new Error(`Journal du stock illisible : ${error.message}`);
  const j = data as JournalStock;
  const pages = Math.max(1, Math.ceil(j.total / PAR_PAGE));
  const lienPage = (n: number) => `?${new URLSearchParams({ ...(motif ? { motif } : {}), jours, ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;
  if (page > pages) redirect(lienPage(pages));

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/stock`}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre="Journal du stock"
        description="Chaque pièce entrée ou sortie, avec sa raison : vente, retour, réception, inventaire, casse."
      />
      <div className="pile">
        <NavStock slug={slug} actif="journal" lieux={await lieuxActifs(sb, boutique.boutique_id)} plusieurs={boutique.plusieurs_lieux} saisie={PEUT_STOCKER.includes(boutique.role)} />
        <form className="carte jr-filtres" method="get" data-envoi-auto>
          <EnvoiAuChangement />
          <label className="champ">
            <span>Motif</span>
            <Liste name="motif" defaultValue={motif}>
              <option value="">Tous</option>
              {Object.entries(MOTIFS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Liste>
          </label>
          <label className="champ">
            <span>Période</span>
            <Liste name="jours" defaultValue={jours}>
              {PERIODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Liste>
          </label>
          <label className="champ jr-recherche">
            <span>Produit, référence ou commande</span>
            <span className="jr-recherche-ligne">
              <input id="jr-q" name="q" type="search" defaultValue={q} placeholder="DCD796, perceuse, DWT-2026-00110…" />
              <ScanDansChamp cible="jr-q" />
            </span>
          </label>
          <button type="submit" className="btn btn-second">Filtrer</button>
        </form>

        <p className="jr-bilan tabular-nums">
          <b>{j.total}</b> mouvement{j.total > 1 ? "s" : ""} · <span className="jr-plus">+{j.entrees} entrée{j.entrees > 1 ? "s" : ""}</span> · <span className="jr-moins">−{j.sorties} sortie{j.sorties > 1 ? "s" : ""}</span>
        </p>

        {j.lignes.length === 0 ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="journal" taille={20} /></span>
            <strong>Aucun mouvement</strong>
            <p>Rien ne correspond à ces filtres sur la période.</p>
          </div>
        ) : (
          <ol className="carte jr-liste">
            {j.lignes.map((m) => (
              <li key={m.id} className={boutique.plusieurs_lieux ? "jr-ligne jr-ligne-lieu" : "jr-ligne"}>
                <span className="jr-delta tabular-nums" data-sens={m.delta > 0 ? "plus" : "moins"}>{m.delta > 0 ? "+" : "−"}{Math.abs(m.delta)}</span>
                <span className="jr-quoi">
                  <span>
                    <b>{MOTIFS[m.motif] ?? m.motif}</b>
                    {m.commande ? <> · <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(m.commande)}`}>{m.commande}</Link></> : null}
                    {/* Le commentaire, s'il dit autre chose que le motif et le numéro de commande déjà affichés. */}
                    {m.commentaire && m.commentaire !== MOTIFS[m.motif] && !(m.commande && m.commentaire.includes(m.commande)) ? <span className="discret"> · {m.commentaire}</span> : null}
                  </span>
                  <span className="discret">
                    <Link href={`/gestion/${slug}/produits/${m.produit_id}`}>{m.nom}{m.libelle ? ` · ${m.libelle}` : ""}</Link>
                    {m.sku ? ` · ${m.sku}` : ""} · reste {m.stock_apres}
                  </span>
                </span>
                {/* Plusieurs lieux : le sien a sa colonne (un transfert en a deux lignes, une par lieu). */}
                {boutique.plusieurs_lieux ? <span className="jr-lieu">{m.lieu ? <><Icone nom="lieu" taille={13} /> {m.lieu}</> : null}</span> : null}
                <span className="jr-quand discret">{quand(m.created_at)}{m.lieu && !boutique.plusieurs_lieux ? <><br />{m.lieu}</> : null}{m.auteur ? <><br />{nomDe(m.auteur)}</> : null}</span>
              </li>
            ))}
          </ol>
        )}
        <Pagination page={page} pages={pages} total={j.total} parPage={PAR_PAGE} lien={lienPage} unite={["mouvement", "mouvements"]} />
      </div>
    </>
  );
}
