import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { FilTicket } from "@/components/console/FilTicket";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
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
            <span className="tk-numero tabular-nums">Ticket n° {t.numero}</span>
            <span className={`ui-etat ui-etat-point ${etat.classe}`}>{etat.libelle}</span>
            {t.bloquant && !resolu ? <span className="ui-etat ui-etat-rouge">Bloquant</span> : null}
            <span className="ui-etat">{LIBELLE_CATEGORIE[t.categorie]}</span>
          </span>
        }
        actions={
          <form action="/assistance/etat" method="post" className="tk-gestes">
            <input type="hidden" name="numero" value={t.numero} />
            {t.etat === "ouvert" ? <button type="submit" name="geste" value="pris" className="btn btn-second"><Icone nom="personne" taille={15} /> Je m&apos;en occupe</button> : null}
            {resolu
              ? <button type="submit" name="geste" value="rouvert" className="btn btn-second"><Icone nom="defaire" taille={15} /> Rouvrir</button>
              : <button type="submit" name="geste" value="resolu" className="btn btn-second"><Icone nom="coche" taille={15} /> Marquer résolu</button>}
          </form>
        }
      />
      <div className="tk-cadre">
        <div className="tk-page">
          {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
          {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}

          <FilTicket messages={messages} pour="skanecom" maintenant={maintenant} />

          <form action="/assistance/repondre" method="post" encType="multipart/form-data" className="carte tk-repondre" id="repondre">
            <input type="hidden" name="numero" value={t.numero} />
            <input type="hidden" name="boutique" value={boutique.slug} />
            <div className="champ">
              <label htmlFor="tk-texte">Votre réponse à {boutique.nom}</label>
              <textarea id="tk-texte" name="texte" rows={5} maxLength={4000} required defaultValue={v.texte ?? ""} />
            </div>
            <fieldset className="champ tk-apres">
              <legend>Après l&apos;envoi</legend>
              <div className="tk-apres-choix">
                <label className="opt"><input type="radio" name="etat" value="attente" defaultChecked /> À la boutique de répondre</label>
                <label className="opt"><input type="radio" name="etat" value="en_cours" /> Je continue à m&apos;en occuper</label>
                <label className="opt"><input type="radio" name="etat" value="resolu" /> C&apos;est résolu</label>
              </div>
            </fieldset>
            <label className="choix-carte tk-interne">
              <input type="checkbox" name="interne" value="1" />
              <span><b>Note interne</b><span className="aide">Pour l&apos;équipe SkanEcom : la boutique ne la voit pas, n&apos;est pas prévenue, et l&apos;état ne change pas.</span></span>
            </label>
            <div className="tk-repondre-pied">
              <label className="tk-joindre">
                <Icone nom="photo" taille={15} /> <span>Joindre une capture</span>
                <input name="capture" type="file" accept="image/jpeg,image/png,image/webp" />
              </label>
              <button type="submit" className="btn btn-primaire">Envoyer</button>
            </div>
          </form>
        </div>

        <aside className="carte tk-fiche" aria-label="Le ticket en bref">
          <dl>
            <div><dt>Boutique</dt><dd><Link href={`/boutiques/${boutique.slug}`}>{boutique.nom}</Link></dd></div>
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
          <p className="tk-fiche-liens">
            <Link href={`/assistance?boutique=${boutique.slug}`}>Les tickets de {boutique.nom}{boutique.autres ? ` (${boutique.autres} autre${boutique.autres > 1 ? "s" : ""} en cours)` : ""}</Link>
            <Link href={`/boutiques/${boutique.slug}/support`}>Ouvrir un accès support</Link>
          </p>
        </aside>
      </div>
    </>
  );
}
