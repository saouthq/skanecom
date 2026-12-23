import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { EnvoiAuChangement } from "@/components/console/EnvoiAuChangement";
import { Icone } from "@/components/console/Icone";
import { Pagination } from "@/components/console/Pagination";
import { ScanDansChamp } from "@/components/console/ScanDansChamp";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { formateMontant } from "@/lib/prix";
import { urlFichier } from "@/lib/photos";
import { NavStock } from "@/components/console/NavStock";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { enNombre } from "@/lib/gestion/mots";
import { REGLER } from "@/lib/gestion/roles";
import { FILTRES_ETAT, lieuxActifs, lieuxDe, type EtatStock } from "@/lib/gestion/stock";
import { Liste } from "@/components/console/Liste";
import { PucesLieux } from "@/components/console/PucesLieux";
import { lieuDemande } from "@/lib/gestion/lieux";

export const metadata: Metadata = { title: "Tout le stock" };

const PAR_PAGE = 40;

/* ============================================================================
   TOUT LE STOCK — ce que la boutique A, article par article. Chaque
   déclinaison dans sa case : ce qui est À VENDRE en grand ; dessous, ce qui
   est PROMIS à des commandes pas encore parties (encore sur l'étagère) et ce
   qu'un arrivage annoncé apporte. Une case rouge est en rupture, ambre sous
   son seuil d'alerte, grise hors vente. On cherche par nom, marque, référence
   ou code-barres (douchette et caméra comprises), on filtre par rayon et par
   état. La base calcule tout (…_etat_stock.sql).
   ========================================================================== */
export default async function ToutLeStock({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; rayon?: string; filtre?: string; page?: string; lieu?: string }>;
}) {
  const [{ slug }, r] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const q = (r.q ?? "").trim().slice(0, 80);
  const filtre = FILTRES_ETAT.find((f) => f.cle === r.filtre)?.cle ?? "tout";
  const page = Math.max(1, Number.parseInt(r.page ?? "1", 10) || 1);
  const demande = lieuDemande(r.lieu);
  const sb = await clientSession();
  const { data: categories } = await sb.from("categories").select("id, nom_fr, nom_ar, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position");
  const rayons = (categories ?? []) as { id: string; nom_fr: string | null; nom_ar: string | null; parent_id: string | null }[];
  const rayon = rayons.find((x) => x.id === r.rayon)?.id ?? "";
  const { data, error } = await sb.rpc("gestion_etat_stock", {
    p_boutique_id: boutique.boutique_id, p_recherche: q || null, p_rayon: rayon || null, p_filtre: filtre,
    p_limite: PAR_PAGE, p_decalage: (page - 1) * PAR_PAGE, p_lieu: demande,
  });
  if (error) throw new Error(`Stock illisible : ${error.message}`);
  const e = data as EtatStock;
  // Les totaux d'un seul lieu (le sien, ou celui choisi) ; chaque case dit toujours ce que les autres ont.
  const ici = e.lieu ?? null;
  const choisi = !boutique.lieu_id && ici ? ici.id : "";
  // Plusieurs lieux de stock : chaque case dit où sont ses pièces.
  const lieux = await lieuxDe(sb, boutique.boutique_id);
  const initiale = new Map(lieux.map((l) => [l.id, l.nom] as const));
  const base = `/gestion/${slug}/stock/etat`;
  const adresse = (plus: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(rayon ? { rayon } : {}), ...(filtre !== "tout" ? { filtre } : {}), ...(choisi ? { lieu: choisi } : {}), ...plus });
    for (const [k, v] of [...p.entries()]) if (!v || (k === "filtre" && v === "tout") || (k === "page" && v === "1")) p.delete(k);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const nomRayon = (x: { nom_fr: string | null; nom_ar: string | null }) => x.nom_fr ?? x.nom_ar ?? "Rayon";
  const pl = (n: number, un: string, plusieurs: string) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/stock`}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre={ici && boutique.lieu_id ? `Tout le stock, vu de ${ici.nom}` : "Tout le stock"}
        description="Ce que vous avez, article par article : à vendre, promis à des commandes pas encore parties, attendu d'un arrivage."
        // Seuls ceux qui comptent le stock (comme l'onglet « Inventaire ») : pas un bouton qui mène à un refus.
        actions={PEUT_STOCKER.includes(boutique.role) ? <>
          {REGLER.includes(boutique.role) ? <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/stock`}><Icone nom="calendrier" taille={16} /> À une date passée</Link> : null}
          <Link className="btn btn-second" href={`/gestion/${slug}/stock/inventaire`}><Icone nom="coche" taille={16} /> Faire un inventaire</Link>
        </> : undefined}
      />
      <div className="pile">
        <NavStock slug={slug} actif="etat" lieux={await lieuxActifs(sb, boutique.boutique_id)} plusieurs={boutique.plusieurs_lieux} saisie={PEUT_STOCKER.includes(boutique.role)} />
        <PucesLieux lieux={boutique.lieu_id ? null : lieux.length > 1 ? lieux : null} ici={choisi || null} lien={(l) => adresse({ lieu: l ?? "", page: "1" })} />
        <form className="carte jr-filtres es-filtres" method="get" data-envoi-auto>
          <EnvoiAuChangement />
          {choisi ? <input type="hidden" name="lieu" value={choisi} /> : null}
          {filtre !== "tout" ? <input type="hidden" name="filtre" value={filtre} /> : null}
          <label className="champ jr-recherche">
            <span>Article, marque, référence ou code-barres</span>
            <span className="jr-recherche-ligne">
              <input id="es-q" name="q" type="search" defaultValue={q} placeholder="Nom, référence, code-barres…" autoComplete="off" />
              <ScanDansChamp cible="es-q" />
            </span>
          </label>
          {rayons.length ? (
            <label className="champ">
              <span>Rayon</span>
              <Liste name="rayon" defaultValue={rayon}>
                <option value="">Tous les rayons</option>
                {rayons.filter((x) => !x.parent_id).map((x) => (
                  [<option key={x.id} value={x.id}>{nomRayon(x)}</option>,
                    ...rayons.filter((s) => s.parent_id === x.id).map((s) => <option key={s.id} value={s.id}>— {nomRayon(s)}</option>)]
                ))}
              </Liste>
            </label>
          ) : null}
          <button type="submit" className="btn btn-second">Chercher</button>
        </form>

        <nav className="es-etats" aria-label="Filtrer par état">
          {FILTRES_ETAT.map((f) => (
            <Link key={f.cle} href={adresse({ filtre: f.cle, page: "1" })} className="es-etat" aria-current={f.cle === filtre ? "true" : undefined}>{f.libelle}</Link>
          ))}
        </nav>

        <p className="jr-bilan tabular-nums">
          <b>{pl(e.total, "article", "articles")}</b> · {pl(e.pieces, "pièce à vendre", "pièces à vendre")}{ici ? ` à ${ici.nom}` : ""}
          {e.reserve ? <> · <span className="es-promis">{pl(e.reserve, "promise", "promises")}</span></> : null}
          {e.attendu ? <> · {pl(e.attendu, "attendue", "attendues")}</> : null}
          {" · "}{formateMontant(e.valeur_millimes)} TND au prix de vente
        </p>

        {e.produits.length === 0 ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="colis" taille={20} /></span>
            <strong>Aucun article</strong>
            <p>{q ? `Rien ne correspond à « ${q} ».` : "Rien ne correspond à ce filtre."}</p>
          </div>
        ) : (
          <ol className="carte es-liste" role="list">
            {e.produits.map((p) => {
              const seule = p.variantes.length === 1 && !p.variantes[0].libelle;
              return (
                <li key={p.produit_id} className="es-article">
                  <div className="es-tete">
                    <span className="ss-vignette" aria-hidden="true">{p.photo ? <Image src={urlFichier(p.photo)} alt="" width={44} height={44} /> : null}</span>
                    <span className="ss-produit">
                      <Link href={`/gestion/${slug}/produits/${p.produit_id}#prix`}>{p.nom}</Link>
                      <span className="discret">{[p.marque, p.rayon, p.publie ? null : "hors vitrine"].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="es-total tabular-nums">
                      <b>{enNombre(p.stock)}</b> <span className="discret">{ici ? "ici" : "à vendre"}</span>
                      {p.reserve || p.attendu ? (
                        <span className="discret es-total-detail">
                          {[p.reserve ? `+ ${p.reserve} promise${p.reserve > 1 ? "s" : ""}` : null, p.attendu ? `${p.attendu} attendue${p.attendu > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                      {/* Un article sans version n'a pas de case : ses lieux se disent ici. */}
                      {seule && lieux.length > 1 ? (
                        <span className="discret es-total-detail">{lieux.filter((l) => l.id !== ici?.id && p.variantes[0].lieux?.[l.id]).map((l) => `${l.nom} ${enNombre(p.variantes[0].lieux![l.id])}`).join(" · ") || (ici ? "aucune ailleurs" : "aucune pièce")}</span>
                      ) : null}
                    </span>
                  </div>
                  {seule ? null : (
                    <ul className="es-cases" role="list">
                      {p.variantes.map((v) => {
                        const etat = !v.actif || v.tenu === false ? "hors" : v.stock === 0 ? "rupture" : v.stock <= v.seuil ? "bas" : "ok";
                        return (
                          <li key={v.variante_id} className="es-case" data-etat={etat}
                              title={[v.sku, v.code_barres ? `code-barres ${v.code_barres}` : null, !v.actif ? "hors vente" : null].filter(Boolean).join(" · ")}>
                            <span className="es-case-nom">{v.libelle ?? v.sku}</span>
                            <b className="tabular-nums">{enNombre(v.stock)}</b>
                            {v.reserve ? <span className="es-case-plus es-promis tabular-nums">+{v.reserve} promise{v.reserve > 1 ? "s" : ""}</span> : null}
                            {v.attendu ? <span className="es-case-plus tabular-nums">{v.attendu} attendue{v.attendu > 1 ? "s" : ""}</span> : null}
                            {lieux.length > 1 && v.lieux ? Object.entries(v.lieux).map(([id, n]) => (
                              initiale.has(id) && id !== ici?.id ? <span key={id} className="es-case-lieu tabular-nums">{initiale.get(id)} {enNombre(n)}</span> : null
                            )) : null}
                            <span className="sr-only">{etat === "rupture" ? "en rupture" : etat === "bas" ? "stock bas" : etat === "hors" ? "hors vente" : ""}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <p className="discret es-legende">
          <span className="es-point" data-etat="rupture" /> en rupture <span className="es-point" data-etat="bas" /> sous le seuil d&apos;alerte <span className="es-point" data-etat="hors" /> hors vente
          {" · "}« promise » : vendue, pas encore partie, donc encore sur l&apos;étagère.
        </p>
        <Pagination page={page} pages={Math.max(1, Math.ceil(e.total / PAR_PAGE))} total={e.total} parPage={PAR_PAGE}
                    lien={(n) => adresse({ page: String(n) })} unite={["article", "articles"]} />
      </div>
    </>
  );
}
