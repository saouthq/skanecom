import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { adresseGestion } from "@/lib/console/portes";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { courrielRelance } from "@/lib/courriels/plateforme";
import { jourEntier } from "@/lib/console/depart";
import { jourValide } from "@/lib/console/journal";
import { jourTunis } from "@/lib/console/libelles";
import { origineLocale } from "@/lib/origine";

/* « Ne la payez pas », « on la repousse » (alpha, mourad N066) : dit au téléphone, écrit chez le commerçant. La facture
   ne change pas dans SkanFact : c'est là que se fait l'avoir. Le super-administrateur seul (la base le redit).

   En deux temps quand un e-mail part (alpha, console N124) : « relire » montre le message sans rien enregistrer,
   « envoyer » enregistre et envoie ce qui a été relu ; « sans » enregistre, et n'écrit à personne. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const champ = (nom: string, n: number) => String(formulaire.get(nom) ?? "").replace(/\r\n/g, "\n").trim().slice(0, n);
    const etape = champ("etape", 10), numero = champ("numero", 60), genre = champ("genre", 20), mot = champ("mot", 400);
    const echeance = genre === "repoussee" ? jourValide(champ("echeance", 10)) : null;
    const ancre = `#suivi-${numero.replace(/[^A-Za-z0-9-]/g, "")}`;
    const choix = { relire: numero, genre, mot, ...(echeance ? { echeance } : {}) };
    // Refusée avant la relecture : la base le ferait après, une fois le message écrit.
    if (genre === "repoussee" && (!echeance || echeance < jourTunis())) return versAvecErreur(page, "Choisissez la nouvelle échéance, à partir d'aujourd'hui.");
    if (etape === "relire") return vers(`${page}?${new URLSearchParams(choix)}${ancre}`);
    const sujet = champ("sujet", 150), texte = champ("texte", 3000);
    if (etape === "envoyer" && (!sujet || texte.length < 20)) return versAvecErreur(`${page}${ancre}`, "Écrivez le sujet et le message avant d'envoyer.", { ...choix, sujet, texte });

    const { data, error } = await clientService(ip).rpc("console_consigne_facture", {
      p_acteur: user.id, p_boutique_id: b.id, p_numero: numero, p_genre: genre, p_echeance: echeance, p_mot: mot,
    });
    if (error) return versAvecErreur(etape === "envoyer" ? `${page}${ancre}` : page, error.hint ? `${error.message}.` : messageBase(error), etape === "envoyer" ? { ...choix, sujet, texte } : {});
    const fait = genre === "ne_pas_payer" ? `${numero} : le commerçant lit « Ne la payez pas ». Pensez à l'avoir, dans SkanFact.`
      : genre === "repoussee" ? `${numero} est repoussée au ${jourEntier(echeance!)}.` : `${numero} est à payer, comme prévu.`;
    if (etape !== "envoyer") return vers(`${page}?${new URLSearchParams({ ok: `${fait} Aucun e-mail n'est parti.` })}`);
    const lien = `${adresseGestion() ?? origineLocale(req) ?? ""}/gestion/${slug}/abonnement`;
    const ecrit = await ecrireAuxProprietaires((data as { courriels: string[] }).courriels, (k) => courrielRelance({ sujet, texte, lien }, k));
    // L'e-mail refusé : la consigne est écrite, et le message relu n'est pas perdu.
    if (ecrit.partis.length === 0) return versAvecErreur(`${page}${ancre}`, `${fait} ${ecrit.phrase}`, { ...choix, sujet, texte, enregistree: "1" });
    return vers(`${page}?${new URLSearchParams({ ok: `${fait} ${ecrit.phrase}` })}`);
  });
}
