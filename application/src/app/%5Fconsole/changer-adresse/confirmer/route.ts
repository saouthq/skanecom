import { clientService } from "@/lib/console/service";
import { ipDe, memeOrigine, vers } from "@/lib/console/http";
import { empreinteJeton } from "@/lib/console/adresse";
import { contactSkanEcom } from "@/lib/console/joindre";
import { courrielAdresseChangee, envoyerDeSkanEcom } from "@/lib/courriels/plateforme";

/* Une des deux adresses confirme. À la seconde, GoTrue change l'adresse du
   compte (son mot de passe, sa double authentification et ses accès le
   suivent), la base met la fiche du client à jour et trace, et l'ancienne
   adresse reçoit un dernier mot. GoTrue refuse (l'adresse a été prise entre
   temps) : rien n'a changé, le lien se rejoue. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const jeton = String((await req.formData()).get("jeton") ?? "");
  const ici = (en: Record<string, string> = {}) => vers(`/changer-adresse?${new URLSearchParams({ jeton, ...en })}`);
  const empreinte = await empreinteJeton(jeton);
  if (!empreinte) return ici();
  const service = clientService(ipDe(req));
  const { data, error } = await service.rpc("compte_adresse_confirmer", { p_empreinte: empreinte });
  if (error) return ici();
  const r = data as { id: string; user_id: string; ancienne: string; nouvelle: string; complet: boolean };
  if (!r.complet) return ici();
  const { error: refus } = await service.auth.admin.updateUserById(r.user_id, { email: r.nouvelle, email_confirm: true });
  if (refus) {
    console.error(`changer d'adresse : ${refus.status ?? ""} ${refus.message}`);
    return ici({ echec: "1" });
  }
  const { error: suite } = await service.rpc("compte_adresse_terminer", { p_id: r.id });
  if (suite) console.error(`compte_adresse_terminer : ${suite.message}`);
  await envoyerDeSkanEcom(r.ancienne, courrielAdresseChangee(r.nouvelle, await contactSkanEcom()));
  return ici();
}
