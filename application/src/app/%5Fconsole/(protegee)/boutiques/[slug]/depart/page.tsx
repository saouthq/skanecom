import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { boutiqueConsole } from "@/lib/console/boutique-lue";
import { titreBoutique } from "@/lib/console/titre-boutique";
import { deNom } from "@/lib/console/libelles";
import { auSoir, echeance, enCoursDit, enumere, jourEntier, partent, restent, type Depart } from "@/lib/console/depart";
import { joursDepuis } from "@/lib/console/skanfact";
import { Confirmation } from "@/components/console/Confirmation";
import { enNombre } from "@/lib/gestion/mots";
import { ExportEntier } from "@/components/console/ExportEntier";
import { Icone } from "@/components/console/Icone";
import { dateFr } from "@/lib/dates";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params, "Départ") };
}

const QUAND = dateFr({ day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });
const quand = (iso: string) => QUAND.format(new Date(iso)).replace(/^1 /, "1er ");

const JOUR_TUNIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });

/* LE DÉPART D'UNE BOUTIQUE (alpha, N065, N066, N067), en trois temps : fermer,
   rendre ses données, les effacer. L'écran suit la boutique : ouverte, il ne
   montre que « Fermer », à une date ou tout de suite ; fermée, la date promise, l'export, puis l'effacement ;
   effacée, ce qui est parti et ce qui reste. */
export default async function PageDepart({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; le?: string; mot?: string }>;
}) {
  const { user, role } = await exigeAdmin();
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const b = await boutiqueDe(slug);
  if (!b) notFound();
  const [{ data, error }, { data: fiche }, { data: sf }] = await Promise.all([
    clientService().rpc("console_depart", { p_acteur: user.id, p_boutique_id: b.id }),
    boutiqueConsole(slug),
    clientService().rpc("console_facturation", { p_boutique_id: b.id }),
  ]);
  if (error) throw new Error(`Départ illisible : ${error.message}`);
  const e = data as Depart;
  const d = e.depart;
  const superAdmin = role === "super_admin";
  const demo = Boolean((fiche as { boutique?: { demonstration?: boolean } } | null)?.boutique?.demonstration);
  const contrat = Boolean((sf as { lien?: { contrat?: string | null } | null } | null)?.lien?.contrat);
  const enCours = enCoursDit(e.en_cours);
  const base = `/boutiques/${slug}`;
  const maintenant = new Date().getTime();
  const aujourdhui = JOUR_TUNIS.format(new Date());

  return (
    <div className="pile dp">
      {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
      {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
      {!d ? (
        <>
          {e.demande ? (
            <p className="message message-attention dp-message">
              <span>Le commerçant a demandé d&apos;arrêter son abonnement le {quand(e.demande.le)} : <Link href={`/assistance/${e.demande.numero}`} className="btn-lien">lire sa demande</Link>. {e.prevue ? "Répondez-lui avec la date." : "Notez la date ci-dessous, puis répondez-lui."}</span>
            </p>
          ) : null}
          {e.prevue ? <Prevue /> : null}
          <ADate />
          <Fermer />
        </>
      ) : d.efface_le ? (
        <Effacee />
      ) : (
        <>
          <EtatDepart />
          <section className="carte" aria-labelledby="t-rendre" id="rendre">
            <div className="carte-tete"><div>
              <h2 id="t-rendre"><span className="dp-rang" aria-hidden="true">1</span> Rendre ses données</h2>
              <p>
                {d.export_le
                  ? <>{d.export_par === "boutique" ? "Son équipe les a téléchargées" : "Vous les avez téléchargées"} le {quand(d.export_le)}{d.photos_le ? `, et les photos le ${quand(d.photos_le)}` : ". Les photos, pas encore"}.</>
                  : <>Elles appartiennent au commerçant. Son propriétaire les télécharge depuis son backoffice (Réglages → Vos données), ou vous le faites ici pour les lui remettre.</>}
              </p>
            </div></div>
            {superAdmin ? (
              <>
                <ExportEntier photos={e.contenu!.photos} adresse={(quoi, partie) => `${base}/depart/export?quoi=${quoi}${partie && partie > 1 ? `&partie=${partie}` : ""}`} />
                <p className="aide dp-attente"><Icone nom="bouclier" taille={14} /> <span>Ces fichiers contiennent les coordonnées de ses clients : remettez-les en main propre, ou par un lien protégé. Le téléchargement passe par un accès support&nbsp;: il se voit dans le backoffice de la boutique et au journal.</span></p>
              </>
            ) : <p className="aide">Un super-administrateur peut aussi les télécharger pour lui.</p>}
          </section>
          <Effacer />
        </>
      )}
    </div>
  );

  function Prevue() {
    const p = e.prevue!;
    const dans = -joursDepuis(p.le, maintenant);
    return (
      <section className="carte dp-etat" data-niveau={dans <= 7 ? "attention" : "calme"} aria-labelledby="t-prevue">
        <span className="dp-date">
          <small>Dernier jour servi</small>
          <b>{jourEntier(p.le)}</b>
          <span>{dans === 0 ? "ce soir" : echeance(dans)}</span>
        </span>
        <div className="dp-etat-texte">
          <h2 id="t-prevue">Elle ferme {auSoir(p.le)}</h2>
          <p>Notée le {quand(p.notee_le)}{p.par ? `, par ${p.par}` : ""}. D&apos;ici là, elle vend comme d&apos;habitude, et son équipe lit la date en tête de son backoffice. La nuit venue, elle ferme toute seule{p.prevenir && !demo ? " et ses propriétaires reçoivent l'e-mail de fermeture" : ""}.{p.annoncer ? " Ses clients le lisent sur la vitrine et avant de commander, les sept derniers jours." : ""}</p>
          {enCours.length ? <p className="message message-attention dp-message">En ce moment : {enumere(enCours)}. Ce qui ne sera pas fini ce soir-là restera à finir dans son backoffice, vitrine fermée.</p> : null}
          {contrat ? <p className="aide">Son abonnement SkanFact, lui, ne s&apos;arrête pas tout seul ce soir-là : pensez à l&apos;arrêter dans <Link href={`${base}/facturation`} className="btn-lien">Facturation</Link>.</p> : null}
          {p.message ? <blockquote className="dp-mot">{p.message}</blockquote> : null}
          {superAdmin ? (
            <div className="dp-geste">
              <Confirmation id="annuler-fermeture" declencheur="Annuler la fermeture" titre={`Garder ${b!.nom} ouverte ?`}
                texte={`Elle ne fermera plus ${auSoir(p.le)}.${p.prevenir && !demo && e.courriels.length ? " Ses propriétaires le liront par e-mail." : ""}`}
                action={`${base}/depart/date`} champs={{ boutique_id: b!.id, geste: "annuler" }} bouton="Oui, elle reste ouverte" classeBouton="btn btn-primaire btn-petit" />
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  function ADate() {
    if (!superAdmin) return null;
    return (
      <section className="carte" aria-labelledby="t-a-date" id="a-date">
        <div className="carte-tete"><div>
          <h2 id="t-a-date">{e.prevue ? "Changer la date" : "Fermer à une date"}</h2>
          <p>Son dernier jour, choisi avec le commerçant : la boutique vend jusqu&apos;à ce soir-là, puis ferme toute seule. Vous pouvez annuler jusque-là.</p>
        </div></div>
        <form action={`${base}/depart/date`} method="post" className="formulaire dp-formulaire">
          <input type="hidden" name="boutique_id" value={b!.id} />
          <input type="hidden" name="geste" value="prevoir" />
          <div className="champ dp-jour">
            <label htmlFor="dp-le">Dernier jour servi</label>
            <input id="dp-le" name="le" type="date" className="entree" required min={aujourdhui} defaultValue={messages.le ?? e.prevue?.le ?? ""} aria-describedby="dp-le-aide" />
            <span className="aide" id="dp-le-aide">Ce jour-là compris : elle ferme dans la nuit.</span>
          </div>
          <div className="champ">
            <label htmlFor="dp-mot-date">Le mot à son équipe <span className="discret">(facultatif : lu dans l&apos;e-mail d&apos;annonce, et en tête de son backoffice jusqu&apos;à ce soir-là)</span></label>
            <textarea id="dp-mot-date" name="message" className="entree" rows={2} maxLength={600} defaultValue={messages.mot ?? e.prevue?.message ?? ""} placeholder="Comme convenu au téléphone. Finissez vos commandes en route avant cette date." />
          </div>
          {demo ? null : (
            <label className="opt"><input type="checkbox" name="prevenir" value="1" defaultChecked={e.prevue?.prevenir ?? true} /> <span>Prévenir {e.courriels.length ? enumere(e.courriels) : "ses propriétaires"} par e-mail : maintenant, puis le soir où elle ferme</span></label>
          )}
          <label className="opt"><input type="checkbox" name="annoncer" value="1" defaultChecked={e.prevue?.annoncer ?? !e.prevue} /> <span>Le dire à ses clients, sur la vitrine et avant de commander, les sept derniers jours</span></label>
          <div className="dp-geste"><button type="submit" className="btn btn-primaire">{e.prevue ? "Changer la date" : "Noter la date"}</button></div>
        </form>
      </section>
    );
  }

  function Fermer() {
    return (
      <section className="carte" aria-labelledby="t-fermer">
        <div className="carte-tete"><div>
          <h2 id="t-fermer">Fermer tout de suite</h2>
          <p>À la fin du contrat. Sa vitrine s&apos;arrête tout de suite ; ses données restent là, le temps de les lui rendre.</p>
        </div></div>
        <ul className="dp-etapes" role="list">
          <li><b>Aujourd&apos;hui.</b> Sa vitrine n&apos;est plus servie, plus personne ne commande. Son équipe entre encore dans son backoffice.</li>
          <li><b>Pendant {enNombre(e.delai)} jours.</b> Le commerçant télécharge ses données et ses photos. Vous pouvez rouvrir la boutique telle quelle.</li>
          <li><b>Au plus tard dans {enNombre(e.delai)} jours.</b> Vous effacez ses données, d&apos;un geste. Rien ne s&apos;efface tout seul ; la console vous rappelle la date.</li>
        </ul>
        {enCours.length ? (
          <p className="message message-attention dp-message">En ce moment : {enumere(enCours)}. Ses clients attendent : voyez avec le commerçant qui finit quoi avant de fermer.</p>
        ) : <p className="message message-succes dp-message">Aucune commande, aucun service après-vente ni devis en cours.</p>}
        {!contrat ? null : <p className="aide">Son abonnement SkanFact continue tant que vous ne l&apos;arrêtez pas : <Link href={`${base}/facturation`} className="btn-lien">Facturation</Link>.</p>}
        {superAdmin ? (
          <form action={`${base}/statut`} method="post" className="formulaire carte-pied dp-formulaire">
            <input type="hidden" name="boutique_id" value={b!.id} />
            <div className="champ">
              <label htmlFor="dp-message">Le mot à son équipe <span className="discret">(facultatif : lu dans l&apos;e-mail et en tête de son backoffice)</span></label>
              <textarea id="dp-message" name="message" className="entree" rows={3} maxLength={600} placeholder="Merci pour ces deux ans. Vos données vous attendent dans Réglages, Vos données." />
            </div>
            {demo ? null : (
              <label className="opt"><input type="checkbox" name="prevenir" value="1" defaultChecked /> <span>Prévenir {e.courriels.length ? enumere(e.courriels) : "ses propriétaires"} par e-mail, avec la date et le lien pour télécharger</span></label>
            )}
            <label className="opt"><input type="checkbox" name="confirme" value="1" required /> <span>Le contrat est fini : fermer {b!.nom}</span></label>
            <div className="dp-geste"><button type="submit" name="statut" value="fermee" className="btn btn-danger">Fermer la boutique</button></div>
          </form>
        ) : <p className="carte-pied aide">Un super-administrateur ferme une boutique.</p>}
      </section>
    );
  }

  function EtatDepart() {
    const niveau = d!.jours < 0 ? "urgent" : d!.jours <= 7 ? "attention" : "calme";
    return (
      <section className="carte dp-etat" data-niveau={niveau} aria-labelledby="t-etat">
        <span className="dp-date">
          <small>{d!.jours < 0 ? "Devait être effacée le" : "À effacer au plus tard le"}</small>
          <b>{jourEntier(d!.effacer_avant)}</b>
          <span>{echeance(d!.jours)}</span>
        </span>
        <div className="dp-etat-texte">
          <h2 id="t-etat">Fermée depuis le {quand(d!.fermee_le)}{d!.fermee_par ? `, par ${d!.fermee_par}` : ""}</h2>
          <p>Sa vitrine n&apos;est plus servie. Rien ne s&apos;efface tout seul : à la date dite, c&apos;est vous qui le faites, plus bas. D&apos;ici là, «&nbsp;Rouvrir la boutique&nbsp;» annule tout.</p>
          {enCours.length ? <p className="message message-attention dp-message">Encore en cours : {enumere(enCours)}. Son équipe peut les finir dans son backoffice ; effacées, elles ne se finiront plus.</p> : null}
          {demo ? null : <p className="aide">{Object.keys(d!.rappels).length
            ? `Rappel envoyé au commerçant le ${quand(Object.values(d!.rappels).sort().at(-1)!)}.`
            : "Le commerçant reçoit un rappel trente jours, puis sept jours avant."}</p>}
          {d!.message ? <blockquote className="dp-mot">{d!.message}</blockquote> : null}
        </div>
      </section>
    );
  }

  function Effacer() {
    const c = e.contenu!;
    return (
      <section className="carte dp-effacer" aria-labelledby="t-effacer" id="effacer">
        <div className="carte-tete"><div>
          <h2 id="t-effacer"><span className="dp-rang" aria-hidden="true">2</span> Effacer ses données</h2>
          <p>Sans retour possible. Seule cette boutique est touchée : les autres ne changent pas d&apos;une ligne.</p>
        </div></div>
        <div className="dp-colonnes">
          <div>
            <h3>Ce qui part</h3>
            <ul className="dp-liste" role="list">{partent(c).map((x) => <li key={x}><Icone nom="corbeille" taille={14} /> <span>{x}</span></li>)}</ul>
          </div>
          <div>
            <h3>Ce qui reste</h3>
            <ul className="dp-liste" role="list">{restent(c.ventes, demo).map((x) => <li key={x.titre}><Icone nom="bouclier" taille={14} /> <span><b>{x.titre}</b> : {x.pourquoi}.</span></li>)}</ul>
          </div>
        </div>
        <p className="aide">
          Les copies de secours de la base s&apos;effacent d&apos;elles-mêmes en 35 jours au plus. {c.domaines.length ? <>Ses domaines ({c.domaines.join(", ")}) se retirent de la console ; retirez-les aussi chez Cloudflare. </> : null}
          Le client garde son dossier dans SkanFact : arrêtez-y son contrat (<Link href={`${base}/facturation`} className="btn-lien">Facturation</Link>).
        </p>
        {!superAdmin ? <p className="carte-pied aide">Un super-administrateur efface les données d&apos;une boutique.</p> : !d!.effacable ? (
          <p className="carte-pied aide dp-attente"><Icone nom="horloge" taille={14} /> <span>Possible à partir du {jourEntier(d!.effacable_le)} : {enNombre(e.attente)} jours pour se raviser après la fermeture.</span></p>
        ) : (
          <form action={`${base}/depart/effacer`} method="post" className="formulaire carte-pied dp-formulaire" autoComplete="off">
            <input type="hidden" name="boutique_id" value={b!.id} />
            {d!.export_le ? null : (
              <div className="champ">
                <label className="opt"><input type="checkbox" name="sans_export" value="1" required /> <span><b>Ses données n&apos;ont pas été rendues.</b> Le commerçant m&apos;a dit qu&apos;il n&apos;en veut pas</span></label>
              </div>
            )}
            <div className="champ">
              <label className="opt"><input type="checkbox" name="compris" value="1" required /> <span>J&apos;ai compris : personne ne pourra les retrouver, ni le commerçant, ni SkanEcom</span></label>
            </div>
            <div className="champ">
              <label htmlFor="dp-nom">Tapez le nom de la boutique : <b className="dp-nom">{b!.nom}</b></label>
              <input id="dp-nom" name="nom" className="entree dp-entree" required autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </div>
            <div className="dp-geste"><button type="submit" className="btn btn-danger">Effacer les données {deNom(b!.nom)}</button></div>
          </form>
        )}
      </section>
    );
  }

  function Effacee() {
    const x = d!.bilan ?? {};
    const dit = (n: number | undefined, un: string, plusieurs = `${un}s`) => (n ? `${enNombre(n)} ${n > 1 ? plusieurs : un}` : null);
    const partis = [dit(x.commandes, "commande"), dit(x.clients, "client"), dit(x.produits, "produit"), dit(x.tickets, "demande d'assistance", "demandes d'assistance"),
      dit(x.equipe, "accès", "accès"), dit(x.comptes, "compte"), dit(d!.fichiers, "fichier")].filter((v) => v !== null);
    return (
      <section className="carte" aria-labelledby="t-effacee">
        <div className="carte-tete"><div>
          <h2 id="t-effacee">Données effacées le {quand(d!.efface_le!)}</h2>
          <p>{d!.efface_par ? `Par ${d!.efface_par}. ` : ""}{x.sans_export ? "Le commerçant n'a pas voulu de ses données." : d!.export_le ? `Elles lui avaient été rendues le ${quand(d!.export_le)}.` : ""}</p>
        </div></div>
        {d!.fichiers_le ? null : (
          <div className="message message-attention dp-message dp-reste">
            <span>Ses photos ne sont pas toutes parties du dépôt de fichiers.</span>
            {superAdmin ? <form action={`${base}/depart/fichiers`} method="post"><button type="submit" className="btn btn-danger btn-petit">Terminer l&apos;effacement des fichiers</button></form> : null}
          </div>
        )}
        <div className="dp-colonnes">
          <div>
            <h3>Ce qui est parti</h3>
            {partis.length ? <ul className="dp-liste" role="list">{partis.map((v) => <li key={v}><Icone nom="corbeille" taille={14} /> <span>{v}</span></li>)}</ul> : <p className="aide">La boutique était vide.</p>}
          </div>
          <div>
            <h3>Ce qui reste</h3>
            <ul className="dp-liste" role="list">{restent(e.pieces, demo).map((v) => <li key={v.titre}><Icone nom="bouclier" taille={14} /> <span><b>{v.titre}</b> : {v.pourquoi}.</span></li>)}</ul>
          </div>
        </div>
        {x.domaines?.length ? <p className="aide">Si ce n&apos;est pas fait, retirez aussi chez Cloudflare : {x.domaines.join(", ")}.</p> : null}
        <p className="aide">Son contrat et ses factures : <Link href={`${base}/facturation`} className="btn-lien">Facturation</Link>. Ses gestes passés : <Link href={`/journal?boutique=${slug}`} className="btn-lien">le journal</Link>.</p>
      </section>
    );
  }
}
