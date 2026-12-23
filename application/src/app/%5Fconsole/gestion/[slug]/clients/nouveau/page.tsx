import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { exigeMembre } from "@/lib/console/session";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { saisieGardee } from "@/lib/gestion/saisie-gardee";

export const metadata: Metadata = { title: "Nouveau client" };

/* ============================================================================
   UN NOUVEAU CLIENT — rencontré au magasin, au téléphone, sur un salon : sa
   fiche avant sa première commande (son nom ou sa raison sociale, son numéro,
   son e-mail s'il le donne). Un numéro ne sert qu'à un client : s'il est déjà connu, la base le
   dit. Propriétaire, administrateur, confirmation (gestion_enregistrer_client).
   ========================================================================== */
export default async function NouveauClient({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string }>;
}) {
  const [{ slug }, { erreur }] = await Promise.all([params, searchParams]);
  const v = erreur ? await saisieGardee() : {};
  const { boutique } = await exigeMembre(slug);
  const clients = `/gestion/${slug}/clients`;
  if (!PEUT_SAISIR.includes(boutique.role)) redirect(`${clients}?reserve=client`);

  return (
    <>
      <EnTetePage
        avant={<Link href={clients}><Icone nom="retour" taille={14} /> Clients</Link>}
        titre="Nouveau client"
        description={"Sa fiche avant sa première commande : vous le retrouverez par son nom ou son numéro, et «\u00a0Nouvelle commande\u00a0» sera préremplie."}
      />
      <div className="pile">
        {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        <form action={`${clients}/nouveau/action`} method="post" className="carte formulaire cl-nouveau">
          <div className="champ">
            <label htmlFor="nom">Nom <span className="facultatif">ou la raison sociale, plus bas</span></label>
            <input id="nom" name="nom" minLength={2} maxLength={80} defaultValue={v.nom ?? ""} autoComplete="off" autoFocus placeholder="Prénom et nom" />
          </div>
          <div className="champ">
            <label htmlFor="telephone">Téléphone</label>
            <input id="telephone" name="telephone" required inputMode="tel" defaultValue={v.telephone ?? ""} autoComplete="off" placeholder="20 123 456" aria-describedby="telephone-aide" />
            <span className="aide" id="telephone-aide">Huit chiffres. C&apos;est par ce numéro que la boutique le reconnaît à sa prochaine commande.</span>
          </div>
          <div className="champ">
            <label htmlFor="email">E-mail <span className="facultatif">(facultatif)</span></label>
            <input id="email" name="email" type="email" maxLength={254} defaultValue={v.email ?? ""} autoComplete="off" />
          </div>
          <div className="champ">
            <label htmlFor="raison_sociale">Raison sociale <span className="facultatif">(une entreprise)</span></label>
            <input id="raison_sociale" name="raison_sociale" maxLength={120} defaultValue={v.raison_sociale ?? ""} autoComplete="off" placeholder="Ex. Menuiserie du Lac" />
          </div>
          <div className="champ">
            <label htmlFor="matricule">Matricule fiscal <span className="facultatif">(facultatif)</span></label>
            <input id="matricule" name="matricule" maxLength={40} defaultValue={v.matricule ?? ""} autoComplete="off" placeholder="1234567/A/M/000" />
          </div>
          <div className="carte-pied">
            <Link className="btn btn-second" href={clients}>Annuler</Link>
            <button type="submit" className="btn btn-primaire">Créer le client</button>
          </div>
        </form>
      </div>
    </>
  );
}
