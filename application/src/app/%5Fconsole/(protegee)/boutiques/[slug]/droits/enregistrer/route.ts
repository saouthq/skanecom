import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { millimes } from "@/lib/console/import";
import { prixDit } from "@/lib/console/formules";
import { jourValide } from "@/lib/console/journal";
import { jourLisible } from "@/lib/console/skanfact";
import { LIBELLES_MODULES } from "@/lib/console/libelles";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { champJusqu, direPrets, type DonneesDroits } from "@/lib/console/droits";

/* Personnaliser la formule d'une boutique : les cases cochées sont ce qui
   lui est ouvert ; « Revenir à la formule » reprend exactement sa formule.
   La base garde seulement les écarts, coupe les modules retirés et trace
   le geste (public.console_personnaliser_formule). */
const prixPhrase = (prix: number, ttc: number | null) => prixDit({ prix, ttc, ttc_fixe: ttc !== null })!.phrase;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}/droits`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const service = clientService(ip);
    const boutiqueId = String(formulaire.get("boutique_id") ?? "");
    const prixBrut = String(formulaire.get("prix") ?? "").trim();
    const prix = prixBrut ? millimes(prixBrut) : null;
    if (prix !== null && Number.isNaN(prix)) return versAvecErreur(retour, "Prix illisible : écrivez par exemple 59,000.");
    const premiere = String(formulaire.get("premiere_le") ?? "").trim();
    if (premiere && !jourValide(premiere)) return versAvecErreur(retour, "La date de la première facture est illisible.");
    let droits = formulaire.getAll("droit").map(String);
    if (formulaire.get("revenir") === "1") {
      const { data } = await service.rpc("console_droits_boutique", { p_acteur: user.id, p_boutique_id: boutiqueId });
      droits = ((data as DonneesDroits | null)?.droits ?? []).filter((x) => x.dans_formule).map((x) => x.code);
    }
    const jusqu: Record<string, string> = {};
    for (const code of droits) {
      const j = String(formulaire.get(champJusqu(code)) ?? "").trim();
      if (j && !jourValide(j)) return versAvecErreur(retour, "Le dernier jour d'un droit prêté est illisible.");
      if (j) jusqu[code] = j;
    }
    const { data, error } = await service.rpc("console_personnaliser_formule", {
      p_acteur: user.id, p_boutique_id: boutiqueId, p_droits: droits, p_prix_millimes: prix,
      p_ttc: formulaire.get("prix_en") === "ttc", p_premiere_le: premiere || null, p_jusqu: jusqu,
    });
    if (error) return versAvecErreur(retour, messageBase(error));
    const r = data as {
      change: boolean; ajoutes: string[]; retires: string[]; modules_coupes: string[]; fonctions_eteintes: string[];
      modules_rallumes: string[]; pretes: { libelle: string; jusqu_au: string }[];
      prix_change?: boolean; prix?: number | null; ttc?: number | null; date_change?: boolean; premiere_le?: string | null;
    };
    if (!r.change) return vers(`${retour}?${new URLSearchParams({ ok: "Rien n'a changé." })}`);
    rafraichirVitrine(slug);
    const phrases = [
      r.ajoutes.length ? `ouvert : ${r.ajoutes.join(", ")}` : null,
      r.pretes.length ? `prêté : ${direPrets(r.pretes, jourLisible)}` : null,
      r.modules_rallumes.length ? `rallumé : ${r.modules_rallumes.map((m) => LIBELLES_MODULES[m] ?? m).join(", ")}` : null,
      r.retires.length ? `retiré : ${r.retires.join(", ")}` : null,
      r.modules_coupes.length ? `module${r.modules_coupes.length > 1 ? "s" : ""} coupé${r.modules_coupes.length > 1 ? "s" : ""} : ${r.modules_coupes.map((m) => LIBELLES_MODULES[m] ?? m).join(", ")}` : null,
      r.fonctions_eteintes.length ? `éteint sur la vitrine : ${r.fonctions_eteintes.join(", ")}` : null,
      r.prix_change ? (r.prix == null ? "son prix : celui de sa formule" : `son prix : ${prixPhrase(r.prix, r.ttc ?? null)}`) : null,
      r.date_change ? (r.premiere_le ? `première facture convenue le ${jourLisible(r.premiere_le)}` : "plus de date convenue pour la première facture") : null,
    ].filter(Boolean).join(" ; ");
    const debut = formulaire.get("revenir") === "1" ? "Revenue à sa formule." : "Formule de la boutique enregistrée.";
    return vers(`${retour}?${new URLSearchParams({ ok: `${debut}${phrases ? ` ${phrases.charAt(0).toUpperCase()}${phrases.slice(1)}.` : ""}` })}`);
  });
}
