import { acces } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { ipDe, vers } from "@/lib/console/http";
import { dateJournal } from "@/lib/console/libelles";
import { GENRES_JOURNAL, detailComplet, jourValide, libelleAction } from "@/lib/console/journal";
import { tableurCsv } from "@/lib/gestion/export";
import type { DonneesFormules } from "@/lib/console/formules";

/* ============================================================================
   EXPORTER LE JOURNAL — /journal/export?boutique=&genre=&du=&au=, les mêmes
   filtres que l'écran, 5 000 gestes au plus (les plus récents). L'export se
   trace lui-même. Jamais en cache : des adresses et des IP.
   ========================================================================== */

export const dynamic = "force-dynamic";

const MAXIMUM = 5000;

type LigneJournal = {
  id: number; at: string; action: string; cible: string | null; ip: string | null; acteur: string | null; acteur_nom?: string | null;
  avant: Record<string, unknown> | null; apres: Record<string, unknown> | null;
  boutique: { slug: string; nom: string } | null;
};

export async function GET(req: Request) {
  const a = await acces();
  if (a.etat === "anonyme") return vers("/connexion");
  if (a.etat === "aal1") return vers("/double-authentification");
  if (a.etat !== "ok") return vers("/refuse");

  const q = new URL(req.url).searchParams;
  const service = clientService(ipDe(req));
  const { data: df } = await service.rpc("console_formules", { p_acteur: a.user.id });
  const donnees = (df ?? { boutiques: [], formules: [], droits: [] }) as DonneesFormules;
  const choisie = donnees.boutiques.find((b) => b.slug === q.get("boutique")) ?? null;
  const genre = GENRES_JOURNAL.find((g) => g.cle === q.get("genre")) ?? null;
  let du = jourValide(q.get("du"));
  let au = jourValide(q.get("au"));
  if (du && au && du > au) [du, au] = [au, du];

  const { data, error } = await service.rpc("console_journal", {
    p_acteur: a.user.id, p_boutique_id: choisie?.id ?? null, p_genre: genre?.cle ?? null,
    p_limite: MAXIMUM, p_decalage: 0, p_du: du, p_au: au,
  });
  if (error) return new Response(`Journal illisible : ${error.message}`, { status: 500 });
  const j = data as { total: number; lignes: LigneJournal[] };

  const filtres = Object.fromEntries(Object.entries({ boutique: choisie?.slug, genre: genre?.cle, du, au }).filter(([, v]) => v));
  await service.rpc("console_tracer_export", { p_acteur: a.user.id, p_quoi: "journal", p_filtres: { ...filtres, lignes: j.lignes.length } });

  const noms = new Map(donnees.formules.map((f) => [f.code, f.nom]));
  const { data: dm } = await service.rpc("console_metiers", { p_acteur: a.user.id });
  const nomsMetiers = new Map(((dm ?? []) as { code: string; nom: string }[]).map((m) => [m.code, m.nom]));
  const droits = new Map((donnees.droits ?? []).map((d) => [d.code, d.libelle]));
  const detail = (x: LigneJournal) => detailComplet(x, { formules: noms, metiers: nomsMetiers, droits });
  const csv = tableurCsv(
    ["Quand", "Geste", "Boutique", "Détail", "Par", "Adresse", "IP"],
    j.lignes.map((x) => [dateJournal(x.at), libelleAction(x.action), x.boutique?.nom ?? "Plateforme", detail(x), x.acteur_nom ?? x.acteur ?? "", x.acteur ?? "", x.ip ?? ""]),
  );
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Tunis" }).format(new Date());
  const nom = ["journal", choisie?.slug, genre?.cle, du && `du-${du}`, au && `au-${au}`].filter(Boolean).join("-");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="skanecom-${nom}-${jour}.csv"`,
      "cache-control": "private, no-store",
      // Combien le journal en avait : au-delà de 5 000, le fichier s'arrête aux plus récents.
      "x-total": String(j.total),
    },
  });
}
