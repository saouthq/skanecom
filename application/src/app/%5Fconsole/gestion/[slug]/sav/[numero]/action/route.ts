import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { millimes } from "@/lib/console/import";
import { erreurSav } from "@/lib/gestion/sav";
import { envoyerApres } from "@/lib/gestion/skanfact";

/* ============================================================================
   LES GESTES SUR UNE DEMANDE DE SAV — formulaires HTML ordinaires, réponse
   par une redirection 303 vers la fiche. La base revérifie le rôle et
   l'étape affichée (…_sav.sql, gestion_avancer_sav), avec la session du
   membre, jamais avec la clé de service.
   ========================================================================== */

export const dynamic = "force-dynamic";

const VERS: Record<string, string | null> = {
  prendre: "en_cours",
  resoudre: "resolue",
  refuser: "refusee",
  rouvrir: "en_cours",
  noter: null, // l'étape actuelle : une note, sans changer d'étape
  ecrire: null, // … ou un mot au client, sans changer d'étape
};

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim() || null;
  const fiche = `/gestion/${slug}/sav/${encodeURIComponent(numero)}`;
  const geste = texte("geste") ?? "";
  const statut = texte("statut");
  if (!(geste in VERS) || !statut) return versAvecErreur(fiche, "Geste inconnu.");

  const issue = texte("issue");
  // Clore a échoué : la fiche rouvre le bon formulaire, la réponse cochée, le message dedans.
  const rate = (message: string) => (geste === "resoudre" || geste === "refuser"
    ? versAvecErreur(`${fiche}#clore`, message, { geste, ...(issue ? { issue } : {}), ancre: "clore" }) : versAvecErreur(fiche, message));

  // « Remboursé » : ce qui est rendu, inscrit sur la commande par la base, du même geste.
  let remboursement: { mode: string; montant_millimes: number; quantite?: number; remettre: boolean } | null = null;
  const mode = texte("mode_remboursement");
  if (geste === "resoudre" && issue === "remboursement" && !mode && texte("montant_rendu")) return rate("Dites comment vous lui rendez cette somme.");
  if (geste === "resoudre" && issue === "remboursement" && mode) {
    const montant = mode === "deja" ? 0 : millimes(texte("montant_rendu") ?? "");
    if (montant === null) return rate("Indiquez le montant rendu au client, par exemple 28,500.");
    if (Number.isNaN(montant)) return rate("Montant rendu illisible : écrivez par exemple 28,500.");
    const quantite = Number.parseInt(texte("quantite") ?? "", 10);
    remboursement = { mode, montant_millimes: montant, remettre: f.get("remettre") !== null, ...(quantite > 0 ? { quantite } : {}) };
  }

  const sb = await clientSession();
  const { error } = await sb.rpc("gestion_avancer_sav", {
    p_boutique_id: boutique.boutique_id,
    p_numero: numero,
    p_statut_affiche: statut,
    p_vers: VERS[geste] ?? statut,
    p_issue: issue,
    p_note: texte("note"),
    p_remboursement: remboursement,
    p_mot: texte("mot"),
  });
  // La demande a bougé ailleurs : la fiche a changé d'étape, il n'y a plus de formulaire à rouvrir.
  if (error) return error.hint === "etape" ? versAvecErreur(fiche, erreurSav(error.hint, error.message)) : rate(erreurSav(error.hint, error.message));
  // Ce que le client doit savoir (l'étape, un mot) part par e-mail ; un article remboursé (un avoir, l'argent
  // rendu), au SkanFact du commerçant (module skanfact). Une note de l'équipe ne prévient personne.
  if (geste !== "noter") await envoyerApres(boutique.boutique_id);
  return vers(`${fiche}?fait=${geste}`);
}
