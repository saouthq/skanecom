import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { FilTicket } from "@/components/console/FilTicket";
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

const SUITE: Record<ResumeTicket["etat"], string> = {
  ouvert: "SkanEcom a bien reçu votre ticket et vous répond ici ; vous serez prévenu par e-mail.",
  en_cours: "SkanEcom s'en occupe. Vous pouvez ajouter une précision à tout moment.",
  attente: "SkanEcom vous a répondu et attend votre retour pour continuer.",
  resolu: "Ce ticket est résolu. Si ça recommence, répondez ici : il se rouvre, avec tout son historique.",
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
        <p className="tk-suite" data-etat={t.etat}><Icone nom={resolu ? "succes" : t.etat === "attente" ? "message" : "horloge"} taille={15} /> {SUITE[t.etat]}</p>

        <FilTicket messages={messages} pour="boutique" maintenant={maintenant} />

        {peutEcrire ? (
          <form action={`${base}/action`} method="post" encType="multipart/form-data" className="carte tk-repondre" id="repondre">
            <input type="hidden" name="geste" value="repondre" />
            <input type="hidden" name="numero" value={t.numero} />
            <div className="champ">
              <label htmlFor="tk-texte">{resolu ? "Ça recommence ? Répondez pour rouvrir le ticket" : "Votre message"}</label>
              <textarea id="tk-texte" name="texte" rows={4} maxLength={4000} required defaultValue={v.texte ?? ""}
                        placeholder={t.etat === "attente" ? "Votre réponse à SkanEcom" : "Une précision, une nouvelle information"} />
            </div>
            <div className="tk-repondre-pied">
              <label className="tk-joindre">
                <Icone nom="photo" taille={15} /> <span>Joindre une capture</span>
                <input name="capture" type="file" accept="image/jpeg,image/png,image/webp" />
              </label>
              <button type="submit" className="btn btn-primaire">{resolu ? "Rouvrir et envoyer" : "Envoyer"}</button>
            </div>
          </form>
        ) : (
          <p className="message message-attention">En accès support, répondez à ce ticket depuis la console SkanEcom.</p>
        )}

        {peutEcrire && !resolu ? (
          <form action={`${base}/action`} method="post" className="tk-clore">
            <input type="hidden" name="geste" value="resoudre" />
            <input type="hidden" name="numero" value={t.numero} />
            <span className="discret">Le problème est réglé, la réponse vous suffit ?</span>
            <button type="submit" className="btn btn-second"><Icone nom="coche" taille={15} /> C&apos;est réglé</button>
          </form>
        ) : null}
      </div>
    </>
  );
}
