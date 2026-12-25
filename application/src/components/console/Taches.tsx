import { Icone } from "./Icone";
import { pagesRetenues, passageDit } from "@/lib/console/etat";
import { dateJournal } from "@/lib/console/libelles";
import { ilYa } from "@/lib/console/pilotage";

/* ============================================================================
   LES TÂCHES DE FOND (État technique) — ce qui tourne seul : le passage de
   l'heure (la surveillance), puis les files d'envoi de toutes les boutiques.
   Pour chacune : son rythme, son dernier tour (quand, ce qui est parti, ce
   qui a échoué), sa journée, ce qui attend. Un super-administrateur lance un
   tour à la main.
   ========================================================================== */

type Tour = { debut: string; fin: string; ok: boolean; faits: number; echecs: number; restants: number; detail: string | null; declencheur: "heure" | "console" };
type TacheLue = { tache: "courriels" | "skanfact" | "lettres" | "expirations" | "prix_barres" | "indexnow" | "search_console"; dernier: Tour | null; derniere_heure: string | null; tours_24h: number; faits_24h: number; echecs_24h: number; en_file: number; dus: number };
export type DonneesTaches = {
  taches: TacheLue[];
  surveillance: { debut: string; fin: string | null; declencheur: string; verifies: number; defauts: number } | null;
};
type Niveau = "ok" | "attention" | "panne" | "neutre";

const NOMS: Record<TacheLue["tache"], { nom: string; rythme: string; unite: [string, string]; feminin?: boolean }> = {
  courriels: { nom: "E-mails de commande", rythme: "chaque heure, et à chaque commande", unite: ["e-mail", "e-mails"] },
  skanfact: { nom: "Envois à SkanFact", rythme: "chaque heure, et à chaque geste du backoffice", unite: ["envoi", "envois"] },
  lettres: { nom: "Lettres aux inscrits", rythme: "à l'envoi, puis chaque heure et à chaque page du backoffice de la boutique", unite: ["e-mail", "e-mails"] },
  // Le réglage commande.expiration_heures des boutiques (éteint par défaut) : rien à faire tant qu'aucune ne l'allume.
  expirations: { nom: "Commandes non confirmées annulées d'office", rythme: "chaque heure, pour les boutiques qui l'ont réglé", unite: ["commande", "commandes"], feminin: true },
  // Un dernier jour choisi au lancement (Promotions, Prix barrés) : à minuit, les prix d'avant reviennent.
  prix_barres: { nom: "Prix barrés arrivés à leur dernier jour", rythme: "chaque heure, à minuit pour la plupart", unite: ["opération", "opérations"], feminin: true },
  // Le référencement : Bing prévenu des pages changées ; ce que Google voit de chaque boutique, relevé.
  indexnow: { nom: "Pages changées annoncées à Bing (IndexNow)", rythme: "chaque heure, pour les boutiques référencées", unite: ["page", "pages"], feminin: true },
  search_console: { nom: "Relevés de Google Search Console", rythme: "chaque jour, pour chaque boutique référençable (avec le compte de service de Google), puis les rapports mensuels ; voir Référencement", unite: ["boutique", "boutiques"], feminin: true },
};
/** « dû », « dus », « due », « dues » : l'accord avec l'unité de la tâche. */
const du = (t: TacheLue) => (NOMS[t.tache].feminin ? (t.dus > 1 ? "dues" : "due") : t.dus > 1 ? "dus" : "dû");
const PASTILLE: Record<Niveau, string> = {
  ok: "ui-etat ui-etat-point ui-etat-vert", attention: "ui-etat ui-etat-point ui-etat-ambre",
  panne: "ui-etat ui-etat-point ui-etat-rouge", neutre: "ui-etat ui-etat-point",
};
const n = (x: number, [un, plusieurs]: [string, string]) => `${x.toLocaleString("fr-FR")} ${x > 1 ? plusieurs : un}`;
const DEUX_HEURES = 2 * 3600_000;

/** Ce qu'il faut regarder dans les tâches de fond (pour le verdict en tête de l'État). */
export function pointsTaches(d: DonneesTaches, maintenant: number): { niveau: "attention" | "panne"; texte: string }[] {
  const out: { niveau: "attention" | "panne"; texte: string }[] = [];
  for (const t of d.taches) {
    const nom = NOMS[t.tache].nom;
    if (t.dernier && !t.dernier.ok) out.push({ niveau: "attention", texte: `${nom} : le dernier tour a cassé (« ${t.dernier.detail ?? "sans détail"} »).` });
    if (t.dus && t.derniere_heure && maintenant - new Date(t.derniere_heure).getTime() > DEUX_HEURES) {
      out.push({ niveau: "attention", texte: `${nom} : ${n(t.dus, NOMS[t.tache].unite)} ${du(t)}, et le tour de l'heure ne passe plus.` });
    }
    if (t.echecs_24h) out.push({ niveau: "attention", texte: `${nom} : ${n(t.echecs_24h, ["échec", "échecs"])} ces 24 heures.` });
  }
  return out;
}

function etatDe(t: TacheLue, maintenant: number): { niveau: Niveau; mot: string } {
  if (!t.dernier) return { niveau: "neutre", mot: "Pas encore de tour" };
  if (!t.dernier.ok) return { niveau: "panne", mot: "Le dernier tour a cassé" };
  if (t.dus && t.derniere_heure && maintenant - new Date(t.derniere_heure).getTime() > DEUX_HEURES) return { niveau: "attention", mot: "Muette" };
  if (t.echecs_24h) return { niveau: "attention", mot: "Des échecs" };
  return { niveau: "ok", mot: "En marche" };
}

export function CarteTaches({ d, lents, essai, maintenant, superAdmin, message }: {
  d: DonneesTaches;
  /** Les réponses lentes du dernier passage : dites ici comme plus haut dans la page. */
  lents: number;
  /** Cette console est un environnement d'essai : aucun moteur n'y est prévenu. */
  essai: boolean; maintenant: number; superAdmin: boolean; message: React.ReactNode;
}) {
  const etats = d.taches.map((t) => etatDe(t, maintenant));
  const niveau: Niveau = etats.some((e) => e.niveau === "panne") ? "panne" : etats.some((e) => e.niveau === "attention") ? "attention"
    : etats.every((e) => e.niveau === "neutre") ? "neutre" : "ok";
  const sv = d.surveillance;
  const passage = sv ? passageDit({ verifies: sv.verifies, defauts: sv.defauts, lents }) : null;
  return (
    <section className="carte et-carte et-large" aria-labelledby="t-taches" data-niveau={niveau}>
      <header className="et-tete">
        <h2 id="t-taches" className="carte-titre-icone"><Icone nom="refaire" /> Tâches de fond</h2>
        <span className={PASTILLE[niveau]}>{niveau === "panne" ? "Une tâche casse" : niveau === "attention" ? "À regarder" : niveau === "neutre" ? "Pas encore tournées" : "En marche"}</span>
      </header>
      {message}
      <p className="aide et-alertes-regle">
        Ce qui tourne seul, chaque heure : la surveillance des vitrines, puis les files d&apos;envoi de toutes les boutiques — ce qui
        n&apos;est pas parti à la commande part ici, dans un temps borné ; le reste, au tour suivant. Gardé 14 jours.
      </p>
      <ul className="tf-liste" role="list">
        <li>
          <div className="tf-nom">
            <b>Surveillance des vitrines</b>
            <span className="aide">chaque heure (le déclencheur planifié du Worker)</span>
          </div>
          <div className="tf-tour">
            {sv && passage ? <span className="tf-ligne">{ilYa(sv.debut, maintenant)} · {passage.points}, {passage.defauts ? <b className="et-manque">{passage.defauts}</b> : "aucun défaut"}{passage.lents ? `, ${passage.lents}` : ""}
              <span className="aide"> · {sv.declencheur === "heure" ? "celui de l'heure" : "demandé depuis la console"}</span></span> : <span className="discret">aucun passage</span>}
          </div>
          <div className="tf-etat"><a href="#t-surveillance" className="btn-lien aide">Le détail</a></div>
        </li>
        {d.taches.map((t, i) => {
          const nom = NOMS[t.tache];
          // Bing : ce qui attend l'ouverture ou le vrai domaine d'une boutique n'est pas une file qui bloque.
          const retenues = t.tache === "indexnow" ? pagesRetenues(t, essai) : null;
          const enFile = retenues ? t.en_file - retenues.n : t.en_file;
          const e = !t.dernier && retenues && enFile === 0 ? { niveau: "neutre" as const, mot: "Rien à annoncer" } : etats[i];
          return (
            <li key={t.tache} data-tache={t.tache}>
              <div className="tf-nom">
                <b>{nom.nom}</b>
                <span className="aide">{nom.rythme}</span>
              </div>
              <div className="tf-tour">
                {t.dernier ? (
                  <>
                    <span className="tf-ligne">
                      <span title={`du ${dateJournal(t.dernier.debut)} au ${dateJournal(t.dernier.fin)}`}>{ilYa(t.dernier.debut, maintenant)}</span>
                      {" · "}{t.dernier.faits || t.dernier.echecs ? <>{n(t.dernier.faits, ["parti", "partis"])}{t.dernier.echecs ? <>, <b className="et-manque">{t.dernier.echecs} en échec</b></> : null}</> : "rien de dû"}
                      <span className="aide"> · {t.dernier.declencheur === "heure" ? "celui de l'heure" : "lancé depuis la console"}</span>
                    </span>
                    {t.dernier.detail ? <span className="tf-detail aide">« {t.dernier.detail} »</span> : null}
                  </>
                ) : <span className="discret">{e.mot === "Rien à annoncer" ? "aucune page à annoncer pour l'instant" : "aucun tour encore"}</span>}
                <span className="tf-jour aide">
                  Ces 24 heures : {n(t.tours_24h, ["tour", "tours"])}, {n(t.faits_24h, ["parti", "partis"])}{t.echecs_24h ? `, ${t.echecs_24h} en échec` : ""}
                  {" · "}en file : {enFile ? <b>{n(enFile, nom.unite)}{t.dus ? ` (${t.dus.toLocaleString("fr-FR")} ${du(t)} maintenant)` : ""}</b> : "rien"}
                </span>
                {retenues ? <span className="tf-detail aide">{retenues.dit}.</span> : null}
              </div>
              <div className="tf-etat"><span className={PASTILLE[e.niveau]}>{e.mot}</span></div>
            </li>
          );
        })}
      </ul>
      {superAdmin ? (
        <div className="et-pied">
          <form action="/etat/taches" method="post">
            <button type="submit" className="btn btn-second btn-petit"><Icone nom="refaire" taille={14} /> Faire partir les files maintenant</button>
          </form>
          <p className="aide">Un tour tout de suite, pour toutes les boutiques : ce qui est dû part, le reste attend son heure.</p>
        </div>
      ) : null}
    </section>
  );
}
