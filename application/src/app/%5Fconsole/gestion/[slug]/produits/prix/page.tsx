import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Confirmation } from "@/components/console/Confirmation";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Prix en série" };

/* ============================================================================
   PRIX EN SÉRIE — « le fournisseur augmente toute la marque de 6 % » : une
   marque, un rayon ou une recherche, un pourcentage, un arrondi ; l'aperçu
   d'abord (rien ne change), puis « Appliquer ». Chaque prix changé reste
   dans l'historique de sa déclinaison (onglet Prix de la fiche).
   Revue de Luna (doc. 3, C1, C2) : le dernier changement s'annule pendant
   24 heures, depuis cette page ; les prix pro suivent si on le demande (la
   case dit combien en ont un), et sinon l'écran dit qu'ils ne bougent pas.
   ========================================================================== */

type Ligne = { produit_id: string; produit: string; sku: string; options: Record<string, string>; avant: number; apres: number; barre_efface: boolean; pro_avant: number | null; pro_apres: number | null };
type Apercu = { declinaisons: number; produits: number; avec_prix_pro: number; total_avant: number; total_apres: number; lignes: Ligne[] };
type Serie = { id: string; motif: string; declinaisons: number; produits: number; avec_pro: boolean; created_at: string };

const DEPUIS = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
function ilYa(iso: string, maintenant: Date): string {
  const min = Math.round((maintenant.getTime() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "à l'instant";
  return min < 60 ? DEPUIS.format(-Math.max(min, 0), "minute") : DEPUIS.format(-Math.round(min / 60), "hour");
}

const ARRONDIS = [
  { cle: "aucun", libelle: "Au millime près" },
  { cle: "dinar", libelle: "Au dinar (105,000)" },
  { cle: "demi", libelle: "Au demi-dinar (104,500)" },
  { cle: "neuf", libelle: "En ,900 au-dessus (104,900)" },
] as const;

/** « +6 », « 6 », « -10 », « 2,5 % » → un nombre ; null si illisible. */
function pourcentLu(brut: string | undefined): number | null {
  const t = (brut ?? "").replace(/\s|%/g, "").replace(",", ".");
  if (!/^[+-]?\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n === 0 || n < -90 || n > 300 ? null : n;
}

export default async function PrixEnSerie({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ marque?: string; rayon?: string; q?: string; produits?: string; pourcent?: string; arrondi?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=prix`);
  const sb = await clientSession();
  const maintenant = new Date();
  const [{ data: cats }, { data: mq }, { data: series }, { data: pro }] = await Promise.all([
    sb.from("categories").select("id, slug, nom_fr, parent_id").eq("boutique_id", boutique.boutique_id).order("position"),
    sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(2000),
    // Le dernier changement encore annulable (24 heures).
    sb.from("prix_series").select("id, motif, declinaisons, produits, avec_pro, created_at").eq("boutique_id", boutique.boutique_id)
      .is("annulee_le", null).gt("created_at", new Date(maintenant.getTime() - 24 * 3600 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(1),
    sb.rpc("gestion_pro_etat", { p_boutique_id: boutique.boutique_id }),
  ]);
  const derniere = ((series ?? []) as Serie[])[0] ?? null;
  const categories = (cats ?? []) as { id: string; slug: string; nom_fr: string | null; parent_id: string | null }[];
  const marques = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const nomDe = (c: { nom_fr: string | null; parent_id: string | null }) => {
    const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
    return parent ? `${parent.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? "");
  };

  // Des produits cochés dans le catalogue (geste groupé « Changer les prix ») : ceux-là seulement.
  const choisis = (v.produits ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  const marque = choisis.length ? "" : (v.marque ?? "").trim().slice(0, 80);
  const rayon = choisis.length ? null : categories.find((c) => c.slug === v.rayon) ?? null;
  const q = choisis.length ? "" : (v.q ?? "").trim().slice(0, 60);
  const arrondi = ARRONDIS.find((a) => a.cle === v.arrondi)?.cle ?? "aucun";
  const pourcent = pourcentLu(v.pourcent);
  const demande = v.pourcent !== undefined && v.pourcent !== "";

  let apercu: Apercu | null = null;
  let erreur = v.erreur ?? (demande && pourcent === null ? "Pourcentage illisible : écrivez par exemple +6 ou -10 (de -90 à +300)." : null);
  if (pourcent !== null) {
    const { data, error } = await sb.rpc("gestion_prix_en_serie", {
      p_boutique_id: boutique.boutique_id, p_marque: marque || null, p_categorie_id: rayon?.id ?? null,
      p_recherche: q || null, p_produits: choisis.length ? choisis : null, p_pourcent: pourcent, p_arrondi: arrondi, p_appliquer: false, p_avec_pro: true,
    });
    if (error) erreur = error.message;
    else apercu = data as Apercu;
  }
  const cible = choisis.length ? `les ${choisis.length} produit${choisis.length > 1 ? "s" : ""} choisi${choisis.length > 1 ? "s" : ""}` : [marque ? `la marque ${marque}` : null, rayon ? `le rayon ${nomDe(rayon)}` : null, q ? `« ${q} »` : null].filter(Boolean).join(", ") || "tout le catalogue";
  const signe = (n: number) => `${n > 0 ? "+" : ""}${String(n).replace(".", ",")} %`;

  return (
    <div className="max-w-[52rem]">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Prix en série"
        description="Une hausse ou une baisse en pourcentage sur une marque, un rayon ou une recherche. Rien ne change avant « Appliquer »."
      />

      <div className="pile">
        {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
        {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        {/* « −8 % pour les pros » se cherchait ici, et se fait à côté (alpha, mourad N040). */}
        {(pro as { actif?: boolean } | null)?.actif ? (
          <p className="message">
            <span>Ici, ce sont les prix publics qui changent. Pour poser les prix pro d&apos;un rayon (« −8 % pour les pros »), ou voir les articles qui n&apos;en ont pas : <Link className="lien" href={`/gestion/${slug}/produits/saisie?manque=pro`}>Saisie en série</Link>.</span>
          </p>
        ) : null}

        {derniere ? (
          <section className="carte ps-derniere" aria-label="Le dernier changement de prix">
            <span className="ps-derniere-texte">
              <b>{derniere.motif}</b>
              <span className="discret">
                {derniere.declinaisons} version{derniere.declinaisons > 1 ? "s" : ""} de {derniere.produits} produit{derniere.produits > 1 ? "s" : ""}
                {derniere.avec_pro ? ", prix pro compris" : ""} · {ilYa(derniere.created_at, maintenant)} · annulable pendant 24 heures
              </span>
            </span>
            <Confirmation
              id="annuler-serie"
              declencheur={<><Icone nom="defaire" taille={14} /> Annuler ce changement</>}
              titre="Annuler ce changement de prix ?"
              texte={<>Chaque version revient à son prix d&apos;avant{derniere.avec_pro ? ", prix pro compris" : ""}. Un prix retouché depuis à la main reste tel quel. L&apos;historique de chaque fiche garde les deux.</>}
              action={`/gestion/${slug}/produits/prix/annuler`}
              champs={{ serie: derniere.id }}
              bouton="Oui, revenir aux anciens prix"
            />
          </section>
        ) : null}

        <form method="get" className="carte formulaire ps-choix" aria-label="Quels prix, et de combien">
          {choisis.length ? (
            <div className="ps-choisis">
              <input type="hidden" name="produits" value={choisis.join(",")} />
              <span><Icone nom="coche" taille={16} /><span><b>{choisis.length} produit{choisis.length > 1 ? "s" : ""}</b> choisi{choisis.length > 1 ? "s" : ""} dans le catalogue</span></span>
              <Link href={`/gestion/${slug}/produits/prix`} className="btn-lien">Choisir plutôt par marque ou rayon</Link>
            </div>
          ) : (<>
          <div className="deux-colonnes">
            <div className="champ">
              <label htmlFor="ps-marque">Marque</label>
              <Liste id="ps-marque" name="marque" defaultValue={marque}>
                <option value="">Toutes les marques</option>
                {marques.map((m) => <option key={m} value={m}>{m}</option>)}
              </Liste>
            </div>
            <div className="champ">
              <label htmlFor="ps-rayon">Rayon <span className="facultatif">sous-rayons compris</span></label>
              <Liste id="ps-rayon" name="rayon" defaultValue={rayon?.slug ?? ""}>
                <option value="">Tous les rayons</option>
                {categories.map((c) => <option key={c.id} value={c.slug}>{nomDe(c)}</option>)}
              </Liste>
            </div>
          </div>
          <div className="champ">
            <label htmlFor="ps-q">Nom ou référence contient <span className="facultatif">(facultatif)</span></label>
            <input id="ps-q" name="q" type="search" defaultValue={q} maxLength={60} placeholder="18V, XR, DCD…" autoComplete="off" />
          </div>
          </>)}
          <div className="deux-colonnes">
            <div className="champ">
              <label htmlFor="ps-pourcent">Variation</label>
              <span className="ps-pourcent">
                <input id="ps-pourcent" name="pourcent" required inputMode="decimal" defaultValue={v.pourcent ?? ""} placeholder="+6 ou -10" maxLength={7} autoComplete="off" />
                <span aria-hidden="true">%</span>
              </span>
            </div>
            <div className="champ">
              <label htmlFor="ps-arrondi">Arrondi</label>
              <Liste id="ps-arrondi" name="arrondi" defaultValue={arrondi}>
                {ARRONDIS.map((a) => <option key={a.cle} value={a.cle}>{a.libelle}</option>)}
              </Liste>
            </div>
          </div>
          <div className="carte-pied">
            <span className="aide">L&apos;aperçu ne change aucun prix.</span>
            <button type="submit" className="btn btn-second"><Icone nom="apercu" taille={16} /> Voir l&apos;aperçu</button>
          </div>
        </form>

        {apercu && pourcent !== null ? (
          <section className="carte ps-apercu" aria-labelledby="ps-titre" data-declinaisons={apercu.declinaisons}>
            <header className="ps-tete">
              <h2 id="ps-titre">{signe(pourcent)} sur {cible}</h2>
              {apercu.declinaisons ? (
                <p className="discret">
                  {apercu.declinaisons} version{apercu.declinaisons > 1 ? "s" : ""} de {apercu.produits} produit{apercu.produits > 1 ? "s" : ""}
                  {apercu.lignes.some((l) => l.barre_efface) ? " · les prix barrés dépassés par le nouveau prix s'effacent" : ""}
                </p>
              ) : <p className="discret">Aucun produit ne correspond : changez la marque, le rayon ou la recherche.</p>}
            </header>
            {apercu.declinaisons ? (
              <>
                <ul className="ps-lignes" role="list">
                  {apercu.lignes.map((l) => (
                    <li key={l.sku}>
                      <span className="ps-quoi">
                        <Link href={`/gestion/${slug}/produits/${l.produit_id}`}>{l.produit}</Link>
                        <span className="discret ps-sku">{l.sku}{Object.values(l.options ?? {}).length ? ` · ${Object.values(l.options).join(" · ")}` : ""}</span>
                      </span>
                      <span className="ps-prix tabular-nums">
                        <s className="discret"><Prix millimes={l.avant} /></s>
                        <span aria-hidden="true" className="ps-fleche">→</span>
                        <b><Prix millimes={l.apres} /></b>
                        {l.barre_efface ? <span className="ui-etat ui-etat-ambre">prix barré retiré</span> : null}
                        {l.pro_avant !== null && l.pro_apres !== null ? (
                          <span className="ps-pro discret">pro <Prix millimes={l.pro_avant} /> → <Prix millimes={l.pro_apres} /> si coché</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
                {apercu.declinaisons > apercu.lignes.length ? (
                  <p className="discret">… et {apercu.declinaisons - apercu.lignes.length} autre{apercu.declinaisons - apercu.lignes.length > 1 ? "s" : ""} version{apercu.declinaisons - apercu.lignes.length > 1 ? "s" : ""}.</p>
                ) : null}
                <form method="post" action={`/gestion/${slug}/produits/prix/appliquer`} className="carte-pied ps-appliquer">
                  <input type="hidden" name="marque" value={marque} />
                  <input type="hidden" name="rayon" value={rayon?.slug ?? ""} />
                  <input type="hidden" name="q" value={q} />
                  <input type="hidden" name="produits" value={choisis.join(",")} />
                  <input type="hidden" name="pourcent" value={String(pourcent)} />
                  <input type="hidden" name="arrondi" value={arrondi} />
                  {apercu.avec_prix_pro ? (
                    <label className="opt ps-avec-pro">
                      <input type="checkbox" name="pro" value="1" />
                      <span>
                        Changer aussi les prix pro <span className="discret">({apercu.avec_prix_pro} version{apercu.avec_prix_pro > 1 ? "s" : ""} en {apercu.avec_prix_pro > 1 ? "ont" : "a"} un)</span>
                        <span className="aide">Décoché, les prix pro ne bougent pas : l&apos;écart avec le prix public change.</span>
                      </span>
                    </label>
                  ) : null}
                  <span className="aide">Chaque ancien prix reste dans l&apos;historique de sa fiche ; le changement s&apos;annule pendant 24 heures.</span>
                  <button type="submit" className="btn btn-primaire">
                    Appliquer à {apercu.declinaisons} version{apercu.declinaisons > 1 ? "s" : ""}
                  </button>
                </form>
              </>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
