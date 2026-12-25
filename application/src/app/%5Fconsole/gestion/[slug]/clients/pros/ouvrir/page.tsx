import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { ChampsSiege } from "@/components/console/ChampsSiege";
import { ChoixClient } from "@/components/console/ChoixClient";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_DECIDER_PRO } from "@/lib/gestion/pro";
import type { ClientTrouve } from "@/lib/gestion/devis";

export const metadata: Metadata = { title: "Ouvrir un compte professionnel" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/* ============================================================================
   OUVRIR UN COMPTE PROFESSIONNEL — à un client que la boutique connaît, sans
   attendre qu'il le demande (alpha, N029) : du fichier, ou une nouvelle fiche.
   Il est prévenu si on a de quoi ; ses prix pro s'affichent dès qu'il se
   connecte avec ce numéro, ou l'adresse donnée ici.
   ?client= : depuis sa fiche.
   ========================================================================== */
export default async function OuvrirComptePro({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; client?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const pros = `/gestion/${slug}/clients/pros`;
  if (!PEUT_DECIDER_PRO.includes(boutique.role)) redirect(pros);
  const sb = await clientSession();
  const [{ data: etat }, { data: verification }] = await Promise.all([
    sb.rpc("gestion_comptes_pro", { p_boutique_id: boutique.boutique_id, p_filtre: "demandes", p_limite: 1, p_decalage: 0 }),
    sb.from("reglages").select("valeur").eq("boutique_id", boutique.boutique_id).eq("cle", "compte.verification").maybeSingle(),
  ]);
  if (!(etat as { actif: boolean } | null)?.actif) notFound();
  let client: ClientTrouve | null = null;
  if (v.client && UUID.test(v.client)) {
    const { data: fiche } = await sb.from("clients").select("telephone").eq("boutique_id", boutique.boutique_id).eq("id", v.client).maybeSingle();
    if (fiche) {
      const { data: trouves } = await sb.rpc("gestion_chercher_client", { p_boutique_id: boutique.boutique_id, p_recherche: fiche.telephone });
      client = ((trouves ?? []) as ClientTrouve[]).find((c) => c.id === v.client) ?? null;
    }
  }
  return (
    <>
      <EnTetePage
        avant={<Link href={pros}><Icone nom="retour" taille={14} /> Comptes professionnels</Link>}
        titre="Ouvrir un compte professionnel"
        description="Pour un artisan ou une entreprise que vous connaissez : pas besoin d'attendre sa demande. Ses prix pro s'affichent dès qu'il se connecte."
      />
      <div className="pile">
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        <form action={`${pros}/ouvrir/action`} method="post" className="carte formulaire pro-ouvrir">
          <ChoixClient url={`/gestion/${slug}/clients/chercher`} initial={client} ouvrePro tousPro verification={typeof verification?.valeur === "string" ? verification.valeur : null} />
          <div className="champ">
            <label htmlFor="metier">Métier <span className="facultatif">facultatif</span></label>
            <input id="metier" name="metier" maxLength={80} autoComplete="off" placeholder="Ex. Plombier" />
          </div>
          <ChampsSiege id="siege" titre="Adresse du siège" facultatif="facultatif" adresse={null} aide="Écrite sur ses factures, à la place de l'adresse de livraison." />
          <div className="carte-pied">
            <Link className="btn btn-second" href={pros}>Annuler</Link>
            <button type="submit" className="btn btn-primaire">Ouvrir le compte</button>
          </div>
        </form>
      </div>
    </>
  );
}
