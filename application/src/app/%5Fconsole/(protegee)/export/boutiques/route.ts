import { acces } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { ipDe, vers } from "@/lib/console/http";
import { LIBELLES_STATUT, POUR_EQUIPE } from "@/lib/console/libelles";
import { tableurCsv } from "@/lib/gestion/export";
import { formateMontant } from "@/lib/prix";
import { SANS_FORMULE } from "@/lib/console/formules";
import { filtreBoutiques, lisFiltres, trieBoutiques } from "@/lib/console/accueil";
import { chargeAccueil } from "@/lib/console/accueil-serveur";
import { titreEtape } from "@/lib/console/pilotage";
import { numeroLisible } from "@/lib/legal";

type Contact = { id: string; nom: string | null; telephone: string | null; whatsapp: string | null; email: string | null; matricule: string | null; ttc?: number | null; prix: number | null; reste: string | null };

/* ============================================================================
   EXPORTER LA LISTE DES BOUTIQUES — /export/boutiques?<les filtres de
   l'accueil> : ce que montre l'accueil, dans son ordre, une ligne par
   boutique. L'export se trace.
   ========================================================================== */

export const dynamic = "force-dynamic";

const jour = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" }).format(new Date(iso));

export async function GET(req: Request) {
  const a = await acces();
  if (a.etat === "anonyme") return vers("/connexion");
  if (a.etat === "aal1") return vers("/double-authentification");
  if (a.etat !== "ok") return vers("/refuse");

  const [{ boutiques, formules, signaux }, { data: dc }] = await Promise.all([
    chargeAccueil(a.user.id), clientService().rpc("console_contacts", { p_acteur: a.user.id }),
  ]);
  const contacts = new Map(((dc ?? []) as Contact[]).map((c) => [c.id, c]));
  const f = lisFiltres(Object.fromEntries(new URL(req.url).searchParams), formules.formules.map((x) => x.code));
  const noms = new Map(formules.formules.map((x) => [x.code, x.nom]));
  const codeFormuleDe = new Map(formules.boutiques.map((x) => [x.id, x.formule]));
  const lignes = trieBoutiques(filtreBoutiques(boutiques, f, codeFormuleDe), f.tri, signaux);
  const filtres = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  await clientService(ipDe(req)).rpc("console_tracer_export", { p_acteur: a.user.id, p_quoi: "boutiques", p_filtres: filtres });

  const csv = tableurCsv(
    ["Boutique", "Identifiant", "Domaine", "Statut", "Démonstration", "Formule", "Créée le", "Mise en place", "Prochaine étape",
     "À confirmer", "Commandes 7 jours", "Encaissé 7 jours (TND)", "Produits", "En vitrine", "Équipe",
     // Pour facturer et appeler en fin de mois (alpha).
     "Contact", "Téléphone", "WhatsApp", "E-mail", "Matricule fiscal", "Prix mensuel HT (TND)", "Prix mensuel TTC (TND)", "Reste dû SkanFact (TND)"],
    lignes.map((b) => {
      const code = codeFormuleDe.get(b.id);
      const c = contacts.get(b.id);
      const tel = (n: string | null | undefined) => (n ? numeroLisible(n) : "");
      return [
        b.nom, b.slug, b.hote ?? "", b.pour_equipe ? POUR_EQUIPE : LIBELLES_STATUT[b.statut] ?? b.statut, b.demonstration ? "oui" : "non",
        code ? noms.get(code) ?? code : SANS_FORMULE, jour(b.creee_le),
        `${b.mise_en_place.faites}/${b.mise_en_place.total}`, titreEtape(b.mise_en_place.prochaine) ?? "",
        String(b.commandes.a_confirmer), String(b.commandes.semaine), formateMontant(b.commandes.encaisse_semaine),
        String(b.produits), String(b.publies), String(b.equipe),
        c?.nom ?? "", tel(c?.telephone), tel(c?.whatsapp), c?.email ?? "", c?.matricule ?? "",
        c?.prix === null || c?.prix === undefined ? "" : formateMontant(c.prix), c?.ttc === null || c?.ttc === undefined ? "" : formateMontant(c.ttc), c?.reste ? c.reste.replace(".", ",") : "",
      ];
    }),
  );
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date());
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="skanecom-boutiques-${date}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
