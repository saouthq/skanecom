import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FeuilleDevis } from "@/components/FeuilleDevis";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { identiteLegale, nomJuridique } from "@/lib/legal";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { imprimeDevis, vendeurDevis, type FicheDevis } from "@/lib/gestion/devis";
import { urlFichier } from "@/lib/photos";

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: `Devis ${(await params).numero}` };
}

/* ============================================================================
   LE DEVIS SUR LE PAPIER — la feuille que le client lit sur son lien, prête à
   imprimer ou à enregistrer en PDF : l'identité de la boutique, la société du
   client et son matricule, HT, TVA par taux et TTC, de quoi signer. Une ligne
   sans prix encore : rien à imprimer, l'écran le dit.
   ========================================================================== */
export default async function ImprimerDevis({ params }: { params: Promise<{ slug: string; numero: string }> }) {
  const { slug, numero } = await params;
  if (!/^DEV-\d{5,}$/.test(numero)) notFound();
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [{ data, error }, cadre, { data: theme }] = await Promise.all([
    sb.rpc("gestion_devis", { p_boutique_id: boutique.boutique_id, p_numero: numero }),
    cadreDeGestion(sb, boutique.boutique_id),
    sb.from("themes").select("logo_chemin, logo_ratio, logo_mode").eq("boutique_id", boutique.boutique_id).maybeSingle(),
  ]);
  if (error?.hint === "role") redirect(`/gestion/${slug}/aujourdhui?reserve=devis`);
  if (error) throw new Error(`Devis illisible : ${error.message}`);
  if (!data || !cadre) notFound();
  const d = data as FicheDevis;
  const fiche = `/gestion/${slug}/devis/${d.numero}`;
  const avant = <Link href={fiche}><Icone nom="retour" taille={14} /> {d.numero}</Link>;
  if (d.lignes.some((l) => l.prix_devis_millimes === null)) {
    return <EnTetePage avant={avant} titre="Pas encore de prix" description="Donnez un prix à chaque ligne et enregistrez : le devis s'imprimera ensuite." />;
  }
  const id = identiteLegale(cadre);
  const ratio = Number(theme?.logo_ratio);
  const logo = typeof theme?.logo_chemin === "string" && theme.logo_chemin
    ? { src: urlFichier(theme.logo_chemin), image: theme.logo_mode === "image", ratio: Number.isFinite(ratio) && ratio >= 0.2 && ratio <= 20 ? ratio : 5 }
    : null;
  return (
    <>
      <div className="fd-ecran">
        <EnTetePage
          avant={avant} titre={`Devis ${d.numero}`}
          description="Dans la boîte d'impression, « Enregistrer en PDF » en fait un fichier à envoyer par WhatsApp."
          actions={<BoutonImprimer libelle="Imprimer le devis" />}
        />
        {!id.matriculeFiscal || !id.adresse ? (
          <p className="message">Votre {[!id.adresse ? "adresse" : null, !id.matriculeFiscal ? "matricule fiscal" : null].filter(Boolean).join(" et votre ")} manque{!id.adresse && !id.matriculeFiscal ? "nt" : ""} sur la feuille. <Link href={lienReglages(slug, "legal")}>Les renseigner</Link></p>
        ) : null}
      </div>
      <FeuilleDevis
        vendeur={vendeurDevis(id, nomJuridique(id), logo)} devis={imprimeDevis(d)}
        signature={d.statut === "demande" || d.statut === "envoye"}
        bandeau={d.statut === "demande" ? "Brouillon, pas encore envoyé" : d.statut === "annule" ? "Annulé" : d.statut === "expire" ? "Expiré" : d.statut === "refuse" ? "Refusé" : null}
      />
    </>
  );
}
