import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { adresseGestion } from "@/lib/console/portes";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { MOTIFS_SUSPENSION } from "@/lib/console/libelles";
import { jourEntier, type EnCours } from "@/lib/console/depart";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { courrielFermee, courrielOuverte, courrielRouverte, courrielSuspendue } from "@/lib/courriels/plateforme";
import { chargeCadre } from "@/lib/boutique";
import { adresseHote } from "@/lib/courriels/commandes";
import { origineLocale } from "@/lib/origine";
import { MOT_OUVERTURE, oublierMaintenance } from "@/lib/maintenance";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { SANS_CONTACT, injoignable, type MiseEnPlace } from "@/lib/console/mise-en-place";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    // « active-equipe » : ouverte pour son équipe seulement — la page d'attente d'abord, puis l'ouverture :
    // les visiteurs ne voient jamais la vitrine en chantier, l'équipe la voit dans son éditeur (l'aperçu).
    const demande = String(formulaire.get("statut") ?? "");
    const equipeSeule = demande === "active-equipe";
    const statut = equipeSeule ? "active" : demande;
    const page = statut === "fermee" ? `/boutiques/${slug}/depart` : `/boutiques/${slug}`;
    // Fermer ou suspendre retire une vitrine en ligne : la confirmation se vérifie AVANT le geste.
    if ((statut === "fermee" || statut === "suspendue") && formulaire.get("confirme") !== "1") {
      return versAvecErreur(page, statut === "fermee"
        ? "Cochez la confirmation pour fermer la boutique." : "Confirmez la suspension : la vitrine cesse d'être servie.");
    }
    const boutiqueId = String(formulaire.get("boutique_id") ?? "");
    const lue = demande === "public" || statut === "active" || statut === "suspendue" || statut === "fermee" ? await boutiqueDe(slug) : null;
    // Le commerçant l'apprend par e-mail, sauf si l'on décoche ; jamais pour une démonstration, qui n'a pas de client.
    const prevenir = formulaire.get("prevenir") === "1" && !lue?.demonstration;
    const nom = lue?.nom ?? slug;
    const backoffice = `${adresseGestion() ?? origineLocale(req) ?? ""}/gestion/${slug}`;
    // Une cliente que personne ne peut joindre ne s'ouvre pas au public (bêta, Hajer H001) ; la rouvrir, si : elle l'était.
    if (lue && !lue.demonstration && !equipeSeule && (demande === "public" || (statut === "active" && lue.statut === "en_preparation"))) {
      const { data: mep } = await clientService(ip).rpc("console_mise_en_place", { p_boutique_id: boutiqueId });
      if (injoignable(mep as MiseEnPlace | null)) return versAvecErreur(page, SANS_CONTACT);
    }
    // Tout le monde la voit pour la première fois : ses propriétaires l'apprennent (bêta, Slim S006).
    const annonceOuverture = async () => {
      if (!lue || lue.demonstration) return "";
      const [{ data: qui }, cadre] = await Promise.all([
        clientService(ip).rpc("console_courriels_proprietaires", { p_boutique_id: boutiqueId }),
        chargeCadre(slug).catch(() => null),
      ]);
      const vitrine = adresseHote(cadre?.boutique.hote_principal);
      return ` ${(await ecrireAuxProprietaires((qui ?? []) as string[], (k) => courrielOuverte({ nom, lien: backoffice, vitrine }, k))).phrase}`;
    };
    // « public » : la boutique ouverte pour son équipe seulement s'ouvre à tous — sa page d'attente se lève.
    if (demande === "public") {
      const { error: ep } = await clientService(ip).rpc("console_regler_maintenance", {
        p_acteur: user.id, p_boutique_id: boutiqueId, p_actif: false, p_message: "",
      });
      if (ep) return versAvecErreur(`/boutiques/${slug}`, messageBase(ep));
      oublierMaintenance();
      rafraichirVitrine(slug);
      return vers(`/boutiques/${slug}?${new URLSearchParams({
        ok: `La boutique est ouverte au public : sa vitrine est servie à tous d'ici une vingtaine de secondes.${await annonceOuverture()}` })}`);
    }
    if (equipeSeule) {
      const { error: em } = await clientService(ip).rpc("console_regler_maintenance", {
        p_acteur: user.id, p_boutique_id: boutiqueId, p_actif: true, p_message: MOT_OUVERTURE,
      });
      if (em) return versAvecErreur(`/boutiques/${slug}`, `La page d'attente n'a pas pu être posée : la boutique n'est pas ouverte. ${messageBase(em)}`);
      oublierMaintenance();
    }
    // Fermer ouvre son départ : une date promise pour effacer ses données, dite au commerçant (…_depart_d_une_boutique).
    if (statut === "fermee") {
      const mot = String(formulaire.get("message") ?? "").slice(0, 600);
      const { data, error } = await clientService(ip).rpc("console_fermer", { p_acteur: user.id, p_boutique_id: boutiqueId, p_message: mot });
      if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error));
      rafraichirVitrine(slug);
      const f = data as { effacer_avant: string; courriels: string[]; en_cours: EnCours; message: string | null };
      const ecrit = prevenir ? await ecrireAuxProprietaires(f.courriels, (k) => courrielFermee({
        nom, message: f.message, enCours: f.en_cours, effacerAvant: f.effacer_avant, lien: `${backoffice}/reglages/donnees` }, k)) : null;
      return vers(`${page}?${new URLSearchParams({
        ok: `La boutique est fermée : sa vitrine n'est plus servie. Ses données restent là jusqu'au ${jourEntier(f.effacer_avant)} au plus tard. ${ecrit?.phrase ?? ""}`.trim() })}`);
    }
    // Suspendre dit pourquoi, et peut laisser un message que l'équipe de la boutique lira.
    const motif = String(formulaire.get("motif") ?? ""), mot = String(formulaire.get("message") ?? "").slice(0, 600);
    const { error } = statut === "suspendue"
      ? await clientService(ip).rpc("console_suspendre", {
          p_acteur: user.id, p_boutique_id: boutiqueId,
          p_motif: motif, p_message: mot,
        })
      : await clientService(ip).rpc("console_changer_statut", { p_acteur: user.id, p_boutique_id: boutiqueId, p_statut: statut });
    if (error) return versAvecErreur(`/boutiques/${slug}`, ["motif", "message", "effacee"].includes(error.hint ?? "") ? error.message ?? "" : messageBase(error));
    // Ses pages gardées en cache (cinq minutes) tombent avec le geste : suspendue, l'accueil restait servi
    // pendant que les autres pages disaient la boutique fermée (alpha, 23/12).
    rafraichirVitrine(slug);
    const suspend = statut === "suspendue";
    let ecrit = "";
    if (statut === "active" && !equipeSeule && lue?.statut === "en_preparation") ecrit = await annonceOuverture();
    else if (prevenir && (suspend || (statut === "active" && !equipeSeule))) {
      const [{ data: qui }, { data: reste }] = await Promise.all([
        clientService(ip).rpc("console_courriels_proprietaires", { p_boutique_id: boutiqueId }),
        clientService(ip).rpc("console_en_cours", { p_boutique_id: boutiqueId }),
      ]);
      ecrit = ` ${(await ecrireAuxProprietaires((qui ?? []) as string[], (k) => (suspend
        ? courrielSuspendue({ nom, motif: MOTIFS_SUSPENSION[motif] ?? motif, message: mot.trim() || null, enCours: reste as EnCours, lien: backoffice }, k)
        : courrielRouverte({ nom, lien: backoffice }, k)))).phrase}`;
    }
    // Rappelé seulement à une boutique dont un contrat court chez SkanFact : les autres n'ont rien à y arrêter (alpha, console).
    const { data: sf } = suspend ? await clientService(ip).rpc("console_facturation", { p_boutique_id: boutiqueId }) : { data: null };
    const contrat = Boolean((sf as { lien?: { contrat?: string | null } | null } | null)?.lien?.contrat);
    const message = equipeSeule
      ? "La boutique est ouverte pour son équipe seulement : ses visiteurs voient une page d'attente, son équipe voit la vitrine dans son éditeur (Apparence → Aperçu). Le jour venu : « Ouvrir au public », en haut de cette page."
      : statut === "active" ? "La boutique est ouverte : sa vitrine est servie d'ici quelques secondes."
      : "La boutique est suspendue : sa vitrine n'est plus servie, et son équipe lit pourquoi en tête de son backoffice." + (contrat ? " Son abonnement SkanFact continue : il se suspend dans Facturation." : "");
    return vers(`/boutiques/${slug}?${new URLSearchParams({ ok: `${message}${ecrit}` })}`);
  });
}
