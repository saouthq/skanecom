import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { FilTicket } from "@/components/console/FilTicket";
import { ChampCapture } from "@/components/console/ChampCapture";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { quand } from "@/lib/gestion/libelles";
import { ETAT_BOUTIQUE, LIBELLE_CATEGORIE, type MessageTicket, type ResumeTicket } from "@/lib/assistance";

/* ============================================================================
   UN TICKET — son fil (les messages de l'équipe, les réponses de SkanEcom,
   les étapes), et de quoi répondre. Répondre à un ticket résolu le rouvre ;
   « C'est réglé » le clôt. L'ouvrir le marque lu (gestion_ticket).
   ========================================================================== */

type Detail = { ticket: ResumeTicket & { page: string | null; pris: boolean }; peut_ecrire: boolean; messages: MessageTicket[] };

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: `Ticket n° ${(await params).numero}` };
}

const SUITE: Record<Exclude<ResumeTicket["etat"], "resolu">, string> = {
  ouvert: "SkanEcom a bien reçu votre ticket et vous répond ici ; vous serez prévenu par e-mail.",
  en_cours: "SkanEcom s'en occupe. Vous pouvez ajouter une précision à tout moment.",
  attente: "SkanEcom vous a répondu et attend votre retour pour continuer.",
};

export default async function Ticket({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; numero: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; texte?: string }>;
}) {
  const [{ slug, numero }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const n = /^\d{1,9}$/.test(numero) ? Number(numero) : 0;
  if (!n) notFound();
  const { data, error } = await (await clientSession()).rpc("gestion_ticket", { p_boutique_id: boutique.boutique_id, p_numero: n });
  if (error) {
    if (error.hint === "ticket") notFound();
    // Celui d'un collègue : l'assistance, et le bandeau qui dit à qui il est réservé.
    if (error.hint === "ticket_reserve") redirect(`/gestion/${slug}/assistance?reserve=ticket`);
    throw new Error(`Ticket illisible : ${error.message}`);
  }
  const { ticket: t, messages, peut_ecrire: peutEcrire } = data as Detail;
  const base = `/gestion/${slug}/assistance`;
  const etat = ETAT_BOUTIQUE[t.etat];
  const maintenant = new Date();
  const resolu = t.etat === "resolu";

  return (
    <>
      <EnTetePage
        avant={<Link href={resolu ? `${base}?vue=resolus` : base}><Icone nom="retour" taille={14} /> Assistance</Link>}
        titre={t.sujet}
        description={
          <span className="tk-meta">
            <span className="tk-numero tabular-nums">Ticket n° {t.numero}</span>
            <span className={`ui-etat ui-etat-point ${etat.classe}`}>{etat.libelle}</span>
            {t.bloquant && !resolu ? <span className="ui-etat ui-etat-rouge">Bloquant</span> : null}
            <span className="ui-etat">{LIBELLE_CATEGORIE[t.categorie]}</span>
            <span className="discret">Ouvert {quand(t.ouvert_le, maintenant)}{t.origine === "skanecom" ? " par SkanEcom" : t.ouvert_par ? ` par ${t.ouvert_par}` : ""}</span>
          </span>
        }
      />
      <div className="tk-page">
        {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        {resolu ? null : <p className="tk-suite" data-etat={t.etat}><Icone nom={t.etat === "attente" ? "message" : "horloge"} taille={15} /> {SUITE[t.etat as keyof typeof SUITE]}</p>}

        <FilTicket messages={messages} pour="boutique" maintenant={maintenant} fichiers={`${base}/fichier?ticket=${t.numero}&message=`} />

        {!peutEcrire ? (
          <p className="message message-attention">En accès support, répondez à ce ticket depuis la console SkanEcom.</p>
        ) : resolu ? (
          /* Résolu : la réponse reste possible, et rouvre le ticket. SkanEcom écrivait « dites-moi : prête »
             sur un ticket résolu, sans case pour répondre (alpha, 23/12). */
          <section className="carte tk-clos" aria-label="Ticket résolu" id="repondre">
            <p className="tk-clos-etat">
              <Icone nom="succes" taille={18} />
              <span><strong>Ticket résolu.</strong> Il reste ici, avec tout son historique.</span>
            </p>
            <details className="tk-plus" open={Boolean(v.erreur || v.texte) || undefined}>
              <summary className="btn btn-second"><Icone nom="message" taille={15} /> Répondre</summary>
              <form action={`${base}/action`} method="post" encType="multipart/form-data" className="tk-note-form">
                <input type="hidden" name="geste" value="repondre" />
                <input type="hidden" name="numero" value={t.numero} />
                <div className="champ">
                  <label htmlFor="tk-texte">Votre réponse</label>
                  <textarea id="tk-texte" name="texte" rows={4} maxLength={4000} required defaultValue={v.texte ?? ""} placeholder="Une question, une précision, un problème qui revient" />
                  <span className="aide">Le ticket se rouvre : SkanEcom est prévenu.</span>
                </div>
                <div className="tk-repondre-pied">
                  <ChampCapture />
                  <button type="submit" className="btn btn-primaire">Envoyer</button>
                </div>
              </form>
            </details>
          </section>
        ) : (
          <>
            <form action={`${base}/action`} method="post" encType="multipart/form-data" className="carte tk-repondre" id="repondre">
              <input type="hidden" name="geste" value="repondre" />
              <input type="hidden" name="numero" value={t.numero} />
              <div className="champ">
                <label htmlFor="tk-texte">Votre message</label>
                <textarea id="tk-texte" name="texte" rows={4} maxLength={4000} required defaultValue={v.texte ?? ""}
                          placeholder={t.etat === "attente" ? "Votre réponse à SkanEcom" : "Une précision, une nouvelle information"} />
              </div>
              <div className="tk-repondre-pied">
                <ChampCapture />
                <button type="submit" className="btn btn-primaire">Envoyer</button>
              </div>
            </form>
            <form action={`${base}/action`} method="post" className="tk-clore">
              <input type="hidden" name="geste" value="resoudre" />
              <input type="hidden" name="numero" value={t.numero} />
              <span className="discret">Le problème est réglé, la réponse vous suffit ?</span>
              <button type="submit" className="btn btn-second"><Icone nom="coche" taille={15} /> C&apos;est réglé</button>
            </form>
          </>
        )}
      </div>
    </>
  );
}
