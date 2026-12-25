import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { adresseGestion } from "@/lib/console/portes";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { enCoursDit, prevueDite, type Depart, type EnCours } from "@/lib/console/depart";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { courrielFermetureAnnulee, courrielFermeturePrevue } from "@/lib/courriels/plateforme";
import { jourValide } from "@/lib/console/journal";
import { origineLocale } from "@/lib/origine";

/* « Le 28 février au soir » (…_fermer_a_une_date ; alpha, console N116) : la date se note, se change et s'annule ici ;
   la tâche de l'heure ferme, une fois ce jour passé. Le super-administrateur seul (la base le redit). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/depart`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const service = clientService(ip);
    const lien = `${adresseGestion() ?? origineLocale(req) ?? ""}/gestion/${slug}`;
    if (formulaire.get("geste") === "annuler") {
      const { data: avant } = await service.rpc("console_depart", { p_acteur: user.id, p_boutique_id: b.id });
      const { data, error } = await service.rpc("console_annuler_fermeture", { p_acteur: user.id, p_boutique_id: b.id });
      if (error) return versAvecErreur(page, messageBase(error));
      if (!data) return versAvecErreur(page, "Aucune fermeture n'était notée.");
      const d = avant as Depart | null;
      const ecrit = d?.prevue?.prevenir && !b.demonstration ? await ecrireAuxProprietaires(d.courriels, (k) => courrielFermetureAnnulee({ nom: b.nom, lien }, k)) : null;
      return vers(`${page}?${new URLSearchParams({ ok: `C'est annulé : ${b.nom} reste ouverte. ${ecrit?.phrase ?? ""}`.trim() })}`);
    }
    const le = String(formulaire.get("le") ?? ""), mot = String(formulaire.get("message") ?? "").slice(0, 600);
    const prevenir = formulaire.get("prevenir") === "1" && !b.demonstration;
    if (!jourValide(le)) return versAvecErreur(page, "Choisissez son dernier jour.", { mot });
    const { data, error } = await service.rpc("console_prevoir_fermeture", { p_acteur: user.id, p_boutique_id: b.id, p_le: le, p_message: mot, p_prevenir: prevenir });
    if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error), { le, mot });
    const f = data as { le: string; message: string | null; courriels: string[]; en_cours: EnCours };
    const ecrit = prevenir ? await ecrireAuxProprietaires(f.courriels, (k) => courrielFermeturePrevue({ nom: b.nom, le: f.le, message: f.message, enCours: f.en_cours, lien }, k)) : null;
    return vers(`${page}?${new URLSearchParams({ ok: `${prevueDite(f.le, enCoursDit(f.en_cours))} ${ecrit?.phrase ?? ""}`.trim() })}`);
  });
}
