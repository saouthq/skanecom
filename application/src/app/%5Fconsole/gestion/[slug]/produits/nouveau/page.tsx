import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { ApercuDeclinaisons } from "@/components/console/ApercuDeclinaisons";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { exemplesProduit } from "@/lib/gestion/exemples";
import { ChampCodeBarres } from "@/components/console/ChampCodeBarres";

export const metadata: Metadata = { title: "Nouveau produit" };

/* Un produit neuf : son nom, son rayon, sa marque, son prix, et ses axes
   (taille, couleur…) avec leurs valeurs : chaque combinaison devient une
   déclinaison. Il naît en brouillon ; son stock de départ et sa première
   photo peuvent venir tout de suite (joué le 30/11 : quatre écrans sinon). */
export default async function NouveauProduit({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string } & Record<string, string | undefined>>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits`);
  const sb = await clientSession();
  const [{ data: cats }, { data: theme }, { data: mq }] = await Promise.all([
    sb.from("categories").select("id, slug, nom_fr, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position"),
    sb.from("themes").select("code").eq("boutique_id", boutique.boutique_id).maybeSingle(),
    sb.from("produits").select("marque").eq("boutique_id", boutique.boutique_id).not("marque", "is", null).limit(1000),
  ]);
  // Les marques déjà au catalogue : proposées, pour ne pas écrire « Dewalt » à côté de « DEWALT ».
  const marques = [...new Set(((mq ?? []) as { marque: string | null }[]).map((m) => (m.marque ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const categories = (cats ?? []) as { id: string; slug: string; nom_fr: string | null; parent_id: string | null }[];
  // Les exemples parlent le métier de la boutique (ses rayons, sinon sa structure), pas celui de Maymar.
  const ex = exemplesProduit(theme?.code, categories.filter((c) => !c.parent_id).map((c) => c.slug));
  const nomDe = (c: { nom_fr: string | null; parent_id: string | null }) => {
    const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
    return parent ? `${parent.nom_fr} › ${c.nom_fr}` : (c.nom_fr ?? "");
  };
  const axes = [0, 1, 2];

  return (
    <div className="max-w-[46rem]">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Nouveau produit"
        description="Il naît en brouillon : vérifiez la fiche, puis mettez-le en vitrine."
      />
      <form action={`/gestion/${slug}/produits/nouveau/creer`} method="post" encType="multipart/form-data" className="carte formulaire">
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        <div className="champ">
          <label htmlFor="nom">Nom du produit</label>
          <input id="nom" name="nom" required maxLength={200} defaultValue={v.nom ?? ""} placeholder={ex.nom} autoFocus />
        </div>
        <div className="deux-colonnes">
          <div className="champ">
            <label htmlFor="categorie">Rayon</label>
            <select id="categorie" name="categorie_id" defaultValue={v.categorie_id ?? ""}>
              <option value="">Sans rayon</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{nomDe(c)}</option>)}
            </select>
          </div>
          <div className="champ">
            <label htmlFor="marque">Marque <span className="facultatif">(facultatif)</span></label>
            <input id="marque" name="marque" maxLength={80} defaultValue={v.marque ?? ""} list={marques.length ? "marques-connues" : undefined} autoComplete="off" />
            {marques.length ? <datalist id="marques-connues">{marques.map((m) => <option key={m} value={m} />)}</datalist> : null}
          </div>
        </div>
        <div className="deux-colonnes">
          <div className="champ">
            <label htmlFor="prix">Prix <span className="facultatif">TND, le même pour chaque déclinaison</span></label>
            <input id="prix" name="prix" required inputMode="decimal" defaultValue={v.prix ?? ""} placeholder="189,000" />
          </div>
          <div className="champ">
            <label htmlFor="stock">Stock de départ <span className="facultatif">pièces, par déclinaison</span></label>
            <input id="stock" name="stock" inputMode="numeric" pattern="[0-9]*" maxLength={5} defaultValue={v.stock ?? ""} placeholder="0" />
          </div>
        </div>

        <fieldset className="choix">
          <legend>Déclinaisons <span className="facultatif">(facultatif)</span></legend>
          <p className="aide">Un axe par ligne, ses valeurs séparées par des virgules. Deux tailles et trois couleurs donnent six déclinaisons.</p>
          {axes.map((i) => (
            <div key={i} className="axe-ligne">
              <div className="champ">
                <label htmlFor={`axe-nom-${i}`} className="sr-only">Axe {i + 1}</label>
                <input id={`axe-nom-${i}`} name={`axe_nom_${i}`} maxLength={40} defaultValue={v[`axe_nom_${i}`] ?? ""}
                  placeholder={ex.axes[i]} />
              </div>
              <div className="champ">
                <label htmlFor={`axe-val-${i}`} className="sr-only">Valeurs de l&apos;axe {i + 1}</label>
                <input id={`axe-val-${i}`} name={`axe_valeurs_${i}`} maxLength={600} defaultValue={v[`axe_valeurs_${i}`] ?? ""}
                  placeholder={ex.valeurs[i]} />
              </div>
            </div>
          ))}
          <ApercuDeclinaisons />
        </fieldset>

        <div className="champ">
          <label htmlFor="photo">Photo principale <span className="facultatif">(facultatif)</span></label>
          <input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="entree-fichier" />
          <p className="aide">JPEG, PNG ou WebP, 10 Mo au plus. Les autres photos s&apos;ajoutent sur la fiche.</p>
        </div>
        <div className="champ">
          <label htmlFor="sku">Référence de base <span className="facultatif">(facultatif)</span></label>
          <input id="sku" name="sku" maxLength={40} defaultValue={v.sku ?? ""} placeholder={ex.sku} />
          <p className="aide">Chaque déclinaison reçoit la sienne : la base, puis trois lettres par valeur ({ex.skuDeclinaison}).</p>
        </div>
        <ChampCodeBarres id="code_barres" defaut={v.code_barres ?? ""} envoyer={false}
          aide="Facultatif. Scannez l'étiquette du fabricant : l'article se retrouvera d'un scan à l'arrivage, à l'inventaire, à la préparation. Avec plusieurs déclinaisons, chacune a le sien : il se scanne sur la fiche." />
        <div className="carte-pied">
          <span className="aide">Tout se modifie ensuite sur la fiche.</span>
          <button type="submit" className="btn btn-primaire">Créer le produit</button>
        </div>
      </form>
    </div>
  );
}
