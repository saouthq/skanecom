import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { adresseGestion } from "@/lib/console/portes";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { courrielConsigne } from "@/lib/courriels/plateforme";
import { jourEntier } from "@/lib/console/depart";
import { jourValide } from "@/lib/console/journal";
import type { Consigne } from "@/lib/console/relance";
import { origineLocale } from "@/lib/origine";

/* « Ne la payez pas », « on la repousse » (alpha, mourad N066) : dit au téléphone, écrit chez le commerçant. La facture
   ne change pas dans SkanFact : c'est là que se fait l'avoir. Le super-administrateur seul (la base le redit). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const numero = String(formulaire.get("numero") ?? "").slice(0, 60), genre = String(formulaire.get("genre") ?? "");
    const mot = String(formulaire.get("mot") ?? "").trim(), jour = String(formulaire.get("echeance") ?? "");
    const echeance = genre === "repoussee" ? jourValide(jour) : null;
    const { data, error } = await clientService(ip).rpc("console_consigne_facture", {
      p_acteur: user.id, p_boutique_id: b.id, p_numero: numero, p_genre: genre, p_echeance: echeance, p_mot: mot,
    });
    if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error));
    const r = data as { courriels: string[]; reste: string; devise: string | null };
    const consigne = genre ? { genre: genre as Consigne["genre"], mot: mot || null } : null;
    const lien = `${adresseGestion() ?? origineLocale(req) ?? ""}/gestion/${slug}/abonnement`;
    const ecrit = formulaire.get("ecrire") === "1"
      ? await ecrireAuxProprietaires(r.courriels, (k) => courrielConsigne({ nom: b.nom, numero, reste: r.reste, devise: r.devise, consigne, echeance, lien }, k)) : null;
    const fait = genre === "ne_pas_payer" ? `${numero} : le commerçant lit « Ne la payez pas ». Pensez à l'avoir, dans SkanFact.`
      : genre === "repoussee" ? `${numero} est repoussée au ${jourEntier(echeance!)}.` : `${numero} est à payer, comme prévu.`;
    return vers(`${page}?${new URLSearchParams({ ok: `${fait} ${ecrit?.phrase ?? ""}`.trim() })}`);
  });
}
