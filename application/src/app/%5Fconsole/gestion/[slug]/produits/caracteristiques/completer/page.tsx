import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { SaisieSerie } from "@/components/console/SaisieSerie";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { urlFichier } from "@/lib/photos";

export const metadata: Metadata = { title: "Compléter une caractéristique" };

type ACompleter = {
  attribut: { id: string; cle: string; label: string; unite: string | null; type: "texte" | "nombre" };
  reste: number;
  produits: { id: string; nom: string; reference: string | null; rayon: string | null; photo: string | null }[];
};

/* ============================================================================
   COMPLÉTER UNE CARACTÉRISTIQUE EN SÉRIE — les produits de ses rayons qui
   n'en ont pas encore de valeur, à la suite, comme un tableur : la photo
   et la référence pour s'y retrouver, une case par produit (Entrée passe au
   suivant), les valeurs déjà tapées ailleurs proposées. Un seul
   « Enregistrer », qui suit au bas de l'écran ; les cases vides restent
   vides. Cent produits par page : enregistrés, les suivants arrivent.
   ========================================================================== */
export default async function Completer({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ a?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const retour = `/gestion/${slug}/produits/caracteristiques`;
  // Les rôles qui ne modifient pas le catalogue (un lien reçu du gérant) : l'avis « réservé », pas un renvoi muet.
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`${retour}?reserve=completer`);
  if (!messages.a) redirect(retour);
  const sb = await clientSession();
  const [{ data, error }, { data: couv }] = await Promise.all([
    sb.rpc("gestion_a_completer", { p_boutique_id: boutique.boutique_id, p_attribut_id: messages.a, p_limite: 100 }),
    sb.rpc("gestion_attributs_couverture", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`Caractéristique illisible : ${error.message}`);
  if (!data) redirect(retour);
  const d = data as ACompleter;
  const a = d.attribut;
  const valeurs = ((couv ?? {}) as Record<string, { valeurs: { valeur: string }[] }>)[a.id]?.valeurs.map((v) => v.valeur) ?? [];

  return (
    <>
      <EnTetePage
        avant={<Link href={retour}><Icone nom="retour" taille={14} /> Caractéristiques</Link>}
        titre={`Compléter « ${a.label} »`}
        description={d.reste
          ? `${d.reste} produit${d.reste > 1 ? "s" : ""} de ses rayons n'en ${d.reste > 1 ? "ont" : "a"} pas encore. Tapez la valeur de chacun ; Entrée passe au suivant, une case vide est laissée pour plus tard.`
          : "Tous les produits de ses rayons en ont une valeur."}
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}{d.reste ? ` Encore ${d.reste}.` : " C'est complet."}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {d.produits.length === 0 ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="succes" taille={20} /></span>
            <strong>« {a.label} » est complète</strong>
            <p>La fiche technique de chaque produit concerné l&apos;affiche ; la vitrine peut filtrer dessus.</p>
            <Link className="btn btn-second" href={retour}>Revenir aux caractéristiques</Link>
          </div>
        ) : (
          <SaisieSerie
            action={`${retour}/action`}
            attribut={a}
            valeurs={valeurs}
            produits={d.produits.map((p) => ({
              ...p,
              vignette: p.photo ? <Image src={urlFichier(p.photo)} alt="" width={44} height={44} /> : null,
              lien: `/gestion/${slug}/produits/${p.id}`,
            }))}
            plus={d.reste > d.produits.length ? d.reste - d.produits.length : 0}
          />
        )}
      </div>
    </>
  );
}
