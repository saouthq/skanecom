import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { NouveauDevis } from "@/components/console/NouveauDevis";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { PEUT_PREPARER, type CatalogueDevis, type ClientTrouve } from "@/lib/gestion/devis";

export const metadata: Metadata = { title: "Nouveau devis" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/* ============================================================================
   NOUVEAU DEVIS — un artisan appelle, ou envoie sa liste par WhatsApp : le
   client (du fichier, ou créé là), les articles aux prix qui lui reviennent,
   le transport, la validité, un mot. La direction chiffre et envoie ; la
   personne aux appels prépare le brouillon.
   ?client= : depuis la fiche d'un client, déjà choisi.
   ========================================================================== */
export default async function PageNouveauDevis({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; client?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const base = `/gestion/${slug}/devis`;
  if (!PEUT_PREPARER.includes(boutique.role)) redirect(base);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_devis_catalogue", { p_boutique_id: boutique.boutique_id });
  if (error?.hint === "module") notFound();
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  const catalogue = data as CatalogueDevis;

  let client: ClientTrouve | null = null;
  if (recherche.client && UUID.test(recherche.client)) {
    const { data: fiche } = await sb.from("clients").select("telephone").eq("boutique_id", boutique.boutique_id).eq("id", recherche.client).maybeSingle();
    if (fiche) {
      const { data: trouves } = await sb.rpc("gestion_chercher_client", { p_boutique_id: boutique.boutique_id, p_recherche: fiche.telephone });
      client = ((trouves ?? []) as ClientTrouve[]).find((c) => c.id === recherche.client) ?? null;
    }
  }
  const fermee = catalogue.statut === "suspendue" || catalogue.statut === "fermee";

  return (
    <>
      <EnTetePage
        avant={<Link href={base}><Icone nom="retour" taille={14} /> Devis</Link>}
        titre="Nouveau devis"
        description={catalogue.direction
          ? "Pour un client qui appelle ou envoie sa liste : vos prix, votre transport. Il le lit et répond sans créer de compte."
          : "Préparez la liste aux prix proposés : la direction la chiffre et l'envoie."}
      />
      <div className="pile">
        {recherche.erreur ? <p className="message message-erreur" role="alert">{recherche.erreur}</p> : null}
        {fermee ? (
          <div className="vide bo-vide">
            <span className="vide-icone"><Icone nom="alerte" taille={20} /></span>
            <strong>Pas de nouveau devis</strong>
            <p>La boutique est {catalogue.statut === "suspendue" ? "suspendue" : "fermée"} : les devis en cours restent à suivre.</p>
          </div>
        ) : catalogue.produits.length === 0 ? (
          <div className="vide bo-vide">
            <span className="vide-icone"><Icone nom="colis" taille={20} /></span>
            <strong>Rien à chiffrer pour le moment</strong>
            <p>Aucun produit n&apos;est en vente : publiez-en un au catalogue d&apos;abord.</p>
          </div>
        ) : (
          <section className="carte carte-plate dv-carte" aria-label="Le devis">
            <NouveauDevis
              base={base} clients={`/gestion/${slug}/clients/chercher`} catalogue={catalogue} client={client} cle={crypto.randomUUID()}
              aujourdhui={new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date())}
              lienTva={lienReglages(slug, "tva")}
            />
          </section>
        )}
      </div>
    </>
  );
}
