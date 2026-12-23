import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { millimes } from "@/lib/console/import";
import { champDuRefus, grammesSaisis, libelleTranche, messageReglages, refusDe, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";
import { groupeDe } from "@/lib/gestion/reglages-ecrans";

/* ============================================================================
   ENREGISTRER LES RÉGLAGES — une section à la fois (ses seuls champs), une
   zone, une tranche de poids, ou le rattachement des gouvernorats.
   Formulaires HTML ordinaires, réponse par une redirection 303 vers l'écran,
   à la hauteur de la section.
   La base revérifie le rôle et chaque valeur (…_gestion_reglages.sql).
   ========================================================================== */

export const dynamic = "force-dynamic";

/** « 3 » → 3 ; vide → null ; illisible → NaN. */
function jours(texte: string): number | null {
  if (!texte.trim()) return null;
  const n = Number.parseInt(texte, 10);
  return Number.isFinite(n) ? n : Number.NaN;
}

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
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const section = texte("section");
  const ecran = `/gestion/${slug}/reglages`;
  // Le message revient dans la section envoyée (`dans`), sur la page de son
  // thème (lib/gestion/reglages-ecrans.ts), là où l'on regarde.
  // Un réglage enregistré paraît aussitôt sur la vitrine (elle ne garde plus ses cinq minutes de cache).
  // `champs` : les champs en cause, chacun avec sa phrase ; l'écran les montre et va au premier
  // (components/console/ChampEnCause.ts).
  const retour = (ancre: string) => (m: string, ok = false, champs: { cle: string; refus: string }[] = []) => {
    if (ok) rafraichirVitrine(slug);
    const groupe = groupeDe(ancre);
    const p = new URLSearchParams({ ...(ok ? { ok: m } : { erreur: m }), dans: ancre.replace(/^t-/, "") });
    for (const c of champs) { p.append("champ", c.cle); p.append("dit", c.refus); }
    return vers(`${ecran}${groupe ? `/${groupe}` : ""}?${p}#${ancre}`);
  };
  const b = boutique.boutique_id;
  const sb = await clientSession();

  if (section === "zone") {
    const r = retour("t-zones");
    const frais = millimes(texte("frais"));
    const [min, max] = [jours(texte("delai_min")), jours(texte("delai_max"))];
    if (frais === null || Number.isNaN(frais)) return r("Tarif illisible : écrivez par exemple 8,000.", false, [{ cle: "frais", refus: "Tarif illisible : écrivez par exemple 8,000." }]);
    if (Number.isNaN(min) || Number.isNaN(max)) return r("Délai illisible : un nombre de jours.");
    const { error } = await sb.rpc("gestion_enregistrer_zone", {
      p_boutique_id: b, p_zone_id: texte("zone_id") || null, p_nom: texte("nom"), p_frais: frais,
      p_delai_min: min, p_delai_max: max, p_actif: texte("zone_id") ? f.get("actif") === "1" : true,
    });
    if (error) return r(messageReglages(error.hint, error.message));
    return r(texte("zone_id") ? `Zone « ${texte("nom")} » enregistrée.` : `Zone « ${texte("nom")} » ajoutée : rattachez-lui ses gouvernorats.`, true);
  }

  if (section === "zone_supprimer") {
    const r = retour("t-zones");
    const { data, error } = await sb.rpc("gestion_supprimer_zone", { p_boutique_id: b, p_zone_id: texte("zone_id") });
    if (error) return r(messageReglages(error.hint, error.message));
    const n = Number(data ?? 0);
    return r(n ? `Zone supprimée : ${n} gouvernorat${n > 1 ? "s" : ""} au tarif fixe.` : "Zone supprimée.", true);
  }

  if (section === "tranche") {
    const r = retour("t-poids");
    const poids = grammesSaisis(texte("jusqu_a"));
    const supplement = millimes(texte("supplement"));
    if (Number.isNaN(poids)) return r("Poids illisible : écrivez par exemple 5 ou 2,5 (en kg).", false, [{ cle: "jusqu_a", refus: "Poids illisible : écrivez par exemple 5 ou 2,5 (en kg)." }]);
    if (supplement === null || Number.isNaN(supplement)) return r("Supplément illisible : écrivez par exemple 3,000 (0 pour aucun).", false, [{ cle: "supplement", refus: "Supplément illisible : écrivez par exemple 3,000 (0 pour aucun)." }]);
    const { error } = await sb.rpc("gestion_enregistrer_tranche", {
      p_boutique_id: b, p_id: texte("tranche_id") || null, p_jusqu_a_grammes: poids, p_supplement: supplement,
    });
    if (error) return r(messageReglages(error.hint, error.message));
    const nom = libelleTranche(poids);
    return r(texte("tranche_id") ? `Tranche « ${nom} » enregistrée.` : `Tranche « ${nom} » ajoutée.`, true);
  }

  if (section === "tranche_supprimer") {
    const r = retour("t-poids");
    const { error } = await sb.rpc("gestion_supprimer_tranche", { p_boutique_id: b, p_id: texte("tranche_id") });
    if (error) return r(messageReglages(error.hint, error.message));
    return r("Tranche supprimée.", true);
  }

  if (section === "gouvernorats") {
    const r = retour("t-gouvernorats");
    const affectations: Record<string, string | null> = {};
    for (const [cle, valeur] of f.entries()) {
      if (cle.startsWith("g.")) affectations[cle.slice(2)] = String(valeur) || null;
    }
    const { data, error } = await sb.rpc("gestion_rattacher_gouvernorats", { p_boutique_id: b, p_affectations: affectations });
    if (error) return r(messageReglages(error.hint, error.message));
    const n = Number(data ?? 0);
    return r(n ? `${n} gouvernorat${n > 1 ? "s" : ""} rattaché${n > 1 ? "s" : ""} à ${n > 1 ? "leur" : "sa"} nouvelle zone.` : "Rien n'a changé.", true);
  }

  // Une section de réglages : seuls ses champs, seuls ceux d'un module actif.
  const r = retour(`t-${section}`);
  const { data: etat } = await sb.rpc("gestion_reglages", { p_boutique_id: b });
  const actifs = new Map(((etat as EtatReglages | null)?.reglages ?? []).map((x) => [x.cle, x.module_actif && x.modifiable]));
  const actif = (cle: string) => actifs.get(cle) === true;
  const refus = refusDe(section, f, actif);
  if (refus.length) return r(refus.length > 1 ? `${refus.length} champs sont à revoir : rien n'est encore enregistré.` : refus[0].refus, false, refus);
  const valeurs = valeursDe(section, f, actif);
  if (typeof valeurs === "string") return r(valeurs);
  const { data, error } = await sb.rpc("gestion_enregistrer_reglages", { p_boutique_id: b, p_valeurs: valeurs });
  if (error) {
    const m = messageReglages(error.hint, error.message);
    const champ = champDuRefus(error.message, valeurs, (etat as EtatReglages | null)?.reglages ?? []);
    return r(m, false, champ ? [{ cle: champ, refus: m }] : []);
  }
  return r(Number(data) ? "Réglages enregistrés : la vitrine en tient compte aussitôt." : "Rien n'a changé.", true);
}
