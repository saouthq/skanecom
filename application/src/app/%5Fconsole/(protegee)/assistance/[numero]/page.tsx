import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { FilTicket } from "@/components/console/FilTicket";
import { ChampCapture } from "@/components/console/ChampCapture";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { jourTunis } from "@/lib/console/libelles";
import { adresseGestion } from "@/lib/console/portes";
import { quand } from "@/lib/gestion/libelles";
import { ETAT_CONSOLE, LIBELLE_CATEGORIE, delai, type MessageTicket, type ResumeTicket } from "@/lib/assistance";

/* ============================================================================
   UN TICKET, CÔTÉ SKANECOM — tout son fil (les notes internes comprises), la
   boutique, d'où il a été ouvert, en combien de temps nous avons répondu.
   Répondre dit aussi où en est le ticket : à la boutique de répondre, nous
   continuons, ou c'est résolu. Une note interne ne sort jamais d'ici.
   ========================================================================== */

type Detail = {
  ticket: ResumeTicket & { page: string | null; pris_par: string | null; premiere_reponse_le: string | null; vu_boutique_le: string | null };
  boutique: { id: string; slug: string; nom: string; statut: string; autres: number };
  messages: MessageTicket[];
};

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: `Ticket n° ${(await params).numero}` };
}

export default async function TicketConsole({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; texte?: string }>;
}) {
  const { user } = await exigeAdmin();
  const [{ numero }, v] = await Promise.all([params, searchParams]);
  const n = /^\d{1,9}$/.test(numero) ? Number(numero) : 0;
  if (!n) notFound();
  const { data, error } = await clientService().rpc("console_ticket", { p_acteur: user.id, p_numero: n });
  if (error) {
    if (error.hint === "ticket") notFound();
    throw new Error(`Ticket illisible : ${error.message}`);
  }
  const { ticket: t, boutique, messages } = data as Detail;
  const etat = ETAT_CONSOLE[t.etat];
  const maintenant = new Date();
  const resolu = t.etat === "resolu";
  const gestion = adresseGestion();
  const luParLaBoutique = t.dernier_cote === "skanecom" && t.vu_boutique_le && t.vu_boutique_le >= t.dernier_le;

  return (
    <>
      <EnTetePage
        avant={<Link href={resolu ? "/assistance?vue=resolus" : t.etat === "attente" ? "/assistance?vue=attente" : "/assistance"}><Icone nom="retour" taille={14} /> Assistance</Link>}
        titre={t.sujet}
        description={
          <span className="tk-meta">
            <Link className="tk-boutique" href={`/boutiques/${boutique.slug}`}>{boutique.nom}</Link>
            <span className="tk-numero tabular-nums">Ticket n° {t.numero}</span>
            <span className={`ui-etat ui-etat-point ${etat.classe}`}>{etat.libelle}</span>
            {t.bloquant && !resolu ? <span className="ui-etat ui-etat-rouge">Bloquant</span> : null}
            <span className="ui-etat">{LIBELLE_CATEGORIE[t.categorie]}</span>
          </span>
        }
        actions={resolu ? undefined : (
          <form action="/assistance/etat" method="post" className="tk-gestes">
            <input type="hidden" name="numero" value={t.numero} />
            {t.etat === "ouvert" ? <button type="submit" name="geste" value="pris" className="btn btn-second"><Icone nom="personne" taille={15} /> Je m&apos;en occupe</button> : null}
            <button type="submit" name="geste" value="resolu" className="btn btn-second"><Icone nom="coche" taille={15} /> Marquer résolu</button>
          </form>
        )}
      />
      <div className="tk-cadre">
        <div className="tk-page">
          {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
          {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}

          <FilTicket messages={messages} pour="skanecom" maintenant={maintenant} numero={t.numero} fichiers="/assistance/fichier?message=" />

          {resolu ? (
            /* Résolu : plus rien à écrire à la boutique. On rouvre pour lui répondre ; une note interne reste possible. */
            <section className="carte tk-clos" aria-label="Ticket résolu" id="repondre">
              <p className="tk-clos-etat">
                <Icone nom="succes" taille={18} />
                <span><strong>Ticket résolu.</strong> {boutique.nom} peut le rouvrir en y répondant ; pour lui écrire, rouvrez-le.</span>
              </p>
              <div className="tk-clos-gestes">
                <form action="/assistance/etat" method="post">
                  <input type="hidden" name="numero" value={t.numero} />
                  <button type="submit" name="geste" value="rouvert" className="btn btn-second"><Icone nom="defaire" taille={15} /> Rouvrir le ticket</button>
                </form>
                <details className="tk-plus" open={Boolean(v.texte) || undefined}>
                  <summary className="btn btn-second"><Icone nom="cle" taille={14} /> Ajouter une note interne</summary>
                  <form action="/assistance/repondre" method="post" className="tk-note-form">
                    <input type="hidden" name="numero" value={t.numero} />
                    <input type="hidden" name="boutique" value={boutique.slug} />
                    <input type="hidden" name="interne" value="1" />
                    <div className="champ">
                      <label htmlFor="tk-texte">Votre note pour l&apos;équipe SkanEcom</label>
                      <textarea id="tk-texte" name="texte" rows={3} maxLength={4000} required defaultValue={v.texte ?? ""} aria-describedby="tk-note-aide" />
                      <span className="aide" id="tk-note-aide">La boutique ne la voit pas et n&apos;est pas prévenue ; le ticket reste résolu.</span>
                    </div>
                    <button type="submit" className="btn btn-primaire">Enregistrer la note</button>
                  </form>
                </details>
              </div>
            </section>
          ) : (
            <form action="/assistance/repondre" method="post" encType="multipart/form-data" className="carte tk-repondre" id="repondre">
              <input type="hidden" name="numero" value={t.numero} />
              <input type="hidden" name="boutique" value={boutique.slug} />
              {/* Ce qu'on écrit : une réponse que la boutique lit, ou une note qui reste chez SkanEcom. */}
              <div className="tk-mode" role="radiogroup" aria-label="Ce que vous écrivez">
                <label><input type="radio" name="interne" value="" defaultChecked /><Icone nom="message" taille={15} /> <span>Réponse<span className="tk-mode-long"> à la boutique</span></span></label>
                <label><input type="radio" name="interne" value="1" /><Icone nom="cle" taille={15} /> <span>Note interne</span></label>
              </div>
              <div className="champ">
                <label htmlFor="tk-texte">
                  <span className="tk-si-reponse">Votre réponse à {boutique.nom}</span>
                  <span className="tk-si-note">Votre note pour l&apos;équipe SkanEcom</span>
                </label>
                <textarea id="tk-texte" name="texte" rows={5} maxLength={4000} required defaultValue={v.texte ?? ""} aria-describedby="tk-texte-aide" />
                <span className="aide" id="tk-texte-aide">
                  <span className="tk-si-reponse">{boutique.nom} la lit dans son backoffice et reçoit un e&#8209;mail. Une CIN ne se demande pas ici : le propriétaire la donne, protégée, dans son Abonnement.</span>
                  <span className="tk-si-note">La boutique ne la voit pas et n&apos;est pas prévenue ; l&apos;état du ticket ne change pas.</span>
                </span>
              </div>
              <fieldset className="tk-apres tk-si-reponse">
                <legend>Ensuite</legend>
                <div className="tk-apres-choix">
                  <label className="tk-puce"><input type="radio" name="etat" value="attente" defaultChecked /> <span>À la boutique de répondre</span></label>
                  <label className="tk-puce"><input type="radio" name="etat" value="en_cours" /> <span>Je continue à m&apos;en occuper</span></label>
                  <label className="tk-puce"><input type="radio" name="etat" value="resolu" /> <span>C&apos;est résolu</span></label>
                </div>
              </fieldset>
              <div className="tk-repondre-pied">
                <span className="tk-si-reponse"><ChampCapture /></span>
                <button type="submit" className="btn btn-primaire">
                  <span className="tk-si-reponse">Envoyer à la boutique</span>
                  <span className="tk-si-note">Enregistrer la note</span>
                </button>
              </div>
            </form>
          )}
        </div>

        <aside className="carte tk-fiche" aria-label="Le ticket en bref">
          <dl>
            <div><dt>Ouvert</dt><dd>{quand(t.ouvert_le, maintenant)}{t.origine === "skanecom" ? " par SkanEcom" : ""}</dd></div>
            <div><dt>Par</dt><dd className="tk-coupe">{t.ouvert_par ?? "un ancien membre"}</dd></div>
            {t.page ? (
              <div><dt>Depuis la page</dt><dd className="tk-coupe">{gestion ? <a href={`${gestion}${t.page}`} target="_blank" rel="noopener">{t.page}</a> : t.page}</dd></div>
            ) : null}
            <div><dt>Suivi par</dt><dd className="tk-coupe">{t.pris_par ?? "personne encore"}</dd></div>
            <div>
              <dt>Première réponse</dt>
              <dd>{t.premiere_reponse_le ? (t.origine === "skanecom" ? "à l'ouverture" : `en ${delai(t.ouvert_le, t.premiere_reponse_le)}`) : `attendue depuis ${delai(t.ouvert_le, maintenant.toISOString())}`}</dd>
            </div>
            {t.resolu_le ? <div><dt>Résolu</dt><dd>{quand(t.resolu_le, maintenant)} · en {delai(t.ouvert_le, t.resolu_le)}</dd></div> : null}
            {t.dernier_cote === "skanecom" ? <div><dt>Notre dernier message</dt><dd>{luParLaBoutique ? "lu par la boutique" : "pas encore lu"}</dd></div> : null}
          </dl>
          {/* « Je vous réponds le 30 » : la promesse se note ici, et revient d'elle-même ce jour-là. */}
          <form action={`/boutiques/${boutique.slug}/notes`} method="post" className="tk-rappel">
            <input type="hidden" name="geste" value="ajouter" />
            <input type="hidden" name="boutique_id" value={boutique.id} />
            <input type="hidden" name="ticket" value={t.numero} />
            <input type="hidden" name="texte" value={`Ticket n° ${t.numero} : ${t.sujet}`} />
            <div className="champ">
              <label htmlFor="tk-rappel">Me le rappeler le</label>
              <span className="tk-rappel-rang">
                <input id="tk-rappel" type="date" name="rappel" className="entree" required min={jourTunis()} />
                <button type="submit" className="btn btn-second btn-petit">Poser</button>
              </span>
            </div>
          </form>
          <p className="tk-fiche-liens">
            <Link href={`/assistance?boutique=${boutique.slug}`}>Les tickets de {boutique.nom}{boutique.autres ? ` (${boutique.autres} autre${boutique.autres > 1 ? "s" : ""} en cours)` : ""}</Link>
            <Link href={`/boutiques/${boutique.slug}/support`}>Ouvrir un accès support</Link>
          </p>
        </aside>
      </div>
    </>
  );
}
