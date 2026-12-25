import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Urgent } from "@/components/console/Appeler";
import { contactSkanEcom } from "@/lib/console/joindre";
import { Pagination } from "@/components/console/Pagination";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { age, quand } from "@/lib/gestion/libelles";
import { ETAT_BOUTIQUE, LIBELLE_CATEGORIE, type ResumeTicket } from "@/lib/assistance";

export const metadata: Metadata = { title: "Assistance" };

const PAR_PAGE = 50;

/* ============================================================================
   L'ASSISTANCE — les tickets de la boutique avec SkanEcom : un problème, une
   question, une idée. Chaque ticket garde le fil des échanges et ses étapes
   (envoyé, pris en charge, à vous de répondre, résolu). En tête, ceux où
   SkanEcom attend une réponse. Toute l'équipe les voit et peut en ouvrir ;
   ceux de l'abonnement, la direction seulement (migration …_tickets.sql).
   ========================================================================== */

type Liste = { direction: boolean; peut_ecrire: boolean; compteurs: { en_cours: number; resolus: number }; total: number; tickets: ResumeTicket[] };

const VUES = [
  { cle: "en_cours", libelle: "En cours" },
  { cle: "resolus", libelle: "Résolus" },
] as const;

export default async function Assistance({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ vue?: string; page?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const vue = VUES.find((v) => v.cle === recherche.vue) ?? VUES[0];
  const page = Math.max(1, Number.parseInt(recherche.page ?? "1", 10) || 1);
  const [{ data, error }, contact] = await Promise.all([
    (await clientSession()).rpc("gestion_tickets", {
      p_boutique_id: boutique.boutique_id, p_vue: vue.cle, p_limite: PAR_PAGE, p_decalage: (page - 1) * PAR_PAGE,
    }),
    contactSkanEcom(),
  ]);
  if (error) throw new Error(`Assistance illisible : ${error.message}`);
  const liste = data as Liste;
  const base = `/gestion/${slug}/assistance`;
  const maintenant = new Date();
  const pages = Math.max(1, Math.ceil(liste.total / PAR_PAGE));
  if (page > pages) redirect(`${base}?vue=${vue.cle}${pages > 1 ? `&page=${pages}` : ""}`);
  const jamais = liste.compteurs.en_cours + liste.compteurs.resolus === 0;

  return (
    <>
      <EnTetePage
        titre="Assistance"
        description="Un problème, une question, une idée : écrivez à SkanEcom. Chaque ticket garde la trace de ce qui a été dit et fait, pour vous comme pour nous."
        actions={liste.peut_ecrire ? <Link className="btn btn-primaire" href={`${base}/nouveau`}><Icone nom="plus" /> Nouveau ticket</Link> : undefined}
      />
      <Urgent contact={contact} quand="Votre vitrine ne s'ouvre plus, vos commandes sont bloquées" />
      {recherche.ok ? <p className="message message-succes tk-annonce" role="status">{recherche.ok}</p> : null}
      {recherche.erreur ? <p className="message message-erreur tk-annonce" role="alert">{recherche.erreur}</p> : null}
      {liste.peut_ecrire ? null : (
        <p className="message message-attention tk-annonce">Vous êtes en accès support : vous lisez les tickets de la boutique, et vous y répondez depuis la console SkanEcom.</p>
      )}

      {jamais ? (
        <div className="vide bo-vide">
          <span className="vide-icone"><Icone nom="support" taille={20} /></span>
          <strong>Aucun ticket pour l&apos;instant</strong>
          <p>Quelque chose ne marche pas, vous cherchez comment faire, il vous manque une fonction ? Ouvrez un ticket : SkanEcom vous répond ici, et par e-mail.</p>
          {liste.peut_ecrire ? <Link className="btn btn-primaire" href={`${base}/nouveau`}><Icone nom="plus" /> Ouvrir mon premier ticket</Link> : null}
        </div>
      ) : (
        <>
          <nav className="onglets bo-etapes" aria-label="Tickets en cours ou résolus">
            {VUES.map((v) => (
              <Link key={v.cle} href={v.cle === "en_cours" ? base : `${base}?vue=${v.cle}`} aria-current={v.cle === vue.cle ? "page" : undefined}>
                {v.libelle}
                <span className="compte-onglet">{liste.compteurs[v.cle]}</span>
              </Link>
            ))}
          </nav>
          {liste.tickets.length === 0 ? (
            <div className="vide bo-vide">
              <span className="vide-icone"><Icone nom={vue.cle === "en_cours" ? "succes" : "support"} taille={20} /></span>
              <strong>{vue.cle === "en_cours" ? "Rien en cours" : "Aucun ticket résolu"}</strong>
              <p>{vue.cle === "en_cours" ? "Tous vos tickets sont résolus." : "Les tickets résolus se rangent ici : on peut toujours les relire, et les rouvrir en y répondant."}</p>
            </div>
          ) : (
            <ul className="tk-liste" role="list">
              {liste.tickets.map((t) => {
                const etat = ETAT_BOUTIQUE[t.etat];
                return (
                  <li key={t.numero}>
                    <Link href={`${base}/${t.numero}`} className="carte tk-carte" data-etat={t.etat} data-non-lu={t.non_lu ? "" : undefined}>
                      <span className="tk-carte-tete">
                        <span className="tk-numero tabular-nums">n° {t.numero}</span>
                        <span className={`ui-etat ui-etat-point ${etat.classe}`}>{etat.libelle}</span>
                        {t.bloquant && t.etat !== "resolu" ? <span className="ui-etat ui-etat-rouge">Bloquant</span> : null}
                        <span className="ui-etat">{LIBELLE_CATEGORIE[t.categorie]}</span>
                      </span>
                      <strong className="tk-sujet">{t.sujet}</strong>
                      {t.extrait ? (
                        <span className="tk-extrait">
                          <b>{t.dernier_cote === "skanecom" ? "SkanEcom : " : ""}</b>{t.extrait}
                        </span>
                      ) : null}
                      <span className="tk-carte-pied discret text-petit">
                        {t.non_lu ? <span className="tk-a-lire">Nouveau message</span> : null}
                        <span title={quand(t.dernier_le, maintenant)}>{t.etat === "resolu" && t.resolu_le ? `Résolu ${quand(t.resolu_le, maintenant)}` : `Dernier message ${age(t.dernier_le, maintenant)}`}</span>
                        <span>{t.messages} message{t.messages > 1 ? "s" : ""}</span>
                        {t.origine === "skanecom" ? <span>Ouvert par SkanEcom</span> : t.ouvert_par ? <span>Ouvert par {t.ouvert_par}</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <Pagination page={page} pages={pages} total={liste.total} parPage={PAR_PAGE}
                      lien={(n) => `${base}?vue=${vue.cle}${n > 1 ? `&page=${n}` : ""}`} unite={["ticket", "tickets"]} />
        </>
      )}
    </>
  );
}
