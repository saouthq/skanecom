import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { boutiqueDe, jetonAcces } from "@/lib/console/equipe-serveur";
import { lienBienvenue } from "@/lib/console/equipe";
import { contactSkanEcom } from "@/lib/console/joindre";
import { adresseConsole, adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { courrielsBranches } from "@/lib/courriels/envoi";
import { courrielDoubleAuthCollegue, courrielDoubleAuthReinitialisee, envoyerDeSkanEcom } from "@/lib/courriels/plateforme";

/* Réinitialiser la double authentification d'une personne qui a perdu son
   téléphone (public.console_reinitialiser_double_auth : super-administrateur,
   jamais pour soi, et seulement après l'avoir rappelée soi-même).
   Qui appelle connaît peut-être le mot de passe : la base le rend donc sans
   valeur, et le lien qui en fait choisir un autre part à l'adresse de la
   personne, à elle seule (il ne se montre jamais ici, même quand les liens
   d'invitation s'affichent). Ensuite, une nouvelle application est exigée.
   Les autres propriétaires de ses boutiques sont prévenus.
   Le retour : la page d'où vient le geste, l'équipe SkanEcom ou celle d'une
   boutique. */
const RETOURS = /^\/(?:equipe-plateforme|boutiques\/([a-z0-9-]{1,48})\/equipe)$/;

export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const demande = RETOURS.exec(String(formulaire.get("retour") ?? ""));
    const retour = demande?.[0] ?? "/equipe-plateforme";
    // Sans e-mail, la personne resterait dehors : son mot de passe ne vaudrait plus, et aucun lien ne lui arriverait.
    if (!courrielsBranches()) {
      return versAvecErreur(retour, "Aucun e-mail ne part encore de la plateforme : la personne ne recevrait pas le lien qui lui rend son compte. Branchez l'envoi d'abord.");
    }
    const boutique = demande?.[1] ? await boutiqueDe(demande[1]) : null;
    const { data, error } = await clientService(ip).rpc("console_reinitialiser_double_auth", {
      p_acteur: user.id, p_user_id: String(formulaire.get("user_id") ?? ""), p_boutique_id: boutique?.id ?? null,
      p_rappelee: formulaire.get("rappelee") === "1",
    });
    if (error) return versAvecErreur(retour, ["soi", "rappel", "membre"].includes(error.hint ?? "") ? `${error.message}.` : messageBase(error));
    const { email, prevenir } = data as { email: string; prevenir: string[] };

    const origine = (boutique ? adresseGestion() : adresseConsole()) ?? origineLocale(req);
    const contact = await contactSkanEcom();
    const jeton = origine ? await jetonAcces(ip, email, "recovery") : null;
    const envoi = origine && jeton?.ok
      ? await envoyerDeSkanEcom(email, courrielDoubleAuthReinitialisee(lienBienvenue(origine, jeton.jeton, "recovery", email), contact))
      : { ok: false as const, raison: jeton && !jeton.ok ? jeton.message : "l'adresse du backoffice n'est pas réglée" };
    for (const a of prevenir.slice(0, 5)) await envoyerDeSkanEcom(a, courrielDoubleAuthCollegue(email, contact));

    if (!envoi.ok) {
      return versAvecErreur(retour, `Double authentification de ${email} réinitialisée, mais l'e-mail n'est pas parti (${envoi.raison}). Dites-lui de faire « Mot de passe oublié » sur la page de connexion : le lien arrivera à son adresse.`);
    }
    return vers(`${retour}?${new URLSearchParams({
      ok: `Double authentification de ${email} réinitialisée. Ses appareils sont déconnectés et son ancien mot de passe ne vaut plus : un lien vient de partir à son adresse pour reprendre son compte, et une nouvelle application lui sera demandée avant d'entrer.${prevenir.length ? ` ${prevenir.length > 1 ? "Les autres propriétaires de sa boutique sont prévenus" : "L'autre propriétaire de sa boutique est prévenu"} aussi.` : ""}`,
    })}`);
  });
}
