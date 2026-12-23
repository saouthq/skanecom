import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { EnvoiAuChangement } from "@/components/console/EnvoiAuChangement";
import { GrilleSaisie } from "@/components/console/GrilleSaisie";
import { Icone } from "@/components/console/Icone";
import { Liste } from "@/components/console/Liste";
import { Pagination } from "@/components/console/Pagination";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { kilosChamp, MANQUES, montantChamp, PAR_PAGE_GRILLE, type Grille, type LigneGrille } from "@/lib/gestion/grille";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { boutiqueSansTva } from "@/lib/gestion/achats";
import { libelleTva, TAUX_TVA } from "@/lib/tva";

export const metadata: Metadata = { title: "Saisie en série" };

/* ============================================================================
   LA SAISIE EN SÉRIE — prix de vente, prix pro, prix d'achat, poids et TVA de
   toute une liste, à la file, avec un seul « Enregistrer ». Vécu le 23/12 :
   54 prix d'achat demandaient 54 fiches à ouvrir, et rien ne disait quels
   articles n'avaient pas encore leur prix pro. Les onglets le disent ; le
   prix pro de toute une liste se pose aussi d'un coup, en % sous le prix
   public, après son aperçu.
   ========================================================================== */

type Recherche = { q?: string; rayon?: string; marque?: string; manque?: string; page?: string; ok?: string; erreur?: string; remise?: string; arrondi?: string; tous?: string; serie?: string };
type ApercuPro = {
  declinaisons: number; produits: number; laisses: number; sous_achat: number | null; sans_pro: number;
  lignes: { produit_id: string; produit: string; declinaison: string | null; sku: string; prix: number; avant: number | null; apres: number }[];
};

const ARRONDIS = [
  { cle: "aucun", libelle: "Au millime près" }, { cle: "dinar", libelle: "Au dinar (105,000)" },
  { cle: "demi", libelle: "Au demi-dinar (104,500)" }, { cle: "neuf", libelle: "En ,900 au-dessus (104,900)" },
] as const;

const n = (x: number) => x.toLocaleString("fr-FR");
const s = (x: number, un: string, plusieurs = `${un}s`) => `${n(x)} ${x > 1 ? plusieurs : un}`;

export default async function SaisieEnSerie({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Recherche> }) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=grille`);
  const base = `/gestion/${slug}/produits/saisie`;
  const q = (v.q ?? "").trim().slice(0, 60);
  const rayon = /^[a-z0-9-]{1,80}$/.test(v.rayon ?? "") ? v.rayon! : "";
  const marque = (v.marque ?? "").trim().slice(0, 80);
  const manque = MANQUES.find((m) => m.cle === (v.manque ?? "")) ?? MANQUES[0];
  const page = Math.max(1, Number.parseInt(v.page ?? "1", 10) || 1);

  const sb = await clientSession();
  const [{ data, error }, { data: cats }, { data: mq }, horsTva] = await Promise.all([
    sb.rpc("gestion_grille", {
      p_boutique_id: boutique.boutique_id, p_recherche: q || null, p_rayon: rayon || null, p_marque: marque || null, p_manque: manque.cle || null,
      p_limite: PAR_PAGE_GRILLE, p_decalage: (page - 1) * PAR_PAGE_GRILLE,
    }),
    sb.from("categories").select("id, slug, nom_fr, parent_id").eq("boutique_id", boutique.boutique_id).order("position"),
    sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(3000),
    boutiqueSansTva(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Grille illisible : ${error.message}`);
  const g = data as Grille;
  const categories = (cats ?? []) as { id: string; slug: string; nom_fr: string | null; parent_id: string | null }[];
  const nomRayon = (c: (typeof categories)[number]) => { const p = categories.find((x) => x.id === c.parent_id); return p ? `${p.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? ""); };
  const marques = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));

  const vue = { q, rayon, marque };
  const lien = (change: Record<string, string>) => {
    const u = new URLSearchParams(Object.fromEntries(Object.entries({ ...vue, manque: manque.cle, ...change }).filter(([, x]) => x)));
    return u.size ? `${base}?${u}` : base;
  };
  const caches = (sauf: string[] = []) => Object.entries({ ...vue, manque: manque.cle, page: page > 1 ? String(page) : "" }).filter(([k, x]) => x && !sauf.includes(k))
    .map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />);

  // Le prix pro de toute la liste : l'aperçu, quand on l'a demandé.
  const remise = Number((v.remise ?? "").replace(",", ".").replace(/[%\s-]/g, ""));
  const demandee = g.pros && Boolean(v.remise);
  const arrondi = ARRONDIS.find((a) => a.cle === v.arrondi)?.cle ?? "aucun";
  const tousPro = v.tous === "1";
  let pro: ApercuPro | null = null;
  let erreurPro = "";
  if (demandee) {
    const r = await sb.rpc("gestion_prix_pro_en_serie", {
      p_boutique_id: boutique.boutique_id, p_marque: marque || null, p_rayon: rayon || null, p_recherche: q || null,
      p_remise: Number.isFinite(remise) ? remise : null, p_arrondi: arrondi, p_vides: !tousPro, p_appliquer: false,
    });
    if (r.error) erreurPro = `${r.error.message}.`;
    else pro = r.data as ApercuPro;
  }
  const cible = [rayon ? `le rayon ${nomRayon(categories.find((c) => c.slug === rayon) ?? { id: "", slug: "", nom_fr: rayon, parent_id: null })}` : "", marque ? `la marque ${marque}` : "", q ? `« ${q} »` : ""].filter(Boolean).join(", ") || "tout le catalogue";

  const tvaVide = g.tva_defaut === null ? "Aucune" : `Habituelle (${libelleTva(g.tva_defaut)})`;
  const ttc = horsTva ? "" : " TTC", achat = horsTva ? "Prix d'achat" : "Achat HT";
  const colonnes = [`Prix${ttc}`, ...(g.pros ? [`Prix pro${ttc}`] : []), ...(g.achats ? [achat] : []), "Poids (kg)", "TVA"];
  const premiere = (l: LigneGrille, i: number) => i === 0 || g.lignes[i - 1].produit_id !== l.produit_id;
  const caseDe = (l: LigneGrille, i: number, nom: string, libelle: string, valeur: string, indice: string) => (
    <label className="gr-case">
      <span>{libelle}</span>
      <input name={`${nom}.${l.id}`} defaultValue={valeur} inputMode="decimal" autoComplete="off" maxLength={14} placeholder={indice} data-col={nom} data-rang={i} aria-label={`${libelle}, ${l.sku}`} />
    </label>
  );

  return (
    <div className="gr">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Saisie en série"
        description="Les prix, le poids et la TVA de toute une liste, à la file, avec un seul « Enregistrer »."
        actions={<Link href={`/gestion/${slug}/produits/prix?${new URLSearchParams(Object.fromEntries(Object.entries(vue).filter(([, x]) => x)))}`} className="btn btn-second"><Icone nom="etiquette" /> Hausse ou baisse en %</Link>}
      />
      <div className="pile">
        {v.ok ? (
          <p className="message message-succes" role="status">
            {v.ok}{v.serie === "1" ? <> Cela s&apos;annule pendant 24 heures, dans <Link href={`/gestion/${slug}/produits/prix`} className="underline">Prix en série</Link>.</> : null}
          </p>
        ) : null}

        <form method="get" action={base} className="gr-filtres" role="search">
          {manque.cle ? <input type="hidden" name="manque" value={manque.cle} /> : null}
          <label><span>Rayon</span>
            <Liste name="rayon" className="entree" defaultValue={rayon} data-envoi-auto>
              <option value="">Tous les rayons</option>
              {categories.map((c) => <option key={c.id} value={c.slug}>{nomRayon(c)}</option>)}
            </Liste>
          </label>
          {marques.length > 1 ? (
            <label><span>Marque</span>
              <Liste name="marque" className="entree" defaultValue={marque} data-envoi-auto>
                <option value="">Toutes les marques</option>
                {marques.map((m) => <option key={m} value={m}>{m}</option>)}
              </Liste>
            </label>
          ) : null}
          <label className="gr-q"><span>Nom ou référence</span>
            <input name="q" type="search" className="entree" defaultValue={q} maxLength={60} autoComplete="off" />
          </label>
          <button type="submit" className="btn btn-second">Chercher</button>
          <EnvoiAuChangement />
        </form>

        <nav className="onglets" aria-label="Ce qui manque">
          {MANQUES.filter((m) => (m.cle !== "pro" || g.pros) && (m.cle !== "achat" || g.achats) && (m.cle !== "tva" || !horsTva || manque.cle === "tva")).map((m) => (
            <Link key={m.cle} href={lien({ manque: m.cle })} aria-current={m.cle === manque.cle ? "page" : undefined}>
              {/* (la boutique a un taux habituel : un article sans le sien le suit, il ne lui manque rien) */}
              {m.cle === "tva" && g.tva_defaut !== null ? "À la TVA habituelle" : m.libelle} <span className="compte-onglet">{n(g.manques[m.cle || "tous"] ?? 0)}</span>
            </Link>
          ))}
        </nav>

        {g.pros ? (
          <details className="carte carte-pli gr-pro" open={demandee}>
            <summary><span className="carte-titre-icone"><Icone nom="etiquette" taille={16} /> Poser les prix pro d&apos;un coup</span><span className="discret">Tant de % sous le prix public, pour {cible}.</span></summary>
            <form method="get" action={base} className="gr-pro-choix">
              {caches(["page"])}
              <label className="gr-champ"><span>Remise</span>
                <span className="ps-pourcent"><input name="remise" required inputMode="decimal" className="entree" defaultValue={v.remise ?? ""} placeholder="8" maxLength={5} autoComplete="off" /><span aria-hidden="true">%</span></span>
              </label>
              <label className="gr-champ"><span>Arrondi</span>
                <Liste name="arrondi" className="entree" defaultValue={arrondi}>{ARRONDIS.map((a) => <option key={a.cle} value={a.cle}>{a.libelle}</option>)}</Liste>
              </label>
              <label className="gr-champ"><span>Pour</span>
                <Liste name="tous" className="entree" defaultValue={tousPro ? "1" : ""}>
                  <option value="">Ceux qui n&apos;ont pas de prix pro ({n(g.manques.pro ?? 0)})</option>
                  <option value="1">Tous, même ceux qui en ont un</option>
                </Liste>
              </label>
              <button type="submit" className="btn btn-second"><Icone nom="apercu" taille={16} /> Voir l&apos;aperçu</button>
            </form>
            {erreurPro ? <p className="message message-erreur mt-4" role="alert">{erreurPro}</p> : null}
            {pro ? (
              <div className="gr-pro-apercu">
                <p><b>{pro.declinaisons ? `${s(pro.declinaisons, "prix pro", "prix pro")} à poser` : "Rien à poser : ces articles ont déjà ce prix pro, ou un autre."}</b>
                  {pro.laisses ? <span className="discret"> · {s(pro.laisses, "article laissé", "articles laissés")} : l&apos;arrondi rejoint le prix public</span> : null}</p>
                {pro.sous_achat ? <p className="message">{s(pro.sous_achat, "article passerait", "articles passeraient")} sous {pro.sous_achat > 1 ? "leur" : "son"} prix d&apos;achat{horsTva ? "" : " hors taxe"}.</p> : null}
                {pro.declinaisons ? (
                  <>
                    <ul className="ps-lignes" role="list">
                      {pro.lignes.slice(0, 8).map((l) => (
                        <li key={l.sku}>
                          <span className="ps-quoi"><Link href={`/gestion/${slug}/produits/${l.produit_id}`}>{l.produit}</Link><span className="discret ps-sku">{l.sku}{l.declinaison ? ` · ${l.declinaison}` : ""}</span></span>
                          <span className="ps-prix tabular-nums"><span className="discret">public <Prix millimes={l.prix} /></span><span aria-hidden="true" className="ps-fleche">→</span><b>pro <Prix millimes={l.apres} /></b></span>
                        </li>
                      ))}
                    </ul>
                    {pro.declinaisons > 8 ? <p className="discret">… et {n(pro.declinaisons - 8)} autre{pro.declinaisons - 8 > 1 ? "s" : ""}.</p> : null}
                    <form method="post" action={`${base}/pro`} className="imp-pied">
                      {caches(["page"])}
                      <input type="hidden" name="remise" value={String(remise)} /><input type="hidden" name="arrondi" value={arrondi} />{tousPro ? <input type="hidden" name="tous" value="1" /> : null}
                      <button type="submit" className="btn btn-primaire">Poser {s(pro.declinaisons, "prix pro", "prix pro")}</button>
                      <span className="aide">Cela s&apos;annule pendant 24 heures.</span>
                    </form>
                  </>
                ) : null}
              </div>
            ) : null}
          </details>
        ) : null}

        {g.lignes.length === 0 ? (
          <div className="vide"><span className="vide-icone"><Icone nom={manque.cle ? "succes" : "recherche"} taille={20} /></span><strong>{manque.cle ? "Rien ne manque" : "Rien ici"}</strong><p>{manque.vide}</p></div>
        ) : (
          <form id="grille" method="post" action={`${base}/enregistrer`} className="carte gr-form" data-colonnes={colonnes.length}>
            {caches()}
            <div className="gr-tete" aria-hidden="true"><span>Article</span>{colonnes.map((c) => <span key={c}>{c}</span>)}</div>
            <ul role="list">
              {g.lignes.map((l, i) => (
                <li key={l.id} className="gr-ligne">
                  <input type="hidden" name={`a.${l.id}`} value={[l.prix, l.pro ?? "", l.achat ?? "", l.poids ?? "", l.tva ?? "", l.sku].join("|")} />
                  <span className="gr-quoi">
                    <Link href={`/gestion/${slug}/produits/${l.produit_id}`}>{l.produit}</Link>
                    <span className="discret">{l.sku}{l.declinaison ? ` · ${l.declinaison}` : ""}{l.publie ? "" : " · brouillon"}</span>
                  </span>
                  {caseDe(l, i, "prix", `Prix${ttc}`, montantChamp(l.prix), "")}
                  {g.pros ? caseDe(l, i, "pro", `Prix pro${ttc}`, montantChamp(l.pro), "aucun") : null}
                  {g.achats ? caseDe(l, i, "achat", achat, montantChamp(l.achat), "—") : null}
                  {caseDe(l, i, "poids", "Poids (kg)", kilosChamp(l.poids), "—")}
                  <span className="gr-case">
                    {premiere(l, i) ? (
                      <label><span>TVA</span>
                        <Liste name={`tva.${l.id}`} defaultValue={l.tva === null ? "" : String(l.tva)} data-col="tva" data-rang={i} aria-label={`TVA, ${l.produit}`}>
                          <option value="">{tvaVide}</option>
                          {TAUX_TVA.map((x) => <option key={x} value={x}>{libelleTva(x)}</option>)}
                        </Liste>
                      </label>
                    ) : <span className="gr-pareil">comme au-dessus</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="carte-pied gr-pied">
              {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
              <GrilleSaisie formulaire="grille" />
              <button type="submit" className="btn btn-primaire">Enregistrer</button>
            </div>
          </form>
        )}
        <Pagination page={page} pages={Math.max(1, Math.ceil(g.total / PAR_PAGE_GRILLE))} total={g.total} parPage={PAR_PAGE_GRILLE} lien={(p) => lien({ page: p > 1 ? String(p) : "" })} unite={["référence", "références"]} />
        {g.achats && g.pros ? null : (
          <p className="aide">
            {g.achats ? null : <>Les prix d&apos;achat se saisissent ici une fois leur suivi allumé, <Link className="lien" href={lienReglages(slug, "stock")}>dans les réglages</Link>. </>}
            {g.pros ? null : <>Les prix pro paraissent avec le module Comptes professionnels.</>}
          </p>
        )}
      </div>
    </div>
  );
}
