import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { PEUT_MODIFIER, messageCatalogue } from "@/lib/gestion/catalogue";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { compte, parPaquets, proposer, redactionOuverte } from "@/lib/gestion/claude";
import { LOT, faitsDe, messageRedaction, type EtatRedaction, type FicheIA } from "@/lib/gestion/redaction";

/* ============================================================================
   LES PROPOSITIONS DE L'IA, EN LOT (module redaction) — formulaires HTML
   ordinaires, réponse par une redirection 303.
   · proposer : les fiches en vente sans description pour Google (une
     vingtaine), chacune proposée à part (le modèle ne voit qu'elle), quatre
     à la fois ; les propositions vérifiées (rien d'inventé) sont gardées
     pour la relecture, les autres sont dites. La limite du jour est
     réservée avant, le coût noté après.
   · decider : pour chaque proposition, le choix du commerçant. Accepter
     passe par l'enregistrement de la fiche (gestion_enregistrer_
     referencement_produit, mêmes droits que sur la fiche), avec ce que les
     champs montrent (retouché ou non) ; puis la décision est notée.
   ========================================================================== */

export const dynamic = "force-dynamic";

/** Les espaces d'un champ, réduits (comme la base les garde). */
const espaces = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\s+/g, " ").trim();
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((x) => x.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const base = `/gestion/${slug}/produits/referencement`;
  const f = await req.formData();
  const sb = await clientSession();
  const b = boutique.boutique_id;
  if (!PEUT_MODIFIER.includes(boutique.role)) {
    return vers(`${base}?${new URLSearchParams({ erreur: "Votre rôle dans l'équipe ne permet pas de modifier les fiches." })}`);
  }

  if (f.get("action") === "proposer") {
    const retour = (m: string) => vers(`${base}?${new URLSearchParams({ erreur: m })}#seo-ia-titre`);
    const { data: etat } = await sb.rpc("gestion_redaction_etat", { p_boutique_id: b });
    if (!redactionOuverte(etat as EtatRedaction | null)) return retour("La rédaction par l'IA n'est pas ouverte pour votre boutique.");
    const { data: luCandidats } = await sb.rpc("gestion_redaction_candidats", { p_boutique_id: b, p_limite: LOT });
    const ids = ((luCandidats as { ids: string[] } | null)?.ids ?? []);
    if (!ids.length) return retour("Aucune fiche à proposer : chaque fiche en vente a sa description pour Google, ou une proposition qui attend.");
    const { data: accordees, error: limite } = await sb.rpc("gestion_redaction_reserver", { p_boutique_id: b, p_nombre: ids.length });
    if (limite) return retour(messageRedaction(limite.hint, limite.message));
    const [{ data: lues }, cadre] = await Promise.all([
      sb.rpc("gestion_redaction_fiches", { p_boutique_id: b, p_produits: ids.slice(0, Number(accordees)) }),
      cadreDeGestion(sb, b),
    ]);
    const fiches = (lues ?? []) as FicheIA[];
    if (!cadre || !fiches.length) return retour("Les fiches n'ont pas pu être lues : réessayez.");
    const resultats = await parPaquets(fiches, 4, (fiche) => proposer("google", faitsDe(cadre, fiche)));
    const { error: note } = await sb.rpc("gestion_redaction_noter", { p_boutique_id: b, p_usage: compte(resultats) });
    if (note) console.error("Rédaction en lot : coût non noté", note.message);
    const gardees = resultats.flatMap((r, i) => (r.ok
      ? [{ produit_id: fiches[i].id, titre: r.proposition.titre, description: r.proposition.description, conseil: r.proposition.conseil || null }]
      : []));
    const manquees = resultats.flatMap((r, i) => (r.ok ? [] : [{ nom: fiches[i].nom, raison: r.raison }]));
    if (!gardees.length) return retour(`Aucune proposition retenue. Pour « ${manquees[0].nom} » : ${manquees[0].raison}`);
    const { error } = await sb.rpc("gestion_redaction_proposer", { p_boutique_id: b, p_propositions: gardees });
    if (error) return retour(messageRedaction(error.hint, error.message));
    const sans = manquees.length
      ? ` ${pluriel(manquees.length, "fiche reste", "fiches restent")} sans proposition (${manquees.slice(0, 3).map((m) => `« ${m.nom} »`).join(", ")}${manquees.length > 3 ? "…" : ""}) : la vérification a écarté ce qui n'était pas dans la fiche, ou le service n'a pas répondu. Complétez-les, ou proposez de nouveau.`
      : "";
    return vers(`${base}/propositions?${new URLSearchParams({ ok: `${pluriel(gardees.length, "proposition à relire", "propositions à relire")}.${sans}` })}`);
  }

  if (f.get("action") === "decider") {
    const { data, error } = await sb.rpc("gestion_redaction_propositions", { p_boutique_id: b });
    if (error) return vers(`${base}/propositions?${new URLSearchParams({ erreur: messageRedaction(error.hint, error.message) })}`);
    const enAttente = new Map(((data ?? []) as { id: number; produit_id: string; nom: string; titre: string; description: string }[]).map((p) => [p.id, p]));
    // « Tout accepter, sauf les écartées » : chaque proposition laissée « plus tard » est acceptée elle aussi.
    const tout = f.get("tout") === "1";
    let acceptees = 0, retouchees = 0, ecartees = 0;
    const refus: string[] = [];
    for (const valeur of f.getAll("p")) {
      const id = Number(valeur);
      const p = enAttente.get(id);
      if (!p) continue;
      const choix = String(f.get(`choix.${id}`) ?? "plus_tard");
      if (choix === "ecarter") {
        const { error: e } = await sb.rpc("gestion_redaction_decider", { p_boutique_id: b, p_id: id, p_decision: "ecartee" });
        if (e) refus.push(`« ${p.nom} » : ${messageRedaction(e.hint, e.message)}`);
        else ecartees++;
        continue;
      }
      if (choix !== "accepter" && !tout) continue;
      const titre = espaces(f.get(`titre.${id}`));
      const description = espaces(f.get(`description.${id}`));
      // L'enregistrement de la fiche, le même que son bouton « Enregistrer » dans « Dans Google ».
      const { error: e } = await sb.rpc("gestion_enregistrer_referencement_produit", {
        p_boutique_id: b, p_produit_id: p.produit_id, p_titre: titre, p_description: description,
      });
      if (e) { refus.push(`« ${p.nom} » : ${messageCatalogue(e.hint, e.message)}`); continue; }
      const retouchee = titre !== p.titre || description !== p.description;
      await sb.rpc("gestion_redaction_decider", { p_boutique_id: b, p_id: id, p_decision: retouchee ? "retouchee" : "acceptee" });
      if (retouchee) retouchees++;
      else acceptees++;
    }
    if (acceptees + retouchees) rafraichirVitrine(slug);
    const faits = [
      acceptees ? pluriel(acceptees, "fiche acceptée", "fiches acceptées") : null,
      retouchees ? pluriel(retouchees, "fiche retouchée puis enregistrée", "fiches retouchées puis enregistrées") : null,
      ecartees ? pluriel(ecartees, "proposition écartée", "propositions écartées") : null,
    ].filter(Boolean).join(", ");
    const ok = faits ? `${faits.charAt(0).toUpperCase()}${faits.slice(1)}.${acceptees + retouchees ? " Google les lira à son prochain passage." : ""}` : "Rien n'a changé : chaque proposition attend ici.";
    return vers(`${base}/propositions?${new URLSearchParams(refus.length ? { ok, erreur: refus.join(" ") } : { ok })}`);
  }

  return vers(`${base}?${new URLSearchParams({ erreur: "Geste inconnu." })}`);
}
