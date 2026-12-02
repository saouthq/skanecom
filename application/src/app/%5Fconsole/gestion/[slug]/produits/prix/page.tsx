import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";

export const metadata: Metadata = { title: "Prix en série" };

/* ============================================================================
   PRIX EN SÉRIE — « le fournisseur augmente toute la marque de 6 % » : une
   marque, un rayon ou une recherche, un pourcentage, un arrondi ; l'aperçu
   d'abord (rien ne change), puis « Appliquer ». Chaque prix changé reste
   dans l'historique de sa déclinaison (onglet Prix de la fiche).
   ========================================================================== */

type Ligne = { produit_id: string; produit: string; sku: string; options: Record<string, string>; avant: number; apres: number; barre_efface: boolean };
type Apercu = { declinaisons: number; produits: number; total_avant: number; total_apres: number; lignes: Ligne[] };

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
  searchParams: Promise<{ marque?: string; rayon?: string; q?: string; pourcent?: string; arrondi?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=prix`);
  const sb = await clientSession();
  const [{ data: cats }, { data: mq }] = await Promise.all([
    sb.from("categories").select("id, slug, nom_fr, parent_id").eq("boutique_id", boutique.boutique_id).order("position"),
    sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(2000),
  ]);
  const categories = (cats ?? []) as { id: string; slug: string; nom_fr: string | null; parent_id: string | null }[];
  const marques = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const nomDe = (c: { nom_fr: string | null; parent_id: string | null }) => {
    const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
    return parent ? `${parent.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? "");
  };

  const marque = (v.marque ?? "").trim().slice(0, 80);
  const rayon = categories.find((c) => c.slug === v.rayon) ?? null;
  const q = (v.q ?? "").trim().slice(0, 60);
  const arrondi = ARRONDIS.find((a) => a.cle === v.arrondi)?.cle ?? "aucun";
  const pourcent = pourcentLu(v.pourcent);
  const demande = v.pourcent !== undefined && v.pourcent !== "";

  let apercu: Apercu | null = null;
  let erreur = v.erreur ?? (demande && pourcent === null ? "Pourcentage illisible : écrivez par exemple +6 ou -10 (de -90 à +300)." : null);
  if (pourcent !== null) {
    const { data, error } = await sb.rpc("gestion_prix_en_serie", {
      p_boutique_id: boutique.boutique_id, p_marque: marque || null, p_categorie_id: rayon?.id ?? null,
      p_recherche: q || null, p_produits: null, p_pourcent: pourcent, p_arrondi: arrondi, p_appliquer: false,
    });
    if (error) erreur = error.message;
    else apercu = data as Apercu;
  }
  const cible = [marque ? `la marque ${marque}` : null, rayon ? `le rayon ${nomDe(rayon)}` : null, q ? `« ${q} »` : null].filter(Boolean).join(", ") || "tout le catalogue";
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

        <form method="get" className="carte formulaire ps-choix" aria-label="Quels prix, et de combien">
          <div className="deux-colonnes">
            <div className="champ">
              <label htmlFor="ps-marque">Marque</label>
              <select id="ps-marque" name="marque" defaultValue={marque}>
                <option value="">Toutes les marques</option>
                {marques.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="champ">
              <label htmlFor="ps-rayon">Rayon <span className="facultatif">sous-rayons compris</span></label>
              <select id="ps-rayon" name="rayon" defaultValue={rayon?.slug ?? ""}>
                <option value="">Tous les rayons</option>
                {categories.map((c) => <option key={c.id} value={c.slug}>{nomDe(c)}</option>)}
              </select>
            </div>
          </div>
          <div className="champ">
            <label htmlFor="ps-q">Nom ou référence contient <span className="facultatif">(facultatif)</span></label>
            <input id="ps-q" name="q" type="search" defaultValue={q} maxLength={60} placeholder="18V, XR, DCD…" autoComplete="off" />
          </div>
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
              <select id="ps-arrondi" name="arrondi" defaultValue={arrondi}>
                {ARRONDIS.map((a) => <option key={a.cle} value={a.cle}>{a.libelle}</option>)}
              </select>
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
                  {apercu.declinaisons} déclinaison{apercu.declinaisons > 1 ? "s" : ""} de {apercu.produits} produit{apercu.produits > 1 ? "s" : ""}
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
                      </span>
                    </li>
                  ))}
                </ul>
                {apercu.declinaisons > apercu.lignes.length ? (
                  <p className="discret">… et {apercu.declinaisons - apercu.lignes.length} autre{apercu.declinaisons - apercu.lignes.length > 1 ? "s" : ""} déclinaison{apercu.declinaisons - apercu.lignes.length > 1 ? "s" : ""}.</p>
                ) : null}
                <form method="post" action={`/gestion/${slug}/produits/prix/appliquer`} className="carte-pied ps-appliquer">
                  <input type="hidden" name="marque" value={marque} />
                  <input type="hidden" name="rayon" value={rayon?.slug ?? ""} />
                  <input type="hidden" name="q" value={q} />
                  <input type="hidden" name="pourcent" value={String(pourcent)} />
                  <input type="hidden" name="arrondi" value={arrondi} />
                  <span className="aide">Chaque ancien prix reste dans l&apos;historique de sa fiche.</span>
                  <button type="submit" className="btn btn-primaire">
                    Appliquer à {apercu.declinaisons} déclinaison{apercu.declinaisons > 1 ? "s" : ""}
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
