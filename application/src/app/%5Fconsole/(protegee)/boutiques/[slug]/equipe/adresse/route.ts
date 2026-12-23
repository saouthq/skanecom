import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { empreinteJeton, nouveauJeton } from "@/lib/console/adresse";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { contactSkanEcom } from "@/lib/console/joindre";
import { adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { courrielsBranches } from "@/lib/courriels/envoi";
import { courrielAdresseAutorisee, courrielAdresseNouvelle, envoyerDeSkanEcom } from "@/lib/courriels/plateforme";

/* L'ancienne boîte e-mail d'un commerçant est perdue (alpha, console N076) :
   après l'avoir rappelé, un super-administrateur donne l'accord à sa place
   (public.console_adresse_demander). La nouvelle boîte confirme toujours, par
   le lien qu'elle reçoit ; l'ancienne est prévenue, au cas où elle ne serait
   pas perdue du tout. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}/equipe`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const boutique = await boutiqueDe(slug);
    if (!boutique) return versAvecErreur("/", "Cette boutique n'existe pas.");
    if (!courrielsBranches()) {
      return versAvecErreur(retour, "Aucun e-mail ne part encore de la plateforme : la nouvelle adresse ne recevrait pas son lien. Branchez l'envoi d'abord.");
    }
    const origine = adresseGestion() ?? origineLocale(req);
    if (!origine) return versAvecErreur(retour, "L'adresse du backoffice n'est pas réglée : aucun lien ne peut partir.");
    const service = clientService(ip);
    const userId = String(formulaire.get("user_id") ?? "");
    const jeton = nouveauJeton();
    const { data, error } = await service.rpc("console_adresse_demander", {
      p_acteur: user.id, p_user_id: userId, p_boutique_id: boutique.id, p_nouvelle: String(formulaire.get("nouvelle") ?? "").trim().slice(0, 200),
      p_rappelee: formulaire.get("rappelee") === "1", p_empreinte_ancienne: await empreinteJeton(nouveauJeton()), p_empreinte_nouvelle: await empreinteJeton(jeton),
    });
    if (error) return versAvecErreur(retour, ["soi", "rappel", "membre", "adresse"].includes(error.hint ?? "") ? `${error.message}.` : messageBase(error));
    const d = data as { ancienne: string; nouvelle: string };
    const envoi = await envoyerDeSkanEcom(d.nouvelle, courrielAdresseNouvelle(`${origine}/changer-adresse?${new URLSearchParams({ jeton })}`, true));
    if (!envoi.ok) {
      await service.rpc("compte_adresse_annuler", { p_user_id: userId });
      return versAvecErreur(retour, `L'e-mail à ${d.nouvelle} n'est pas parti (${envoi.raison}) : rien n'a changé. Vérifiez l'adresse avec la personne.`);
    }
    await envoyerDeSkanEcom(d.ancienne, courrielAdresseAutorisee(d.nouvelle, await contactSkanEcom()));
    return vers(`${retour}?${new URLSearchParams({
      ok: `Un lien vient de partir à ${d.nouvelle}. Dès que la personne l'ouvre et confirme, son compte passe de ${d.ancienne} à cette adresse, avec le même mot de passe. Le lien vaut 24 heures.`,
    })}`);
  });
}
