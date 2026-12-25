import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Pagination } from "@/components/console/Pagination";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import type { DonneesFormules } from "@/lib/console/formules";
import { age, quand } from "@/lib/gestion/libelles";
import { CATEGORIES, ETAT_CONSOLE, LIBELLE_CATEGORIE, type ResumeTicket } from "@/lib/assistance";
import { Liste } from "@/components/console/Liste";
import { nomsEnListe } from "@/lib/console/libelles";

export const metadata: Metadata = { title: "Assistance" };

const PAR_PAGE = 50;

/* ============================================================================
   L'ASSISTANCE, CÔTÉ SKANECOM — la file des tickets de toutes les boutiques.
   « À traiter » : le bloquant d'abord, puis celui qui attend depuis le plus
   longtemps. « Attend la boutique » : nous avons répondu. « Résolus ». Un
   ticket peut aussi s'ouvrir d'ici, pour une boutique qui a appelé ou écrit
   ailleurs : la trace existe alors des deux côtés (migration …_tickets.sql).
   ========================================================================== */

type Ligne = ResumeTicket & { boutique: { slug: string; nom: string }; pris_par: string | null };
type File = { boutique: { slug: string; nom: string } | null; compteurs: Record<"a_traiter" | "attente" | "resolus", number>; total: number; tickets: Ligne[] };

const VUES = [
  { cle: "a_traiter", libelle: "À traiter", vide: "Rien n'attend : aucune boutique n'a de ticket en cours chez nous." },
  { cle: "attente", libelle: "Attend la boutique", vide: "Aucun ticket n'attend une réponse de la boutique." },
  { cle: "resolus", libelle: "Résolus", vide: "Aucun ticket résolu pour l'instant." },
] as const;

export default async function AssistanceConsole({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; boutique?: string; page?: string; ok?: string; erreur?: string; sujet?: string; texte?: string; pour?: string; categorie?: string }>;
}) {
  const { user } = await exigeAdmin();
  const v = await searchParams;
  const vue = VUES.find((x) => x.cle === v.vue) ?? VUES[0];
  const page = Math.max(1, Number.parseInt(v.page ?? "1", 10) || 1);
  const service = clientService();
  const [{ data, error }, { data: df }] = await Promise.all([
    service.rpc("console_tickets", { p_acteur: user.id, p_vue: vue.cle, p_boutique: v.boutique || null, p_limite: PAR_PAGE, p_decalage: (page - 1) * PAR_PAGE }),
    service.rpc("console_formules", { p_acteur: user.id }),
  ]);
  if (error) throw new Error(`Assistance illisible : ${error.message}`);
  const file = data as File;
  const boutiques = ((df ?? { boutiques: [] }) as DonneesFormules).boutiques
    .filter((b) => b.statut !== "fermee")
    .sort((a, b) => Number(a.demonstration) - Number(b.demonstration) || a.nom.localeCompare(b.nom, "fr"));
  const maintenant = new Date();
  const lien = (cle: string, n = 1) => `/assistance?${new URLSearchParams({ ...(cle === "a_traiter" ? {} : { vue: cle }), ...(file.boutique ? { boutique: file.boutique.slug } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`.replace(/\?$/, "");
  const pages = Math.max(1, Math.ceil(file.total / PAR_PAGE));
  if (page > pages) redirect(lien(vue.cle, pages));
  const formulaireOuvert = Boolean(v.pour || v.sujet || v.texte);

  return (
    <>
      <EnTetePage
        titre="Assistance"
        description="Les tickets des boutiques : ce qu'elles nous écrivent depuis leur backoffice, ce que nous répondons, et ce qui a été fait. Le bloquant d'abord, puis le plus ancien."
      />
      {v.ok ? <p className="message message-succes tk-annonce" role="status">{v.ok}</p> : null}
      {v.erreur ? <p className="message message-erreur tk-annonce" role="alert">{v.erreur}</p> : null}

      <details className="carte tk-ouvrir" open={formulaireOuvert || undefined}>
        <summary><Icone nom="plus" taille={15} /> Ouvrir un ticket pour une boutique <span className="discret">— elle a appelé, écrit sur WhatsApp, ou nous avons vu le problème avant elle</span></summary>
        <form action="/assistance/ouvrir" method="post" className="formulaire">
          <div className="tk-ouvrir-rang">
            <div className="champ">
              <label htmlFor="tk-pour">Boutique</label>
              <Liste id="tk-pour" name="boutique" required defaultValue={v.pour ?? file.boutique?.slug ?? ""}>
                <option value="" disabled>Choisir…</option>
                {boutiques.map((b) => <option key={b.id} value={b.slug}>{nomsEnListe(boutiques)(b)}</option>)}
              </Liste>
            </div>
            <div className="champ">
              <label htmlFor="tk-categorie">Catégorie</label>
              <Liste id="tk-categorie" name="categorie" defaultValue={v.categorie ?? "probleme"}>
                {CATEGORIES.map((c) => <option key={c.cle} value={c.cle}>{c.court}</option>)}
              </Liste>
            </div>
          </div>
          <div className="champ">
            <label htmlFor="tk-sujet">Le sujet, en une ligne</label>
            <input id="tk-sujet" name="sujet" required minLength={3} maxLength={140} defaultValue={v.sujet ?? ""} autoComplete="off" />
          </div>
          <div className="champ">
            <label htmlFor="tk-texte">Ce qui a été dit ou constaté</label>
            <textarea id="tk-texte" name="texte" required rows={4} maxLength={4000} defaultValue={v.texte ?? ""} aria-describedby="tk-texte-aide" />
            <span className="aide" id="tk-texte-aide">La boutique lit ce message dans son backoffice, et sa direction est prévenue par e-mail. Le ticket naît pris en charge par vous.</span>
          </div>
          <div className="carte-pied">
            <button type="submit" className="btn btn-primaire">Ouvrir le ticket</button>
          </div>
        </form>
      </details>

      {file.boutique ? (
        <p className="tk-filtre">
          <span className="ui-etat"><Icone nom="boutique" taille={12} /> {file.boutique.nom}</span>
          <Link href={vue.cle === "a_traiter" ? "/assistance" : `/assistance?vue=${vue.cle}`}>Voir toutes les boutiques</Link>
        </p>
      ) : null}

      <nav className="onglets" aria-label="La file des tickets">
        {VUES.map((x) => (
          <Link key={x.cle} href={lien(x.cle)} aria-current={x.cle === vue.cle ? "page" : undefined}>
            {x.libelle}
            <span className="compte-onglet">{file.compteurs[x.cle]}</span>
          </Link>
        ))}
      </nav>

      {file.tickets.length === 0 ? (
        <div className="vide">
          <span className="vide-icone"><Icone nom={vue.cle === "a_traiter" ? "succes" : "support"} taille={20} /></span>
          <strong>Rien ici</strong>
          <p>{vue.vide}</p>
        </div>
      ) : (
        <ul className="tk-liste" role="list">
          {file.tickets.map((t) => {
            const etat = ETAT_CONSOLE[t.etat];
            return (
              <li key={t.numero}>
                <Link href={`/assistance/${t.numero}`} className="carte tk-carte" data-etat={t.etat} data-non-lu={t.non_lu ? "" : undefined} data-bloquant={t.bloquant && t.etat !== "resolu" ? "" : undefined}>
                  <span className="tk-carte-tete">
                    <span className="tk-numero tabular-nums">n° {t.numero}</span>
                    <strong className="tk-boutique">{t.boutique.nom}</strong>
                    <span className={`ui-etat ui-etat-point ${etat.classe}`}>{etat.libelle}</span>
                    {t.bloquant && t.etat !== "resolu" ? <span className="ui-etat ui-etat-rouge">Bloquant</span> : null}
                    <span className="ui-etat">{LIBELLE_CATEGORIE[t.categorie]}</span>
                  </span>
                  <strong className="tk-sujet">{t.sujet}</strong>
                  {t.extrait ? <span className="tk-extrait"><b>{t.dernier_cote === "skanecom" ? "Nous : " : ""}</b>{t.extrait}</span> : null}
                  <span className="tk-carte-pied discret text-petit">
                    {t.non_lu ? <span className="tk-a-lire">Non lu</span> : null}
                    <span title={quand(t.dernier_le, maintenant)}>
                      {t.etat === "resolu" && t.resolu_le ? `Résolu ${quand(t.resolu_le, maintenant)}`
                        : t.dernier_cote === "boutique" ? `La boutique attend depuis ${age(t.dernier_le, maintenant).replace("il y a ", "")}`
                        : `Notre dernier message ${age(t.dernier_le, maintenant)}`}
                    </span>
                    <span>{t.messages} message{t.messages > 1 ? "s" : ""}</span>
                    {t.pris_par ? <span>Suivi par {t.pris_par}</span> : <span>Personne ne l&apos;a encore pris</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={page} pages={pages} total={file.total} parPage={PAR_PAGE} lien={(n) => lien(vue.cle, n)} unite={["ticket", "tickets"]} />
    </>
  );
}
