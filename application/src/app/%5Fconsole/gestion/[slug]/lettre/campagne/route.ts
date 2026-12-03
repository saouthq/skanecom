import { cadre as chargeCadre } from "@/lib/boutique";
import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { adresseHote } from "@/lib/courriels/commandes";
import { envoyer } from "@/lib/courriels/envoi";
import { courrielCampagne, tourLettres } from "@/lib/courriels/lettre";
import { marqueDeBoutique } from "@/lib/courriels/messages";
import { messageCampagne } from "@/lib/gestion/lettre";
import { enFond } from "@/lib/gestion/skanfact";

/* ============================================================================
   ÉCRIRE ET ENVOYER LA LETTRE — des formulaires ordinaires, réponse par une
   redirection vers la carte « Écrire à vos inscrits ». Enregistrer le
   brouillon ; s'en envoyer un essai (à sa propre adresse, rien d'autre ne
   part) ; l'envoyer à tous les inscrits (la base fige la lettre et remplit la
   file, un premier lot part aussitôt, en fond) ; arrêter un envoi en cours ;
   supprimer un brouillon. La base revérifie le rôle, le quota, la cadence.
   ========================================================================== */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const f = await req.formData();
  const champ = (cle: string, max: number) => String(f.get(cle) ?? "").slice(0, max);
  const geste = champ("geste", 20);
  const id = UUID.test(champ("id", 40)) ? champ("id", 40) : null;
  const base = `/gestion/${slug}/lettre`;
  const retour = (m: { ok: string } | { erreur: string }, brouillon?: string | null, plus: Record<string, string> = {}) =>
    vers(`${base}?${new URLSearchParams({ ...m, carte: "ecrire", ...(brouillon ? { brouillon } : {}), ...plus })}#ecrire`);
  const sb = await clientSession();

  if (geste === "enregistrer" || geste === "essai") {
    const lettre = { sujet: champ("sujet", 200), texte: champ("texte", 5200), lien: champ("lien", 320), lien_libelle: champ("lien_libelle", 60) };
    const { data, error } = await sb.rpc("gestion_enregistrer_campagne", {
      p_boutique_id: boutique.boutique_id, p_id: id, p_sujet: lettre.sujet, p_texte: lettre.texte,
      p_lien: lettre.lien || null, p_lien_libelle: lettre.lien_libelle || null,
    });
    if (error) {
      // Ce qui était écrit revient dans le formulaire (le texte, dans la limite d'une adresse).
      return retour({ erreur: messageCampagne(error.hint, error.message) }, id, {
        sujet: lettre.sujet, texte: lettre.texte.slice(0, 1800), lien: lettre.lien, lien_libelle: lettre.lien_libelle,
        ...(error.hint ? { champ: error.hint } : {}),
      });
    }
    const brouillon = String(data);
    if (geste === "enregistrer") return retour({ ok: "Brouillon enregistré. Relisez l'aperçu, envoyez-vous un essai, puis envoyez." }, brouillon);
    // L'essai : la lettre telle que la base l'a rangée, à l'adresse de celui qui l'écrit.
    const { data: ecran } = await sb.rpc("gestion_lettre_campagnes", { p_boutique_id: boutique.boutique_id });
    const c = ((ecran as { campagnes?: { id: string; sujet: string; texte: string; lien: string | null; lien_libelle: string | null }[] } | null)?.campagnes ?? []).find((x) => x.id === brouillon);
    const moi = a.user.email ?? "";
    if (!c || !moi) return retour({ erreur: "Brouillon enregistré, mais l'essai n'a pas pu partir : votre compte n'a pas d'adresse e-mail." }, brouillon);
    try {
      const cadre = await chargeCadre(slug);
      const site = adresseHote(cadre.boutique.hote_principal);
      const courriel = courrielCampagne(marqueDeBoutique(cadre, site), c, site, site);
      const r = await envoyer({ a: moi, nom: boutique.nom, sujet: `[Essai] ${courriel.sujet}`, html: courriel.html, texte: courriel.texte, boutique: boutique.boutique_id, nature: "essai" });
      if (!r.ok) return retour({ erreur: `Brouillon enregistré, mais l'essai n'est pas parti (${r.raison}).` }, brouillon);
    } catch (err) {
      console.error("lettre : essai en échec", err);
      return retour({ erreur: "Brouillon enregistré, mais l'essai n'a pas pu partir : réessayez dans un instant." }, brouillon);
    }
    return retour({ ok: `Brouillon enregistré, et un essai est parti à ${moi} : regardez-le dans votre boîte, sur téléphone aussi.` }, brouillon);
  }

  if (!id) return retour({ erreur: "Lettre inconnue." });
  if (geste === "envoyer") {
    const { data, error } = await sb.rpc("gestion_lancer_campagne", { p_boutique_id: boutique.boutique_id, p_id: id });
    if (error) return retour({ erreur: messageCampagne(error.hint, error.message) }, id);
    const n = (data as { destinataires: number }).destinataires;
    // Un premier lot part tout de suite ; la suite, à chaque passage des tâches de fond et du backoffice.
    enFond(tourLettres(boutique.boutique_id));
    return retour({ ok: `C'est parti : votre lettre s'envoie à ${n} inscrit${n > 1 ? "s" : ""}. L'avancement se lit ici.` });
  }
  if (geste === "arreter") {
    const { data, error } = await sb.rpc("gestion_arreter_campagne", { p_boutique_id: boutique.boutique_id, p_id: id });
    if (error) return retour({ erreur: messageCampagne(error.hint, error.message) });
    const r = data as { retenus: number; partis: number };
    return retour({ ok: `Envoi arrêté : ${r.partis} e-mail${r.partis > 1 ? "s" : ""} déjà parti${r.partis > 1 ? "s" : ""}, ${r.retenus} retenu${r.retenus > 1 ? "s" : ""}.` });
  }
  if (geste === "supprimer") {
    const { error } = await sb.rpc("gestion_supprimer_campagne", { p_boutique_id: boutique.boutique_id, p_id: id });
    if (error) return retour({ erreur: messageCampagne(error.hint, error.message) }, id);
    return retour({ ok: "Brouillon supprimé." });
  }
  return retour({ erreur: "Geste inconnu." }, id);
}
