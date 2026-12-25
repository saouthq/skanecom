import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { jourValide } from "@/lib/console/journal";

/* « Il dit avoir payé » (alpha, console N123) : le jour, le moyen, la référence. La relance s'arrête ; la facture reste due
   jusqu'au règlement saisi dans SkanFact. `annuler` : finalement, il n'a pas payé, et elle se réclame de nouveau. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const champ = (nom: string, n: number) => String(formulaire.get(nom) ?? "").trim().slice(0, n);
    const numero = champ("numero", 60), annuler = champ("annuler", 1) === "1", le = jourValide(champ("le", 10));
    if (!annuler && !le) return versAvecErreur(page, "Choisissez le jour où il dit avoir payé, aujourd'hui au plus tard.");
    const { error } = await clientService(ip).rpc("console_facture_dite_payee", {
      p_acteur: user.id, p_boutique_id: b.id, p_numero: numero, p_le: annuler ? null : le, p_moyen: champ("moyen", 20) || null, p_reference: champ("reference", 200),
    });
    if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error));
    return vers(`${page}?${new URLSearchParams({ ok: annuler ? `${numero} est de nouveau à réclamer.`
      : `C'est noté : ${numero} ne se relance plus. Vérifiez votre relevé, puis saisissez le règlement dans SkanFact.` })}`);
  });
}
