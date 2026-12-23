import { parRequete } from "@/lib/par-requete";
import { lecture } from "./lecture";
import { configSkanFact } from "./skanfact";
import { vigilances, type ConditionsLues, type ErreursLues, type LignePilotage, type MaintenanceLue, type Quotas, type Rappel, type Sante, type SurveillanceLue } from "./pilotage";
import { attendOuverture } from "@/lib/maintenance";
import { rangeVigilances, type Reportee } from "./accueil";
import type { DonneesFormules } from "./formules";
import type { DepartLu } from "./depart";

/* L'état de la plateforme que lisent l'accueil et la navigation (son
   compteur d'alertes) : lu une fois par requête, même si le layout et la
   page le demandent tous deux. */
export const chargeAccueil = parRequete("console.chargeAccueil", async (acteur: string) => {
  const [{ data, error }, { data: df }, { data: ds }, { data: dr }, { data: de }, { data: dv }, { data: dq }, { data: dw }, { data: dc }, { data: dx }, { data: dm }, { data: dd }, { data: dj }, { data: dp }] = await Promise.all([
    lecture("console_pilotage"),
    lecture("console_formules", { p_acteur: acteur }),
    lecture("console_sante", { p_acteur: acteur }),
    lecture("console_rappels", { p_acteur: acteur }),
    // (une ligne suffit : on n'en lit que la semaine)
    lecture("console_envois", { p_acteur: acteur, p_echecs: true, p_limite: 1 }),
    lecture("console_vigilances_reportees", { p_acteur: acteur }),
    lecture("console_quotas", { p_acteur: acteur }),
    lecture("console_surveillance", { p_acteur: acteur }),
    lecture("console_conditions_etat", { p_acteur: acteur }),
    lecture("console_erreurs_etat", { p_acteur: acteur }),
    lecture("console_maintenance", { p_acteur: acteur }),
    lecture("console_departs"),
    lecture("contact_skanecom"),
    lecture("paiement_skanecom"),
  ]);
  if (error) throw new Error(`Boutiques illisibles : ${error.message}`);
  const maintenance = (dm as MaintenanceLue | null) ?? null;
  const pourEquipe = new Set((maintenance?.boutiques ?? []).filter((x) => attendOuverture(x.message)).map((x) => x.id));
  const departs = (Array.isArray(dd) ? dd : []) as DepartLu[];
  const effacees = new Set(departs.filter((d) => d.efface_le).map((d) => d.id));
  const boutiques = ((data ?? []) as LignePilotage[]).map((b) => (
    b.statut === "active" && pourEquipe.has(b.id) ? { ...b, pour_equipe: true } : effacees.has(b.id) ? { ...b, effacee: true } : b));
  const formules = (df ?? { formules: [], droits: [], boutiques: [] }) as DonneesFormules;
  const maintenant = new Date().getTime();
  const signaux = vigilances(boutiques, maintenant, {
    skanfact: configSkanFact() !== null, sante: (ds ?? []) as Sante[], rappels: (dr ?? []) as Rappel[],
    envoisRefuses: (de as { semaine?: { refuses: number } } | null)?.semaine?.refuses ?? 0,
    quotas: (dq as Quotas | null) ?? null, surveillance: (dw as SurveillanceLue | null) ?? null,
    conditions: (dc as ConditionsLues | null) ?? null,
    erreurs: (Array.isArray(dx) ? dx : []) as ErreursLues,
    maintenance, departs, contact: (dj as { telephone: string | null; whatsapp: string | null } | null) ?? null, paiement: Boolean(dp),
  });
  const reportees = (Array.isArray(dv) ? dv : []) as Reportee[];
  return { boutiques, formules, signaux, ...rangeVigilances(signaux, reportees), maintenant };
});
