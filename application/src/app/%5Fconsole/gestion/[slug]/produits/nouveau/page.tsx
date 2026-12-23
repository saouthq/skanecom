import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { exemplesProduit } from "@/lib/gestion/exemples";
import { ChoixDeclinaisons } from "@/components/console/ChoixDeclinaisons";
import { ChampCodeBarres } from "@/components/console/ChampCodeBarres";
import { ZonePhoto } from "@/components/console/ZonePhoto";
import { StockDepart } from "@/components/console/StockDepart";
import { titreVersions } from "@/lib/gestion/mots";
import { Liste } from "@/components/console/Liste";
import { sansTva, type EtatTva } from "@/lib/gestion/achats";
import { TAUX_TVA, libelleTva } from "@/lib/tva";

export const metadata: Metadata = { title: "Nouveau produit" };

/* Un produit neuf, dans l'ordre où l'on y pense, au téléphone : sa photo (on
   l'a déjà), son nom, son prix, ses tailles et ses couleurs, et combien on en
   a de chaque, et son rayon. Le reste (marque, référence, code-barres) attend sous
   « Plus de détails » : tout se complète sur la fiche. Une commerçante de
   l'alpha trouvait la photo en septième, et des mots d'informaticien (23/12).

   Le formulaire part en place (data-en-place, components/console/Retours.tsx) :
   refusé, il garde tout, la photo comprise, et montre le champ en cause. */
export default async function NouveauProduit({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string } & Record<string, string | undefined>>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=produit`);
  const sb = await clientSession();
  const [{ data: cats }, { data: theme }, { data: mq }, { data: luTva }] = await Promise.all([
    sb.from("categories").select("id, slug, nom_fr, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position"),
    sb.from("themes").select("code").eq("boutique_id", boutique.boutique_id).maybeSingle(),
    sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(1000),
    sb.rpc("gestion_tva_etat", { p_boutique_id: boutique.boutique_id }),
  ]);
  const tvaDefaut = (luTva as EtatTva | null)?.defaut ?? null;
  const horsTva = sansTva(luTva as EtatTva | null);
  // Les marques déjà au catalogue : proposées, pour ne pas écrire « Dewalt » à côté de « DEWALT ».
  const marques = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const enVrac = (cats ?? []) as { id: string; slug: string; nom_fr: string | null; parent_id: string | null }[];
  // Chaque rayon suivi des siens : « Femme », « Femme › Robes », puis « Homme » (rangés par leur seule position, ils se mêlaient).
  const siens = (parent: string | null): typeof enVrac => enVrac.filter((c) => c.parent_id === parent || (parent === null && c.parent_id !== null && !enVrac.some((p) => p.id === c.parent_id)))
    .flatMap((c) => [c, ...siens(c.id)]);
  const categories = siens(null);
  // Les exemples parlent le métier de la boutique (ses rayons, sinon sa structure), pas celui de Maymar.
  const ex = exemplesProduit(theme?.code, categories.filter((c) => !c.parent_id).map((c) => c.slug));
  const nomDe = (c: { nom_fr: string | null; parent_id: string | null }) => {
    const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
    return parent ? `${parent.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? "");
  };
  const axes = [0, 1, 2];
  // Ce qui change déjà d'un article à l'autre dans cette boutique, du plus employé au moins employé.
  const { data: dejaAxes } = await sb.from("produit_options").select("label_fr").eq("boutique_id", boutique.boutique_id).limit(2000);
  const compte = new Map<string, number>();
  for (const o of (dejaAxes ?? []) as { label_fr: string | null }[]) if (o.label_fr) compte.set(o.label_fr, (compte.get(o.label_fr) ?? 0) + 1);
  const axesDeLaBoutique = [...compte.entries()].sort((x, y) => y[1] - x[1]).map(([n]) => n).slice(0, 3);
  const axesProposes = [...axesDeLaBoutique, ...ex.axes.filter((n) => !axesDeLaBoutique.some((x) => x.toLowerCase() === n.toLowerCase()))];
  // Revenu après une erreur (sans script) avec un détail rempli : le pli reste ouvert.
  const detailsRemplis = ["marque", "sku", "code_barres", "poids", "tva"].some((c) => (v[c] ?? "") !== "");
  const stocks = Object.fromEntries(Object.entries(v).filter(([c, x]) => c.startsWith("stock:") && typeof x === "string").map(([c, x]) => [c.slice(6), x as string]));

  return (
    <div className="max-w-[46rem]">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Nouveau produit"
        description="Personne ne le voit tant que vous ne le mettez pas en vitrine : tout de suite, ou plus tard."
      />
      <form action={`/gestion/${slug}/produits/nouveau/creer`} method="post" encType="multipart/form-data" className="carte formulaire np" data-en-place="">
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        <div className="champ">
          <label htmlFor="photo">Sa photo <span className="facultatif">(les autres s&apos;ajoutent ensuite)</span></label>
          <ZonePhoto id="photo" name="photo" />
        </div>
        <div className="champ">
          <label htmlFor="nom">Son nom</label>
          <input id="nom" name="nom" required maxLength={200} defaultValue={v.nom ?? ""} placeholder={ex.nom} />
        </div>
        <div className="champ np-prix">
          <label htmlFor="prix">Son prix <span className="facultatif">en dinars (TND)</span></label>
          <input id="prix" name="prix" required inputMode="decimal" defaultValue={v.prix ?? ""} placeholder="189,000" />
        </div>
        {/* Le rayon avec le nom et le prix : caché plus bas, un article partait en vitrine sans rayon, sans qu'on le dise (alpha, nadia N068). */}
        {categories.length ? (
          <div className="champ np-rayon">
            <label htmlFor="categorie">Dans quel rayon ?</label>
            <Liste id="categorie" name="categorie_id" defaultValue={v.categorie_id ?? ""} aria-describedby="categorie-aide">
              <option value="">Pas encore choisi</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{nomDe(c)}</option>)}
            </Liste>
            <p id="categorie-aide" className="aide">C&apos;est par lui que vos clients trouvent l&apos;article dans le menu.</p>
          </div>
        ) : null}
        <ChoixDeclinaisons
          titre={titreVersions(axesProposes.slice(0, 2))}
          exemples={{ axes: axesProposes, valeurs: [...axesDeLaBoutique.map(() => ""), ...ex.valeurs] }}
          defauts={axes.map((i) => ({ nom: v[`axe_nom_${i}`] ?? "", valeurs: v[`axe_valeurs_${i}`] ?? "" }))}
        />
        <StockDepart defauts={stocks} defaut={v.stock ?? ""} />
        {/* Seize articles à décrire, seize fiches à rouvrir : la description se tape ici, et l'article part en vitrine
            du même geste (bêta, Slim S003). */}
        <div className="champ">
          <label htmlFor="description">Sa description <span className="facultatif">(facultatif)</span></label>
          <textarea id="description" name="description" maxLength={5000} rows={3} defaultValue={v.description ?? ""} placeholder="Matière, dimensions, entretien, garantie…" />
        </div>

        <details className="np-plus" data-reste-ouvert="" open={detailsRemplis}>
          <summary><span><b>Plus de détails</b> <span className="facultatif">marque, référence, code-barres, poids, TVA</span></span><Icone nom="bas" taille={16} /></summary>
          <div className="formulaire">
            <div className="champ">
              <label htmlFor="marque">Marque</label>
              <input id="marque" name="marque" maxLength={80} defaultValue={v.marque ?? ""} list={marques.length ? "marques-connues" : undefined} autoComplete="off" />
              {marques.length ? <datalist id="marques-connues">{marques.map((m) => <option key={m} value={m} />)}</datalist> : null}
            </div>
            <div className="champ">
              <label htmlFor="sku">Votre référence</label>
              <input id="sku" name="sku" maxLength={40} defaultValue={v.sku ?? ""} placeholder={`Vide : on la compose (${ex.sku})`} autoCapitalize="characters" spellCheck={false} aria-describedby="sku-aide" />
              <p id="sku-aide" className="aide">Le petit nom de l&apos;article sur vos étiquettes et vos bons. Vous n&apos;en avez pas ? Laissez vide : chaque version reçoit la sienne ({ex.skuDeclinaison}).</p>
            </div>
            <ChampCodeBarres id="code_barres" defaut={v.code_barres ?? ""} envoyer={false}
              aide="Celui de l'étiquette du fabricant, s'il y en a une : l'article se retrouve ensuite d'un scan. Avec plusieurs tailles ou couleurs, chacune a le sien : il se scanne sur la fiche." />
            <div className="deux-colonnes">
              <div className="champ">
                <label htmlFor="poids">Poids d&apos;une pièce <span className="facultatif">(facultatif)</span></label>
                <span className="var-poids-saisie">
                  <input id="poids" name="poids" inputMode="decimal" maxLength={12} defaultValue={v.poids ?? ""} placeholder="2,5" />
                  <Liste name="poids_unite" className="entree" aria-label="Unité du poids" defaultValue={v.poids_unite === "g" ? "g" : "kg"}>
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                  </Liste>
                </span>
              </div>
              <div className="champ">
                <label htmlFor="tva">TVA {horsTva ? <span className="facultatif">facultatif</span> : <span className="facultatif">les prix de vente sont TTC</span>}</label>
                <Liste id="tva" name="tva" defaultValue={v.tva ?? ""}>
                  <option value="">{tvaDefaut === null ? "Non indiquée" : `Celle de la boutique (${libelleTva(tvaDefaut)})`}</option>
                  {TAUX_TVA.map((x) => <option key={x} value={x}>{libelleTva(x)}</option>)}
                </Liste>
              </div>
            </div>
          </div>
        </details>
        <div className="carte-pied">
          <span className="aide">Tout se change ensuite sur la fiche.</span>
          <span className="np-gestes">
            <button type="submit" className="btn btn-second">Créer le produit</button>
            <button type="submit" name="vitrine" value="1" className="btn btn-primaire">Créer et mettre en vitrine</button>
          </span>
        </div>
      </form>
    </div>
  );
}
