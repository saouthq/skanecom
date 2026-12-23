import { clientService } from "@/lib/console/service";
import { adresseGestion } from "@/lib/console/portes";
import { delta } from "@/lib/gestion/tableau";
import { evolutionPosition } from "@/lib/search-console-chiffres";
import { envoyer } from "./envoi";
import { MARQUE_PLATEFORME } from "./messages";
import { rendre, type Courriel } from "./modele";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE RAPPORT MENSUEL DE GOOGLE (réglage seo.rapport_mensuel, éteint par
   défaut ; migration …_search_console) — au propriétaire de la boutique, au
   nom de SkanEcom : ce que Google a compté le mois écoulé (apparitions,
   clics, taux de clic, position, et la position sur le nom de la boutique),
   comparé au mois d'avant quand il a été relevé. Il part une fois par mois,
   dès que Google a fini de compter le dernier jour du mois (vers le 3) ;
   sans relevé dans le mois, aucun e-mail — rien n'est inventé.
   Envoyé par la tâche de fond « search_console » (lib/search-console.ts).
   ========================================================================== */

type ChiffresMois = { du: string; au: string; jours: number; clics: number; apparitions: number; position: number | null;
  nom_clics: number | null; nom_apparitions: number | null; nom_position: number | null };
/** Ce que public.search_console_rapports_dus rend pour un rapport à envoyer. */
export type RapportDu = {
  boutique: { id: string; slug: string; nom: string; hote: string };
  mois: string;
  suivi_depuis: string | null;
  propriete: string | null;
  a: string[];
  chiffres: ChiffresMois;
  precedent: ChiffresMois | null;
};

const NOMBRE = new Intl.NumberFormat("fr-FR");
const UNE_DECIMALE = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const TAUX = new Intl.NumberFormat("fr-FR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const MOIS_SEUL = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });
const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "UTC" });
const date = (jour: string) => new Date(`${jour.slice(0, 10)}T00:00:00Z`);

/** « (+12 % par rapport à octobre) », « (stable) », ou rien quand le mois d'avant ne dit rien. */
function compare(maintenant: number, avant: number | null | undefined, moisAvant: string): string {
  const d = delta(maintenant, avant);
  if (!d) return "";
  return d.sens === 0 ? ` (stable par rapport à ${moisAvant})` : ` (${d.sens > 0 ? "+" : "−"}${d.texte} par rapport à ${moisAvant})`;
}

/** « (1,2 place de mieux qu'en octobre) », « (stable par rapport à octobre) », ou rien. */
function comparePosition(maintenant: number | null, avant: number | null | undefined, moisAvant: string): string {
  const e = evolutionPosition(maintenant, avant);
  if (!e) return "";
  return e.sens === 0 ? ` (stable par rapport à ${moisAvant})` : ` (${e.texte} qu'en ${moisAvant})`;
}

export function courrielRapportGoogle(r: RapportDu, console: string | null): Courriel {
  const c = r.chiffres;
  const p = r.precedent;
  const nomMois = MOIS.format(date(r.mois));
  const moisAvant = p ? MOIS_SEUL.format(date(p.du)) : "";
  const ctr = c.apparitions > 0 ? c.clics / c.apparitions : null;
  const ctrAvant = p && p.apparitions > 0 ? p.clics / p.apparitions : null;
  // Le suivi a commencé dans le mois : on dit depuis quand, sans rien supposer d'avant.
  const partiel = r.suivi_depuis && r.suivi_depuis > c.du ? r.suivi_depuis : null;
  const ctrTexte = ctr === null ? "aucune apparition, aucun clic"
    : `${TAUX.format(ctr)}${ctrAvant === null ? "" : ctr === ctrAvant ? ` (stable par rapport à ${moisAvant})` : ` (${TAUX.format(ctrAvant)} en ${moisAvant})`}`;
  const encarts = [
    { titre: "Apparitions dans Google", lignes: [`${NOMBRE.format(c.apparitions)}${compare(c.apparitions, p?.apparitions, moisAvant)}`] },
    { titre: "Clics vers la boutique", lignes: [`${NOMBRE.format(c.clics)}${compare(c.clics, p?.clics, moisAvant)}`] },
    { titre: "Taux de clic", lignes: [ctrTexte] },
    ...(c.position !== null ? [{ titre: "Position moyenne", lignes: [`${UNE_DECIMALE.format(c.position)}${comparePosition(c.position, p?.position, moisAvant)}`] }] : []),
    ...(c.nom_position !== null && c.nom_apparitions
      ? [{ titre: `Sur le nom « ${r.boutique.nom} »`, lignes: [
          `Position ${UNE_DECIMALE.format(c.nom_position)}${comparePosition(c.nom_position, p?.nom_position, moisAvant)}`,
          `${NOMBRE.format(c.nom_apparitions)} apparition${c.nom_apparitions > 1 ? "s" : ""}, ${NOMBRE.format(c.nom_clics ?? 0)} clic${(c.nom_clics ?? 0) > 1 ? "s" : ""}`,
        ] }]
      : []),
  ];
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${r.boutique.nom} dans Google : ${nomMois}`,
    apercu: `${NOMBRE.format(c.apparitions)} apparitions et ${NOMBRE.format(c.clics)} clics en ${nomMois}.`,
    titre: `${r.boutique.nom} dans Google, ${nomMois}`,
    paragraphes: [
      `Voici ce que Google a compté pour ${r.boutique.nom} (${r.boutique.hote}) ${partiel ? `du ${JOUR.format(date(partiel))} au ${JOUR.format(date(c.au))}, depuis le début du suivi` : `en ${nomMois}`} : combien de fois la boutique est apparue dans ses résultats, et combien de personnes ont cliqué pour venir.`,
      p ? `Les chiffres ${/^[aeiouyàâéèêh]/i.test(moisAvant) ? `d'${moisAvant}` : `de ${moisAvant}`}, entre parenthèses, permettent de comparer.`
        : "Le mois prochain, ces chiffres seront comparés à ceux-ci.",
    ],
    encarts,
    bouton: console ? { libelle: "Voir le détail : recherches, pages, indexation", url: `${console}/gestion/${r.boutique.slug}/google` } : undefined,
    notes: [
      "Ces chiffres viennent de Google Search Console, tels quels. Une apparition : la boutique montrée dans les résultats d'une recherche, même sans clic. La position : sa place moyenne dans ces résultats (1 = en tête).",
    ],
    raison: `Vous recevez cet e-mail parce que le rapport mensuel de Google est allumé pour ${r.boutique.nom} (Réglages → Référencement, où il se coupe).`,
  });
}

/** Envoie les rapports dus (trois au plus par tour) : ce qui est parti, ce qui a échoué, la dernière
 *  raison. Un rapport refusé est retenté au tour suivant (trois essais au plus). Ne lève jamais. */
export async function tourRapportsGoogle(): Promise<{ faits: number; echecs: number; raison: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("search_console_rapports_dus", { p_limite: 3 });
  if (error) return { faits: 0, echecs: 1, raison: `Les rapports mensuels ne se lisent pas : ${error.message}` };
  const console = adresseGestion();
  const bilan = { faits: 0, echecs: 0, raison: null as string | null };
  for (const r of (data ?? []) as RapportDu[]) {
    const courriel = courrielRapportGoogle(r, console);
    let envoyes = 0;
    let erreur: string | null = r.a.length ? null : "aucune adresse de propriétaire";
    for (const a of r.a) {
      const x = await envoyer({ a, nom: MARQUE_PLATEFORME.nom, sujet: courriel.sujet, html: courriel.html, texte: courriel.texte, boutique: null, nature: "equipe" });
      if (x.ok) envoyes += 1;
      else erreur = x.raison;
    }
    await service.rpc("search_console_rapport_noter", { p_boutique_id: r.boutique.id, p_mois: r.mois, p_envoyes: envoyes, p_erreur: erreur });
    if (envoyes) bilan.faits += 1;
    else {
      bilan.echecs += 1;
      bilan.raison = `Le rapport mensuel de ${r.boutique.nom} n'est pas parti : ${erreur}`.slice(0, 300);
    }
  }
  return bilan;
}
