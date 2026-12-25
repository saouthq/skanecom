import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { CaisseDuSoir } from "@/components/console/CaisseDuSoir";
import { Compteur } from "@/components/console/Compteur";
import { FormVersement } from "@/components/console/FormVersement";
import { VersementRecu } from "@/components/console/VersementRecu";
import { ReglementsDus } from "@/components/console/ReglementsDus";
import type { ReglementsDus as Dus } from "@/lib/gestion/reglements";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { formateMontant } from "@/lib/prix";
import { COMPTES, REGLER } from "@/lib/gestion/roles";
import { PucesLieux } from "@/components/console/PucesLieux";
import { lieuDemande } from "@/lib/gestion/lieux";
import { compteDuVersement, ecartTrenteJours, joursDepuis, nomTransporteur, TRESORERIE, type Encaissements, type Versement } from "@/lib/gestion/encaissements";
import { dateFr } from "@/lib/dates";
import { typographie } from "@/lib/typographie";

export const metadata: Metadata = { title: "Encaissements" };

/* ============================================================================
   LES ENCAISSEMENTS (B12, 2e partie) — « combien Aramex me doit encore ? ».
   En tête, l'argent resté chez les livreurs et ce qui est rentré sur trente
   jours ; puis, livreur par livreur, les colis livrés dont l'argent n'est pas
   encore reversé, la plus ancienne livraison d'abord, avec la saisie du
   versement ; enfin le journal des versements (et leur écart).

   Avec le règlement à échéance (réglage paiement.echeance), ce que doivent les
   clients professionnels : par client ou par date, ce qui est en retard, et
   leurs chèques, virements et traites notés ici (components/console/ReglementsDus.tsx).

   Pour la direction et la comptabilité ; la lecture seule regarde. La base
   revérifie tout (…_encaissements.sql, …_paiement_a_echeance.sql).
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default async function EncaissementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ fait?: string; n?: string; ecart?: string; manque?: string; erreur?: string; lieu?: string; vue?: string; montant?: string; reste?: string; skanfact?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=encaissements`);
  const sb = await clientSession();
  // Un seul magasin, ou toute la boutique (…_voir_par_magasin).
  const ici = lieuDemande(messages.lieu);
  const [{ data, error }, { data: duBrut, error: erreurDus }] = await Promise.all([
    sb.rpc("gestion_encaissements", { p_boutique_id: boutique.boutique_id, p_lieu: ici }),
    sb.rpc("gestion_reglements_dus", { p_boutique_id: boutique.boutique_id, p_lieu: ici }),
  ]);
  if (error || erreurDus) throw new Error(`Encaissements illisibles : ${(error ?? erreurDus)!.message}`);
  const dus = duBrut as Dus;
  // (« Il a déjà payé », noté sur une commande ordinaire, ne fait pas une boutique qui vend à des professionnels.)
  const pros = dus.actif || dus.clients.length > 0 || dus.reglements.some((r) => !r.avance);
  const e = data as Encaissements;
  const saisit = TRESORERIE.includes(boutique.role);
  const action = `/gestion/${slug}/encaissements/action${ici ? `?lieu=${ici}` : ""}`;
  const maintenant = new Date();
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant);

  // Ses frais par colis, connus de son dernier versement : ce qu'il rend après eux (négatif, ce qu'on lui doit).
  const aRendre = (g: Encaissements["a_recevoir"][number]) => compteDuVersement(g.total_millimes, g.nombre, g.frais_colis_millimes ?? null, null).aRendre;
  // Ce qu'on doit à l'un (un échange rendu) ne se retire pas de ce que l'autre doit : la ligne d'Aujourd'hui dit pareil (argentDesLivreurs).
  const doivent = e.a_recevoir.filter((g) => g.total_millimes >= 0);
  const chez = doivent.reduce((s, g) => s + g.total_millimes, 0);
  const onDoit = chez - e.a_recevoir.reduce((s, g) => s + g.total_millimes, 0);
  const colis = doivent.reduce((s, g) => s + g.nombre, 0);
  const plusAncien = doivent.reduce((m, g) => Math.max(m, joursDepuis(g.plus_ancienne, maintenant.getTime())), 0);
  const ecartFait = Number(messages.ecart ?? 0);
  // Un versement incomplet : cet argent-là aussi est encore chez eux (bêta, Slim S025).
  const manque = e.manque?.millimes ?? 0;
  const seulOnDoit = onDoit > 0 && !colis && !manque;
  const ecart30 = ecartTrenteJours(e.trente_jours, formateMontant);
  const versement = (v: Versement) => <VersementRecu key={v.id} v={v} slug={slug} action={action} saisit={saisit} aujourdhui={aujourdhui} nomDe={nomDe} />;

  // Ce qui ne passe par aucun livreur : le comptoir et les retraits, une caisse par magasin (alpha, Mourad N071, N073).
  // Rien chez les livreurs : elle passe devant.
  const caisses = e.au_magasin?.length ? (
    <section className="carte" aria-labelledby="t-au-magasin">
      <div className="carte-tete">
        <div>
          <h2 id="t-au-magasin" className="carte-titre-icone"><Icone nom="boutique" /> {e.au_magasin.length > 1 ? "Les caisses des magasins" : "La caisse du magasin"}</h2>
          <p>Les ventes au comptoir et les commandes retirées : ce que vous devez trouver ce soir, en plus de votre fond de caisse.</p>
        </div>
        <Link className="btn btn-second btn-petit" href={`/gestion/${slug}/encaissements/caisse${ici ? `?lieu=${ici}` : ""}`}><Icone nom="calendrier" taille={14} /> Le mois, jour par jour</Link>
      </div>
      <div className="ec-caisses">
        {e.au_magasin.map((m) => <CaisseDuSoir key={m.id ?? "la"} m={m} />)}
      </div>
    </section>
  ) : null;

  return (
    <>
      <EnTetePage
        titre="Encaissements"
        description={pros
          ? `L'argent des colis livrés : ce que les livreurs doivent vous reverser, et ce que vos clients ${dus.actif ? "professionnels " : ""}ont à vous régler.`
          : "L'argent des colis livrés : ce que les livreurs ont encaissé pour vous, et ce qu'ils vous ont reversé."}
        // La direction exporte depuis Réglages → Données, que la comptabilité n'ouvre pas : ses tableaux sont ici.
        actions={<>
          <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/mois`}><Icone nom="tendance" taille={16} /> Le mois en argent</Link>
          <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/tva`}><Icone nom="billet" taille={16} /> TVA du mois</Link>
          <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/factures`}><Icone nom="fichier" taille={16} /> Factures</Link>
          {REGLER.includes(boutique.role) ? <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/stock`}><Icone nom="calendrier" taille={16} /> Stock à une date</Link> : null}
          {boutique.role === "comptable" ? (
            ([["versements", "Exporter les versements"], ...(pros || dus.reglements.length ? [["reglements", "Les règlements"]] : []), ["commandes", "Les commandes"], ["articles", "Les articles vendus"]] as [string, string][]).map(([quoi, libelle]) => (
              <a key={quoi} className="btn btn-second" href={`/gestion/${slug}/export/${quoi}`} download title="Dans un tableur">
                <Icone nom="fichier" taille={16} /> {libelle}
              </a>
            ))
          ) : null}
        </>}
      />
      <div className="pile">
        {messages.fait === "verse" ? (
          <p className="message message-succes" role="status">
            Versement enregistré : {messages.n} colis rapproché{Number(messages.n) > 1 ? "s" : ""}
            {Number(messages.manque) > 0 ? `. Il manque ${formateMontant(Number(messages.manque))} TND : quand il les rend, notez-le sur ce versement.` : ecartFait ? `, écart de ${ecartFait > 0 ? "+" : ""}${formateMontant(ecartFait)} TND.` : ", le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "complete" ? (
          <p className="message message-succes" role="status">
            {formateMontant(Number(messages.montant) || 0)} TND ajoutés au versement{Number(messages.reste) > 0 ? ` : il en manque encore ${formateMontant(Number(messages.reste))}.` : " : le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "solde" ? (
          <p className="message message-succes" role="status">C&apos;est noté : cet argent n&apos;est plus attendu. L&apos;écart reste au journal.</p>
        ) : null}
        {messages.fait === "en_frais" ? (
          <p className="message message-succes" role="status">
            {formateMontant(Number(messages.montant) || 0)} TND comptés dans les frais du livreur{Number(messages.reste) > 0 ? ` : il reste un écart de ${formateMontant(Number(messages.reste))}.` : " : le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "annule" ? (
          <p className="message message-succes" role="status">Versement annulé : ses colis sont de nouveau à recevoir.</p>
        ) : null}
        {messages.fait === "regle" ? (
          <p className="message message-succes" role="status">
            Règlement noté : {formateMontant(Number(messages.montant) || 0)} TND{Number(messages.n) > 1 ? `, sur ${messages.n} commandes` : ""}
            {Number(messages.reste) > 0 ? `. Il reste ${formateMontant(Number(messages.reste))} TND à recevoir sur ${Number(messages.n) > 1 ? "ces commandes" : "cette commande"}.` : ". Le compte est bon."}
          </p>
        ) : null}
        {messages.fait === "porte" || messages.fait === "pas_porte" ? (
          <p className="message message-succes" role="status">{messages.fait === "porte" ? "C'est noté : porté à la banque, il quitte la liste." : "Remis dans la liste « À porter à la banque »."}</p>
        ) : null}
        {messages.fait === "regle_annule" ? (
          <p className="message message-succes" role="status">Règlement annulé : {formateMontant(Number(messages.montant) || 0)} TND redeviennent à recevoir.{messages.skanfact ? " Il était déjà parti dans SkanFact : corrigez-le aussi là-bas." : ""}</p>
        ) : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        <PucesLieux lieux={e.lieux} ici={ici} lien={(l) => `/gestion/${slug}/encaissements${l ? `?lieu=${l}` : ""}`} />

        <section className={`tb-chiffres${pros ? " ec-chiffres-quatre" : ""}`} aria-label="L'argent en un coup d'œil">
          <article className="carte tb-chiffre tb-chiffre-fort">
            <p className="tb-libelle">{seulOnDoit ? "Vous devez aux livreurs" : "Chez les livreurs"}</p>
            <p className="tb-valeur"><Compteur valeur={seulOnDoit ? onDoit : chez + manque} format="montant" /> <span>TND</span></p>
            <p className="tb-detail">
              {seulOnDoit ? "à déduire de leurs prochains colis" : colis ? `${colis} colis livré${colis > 1 ? "s" : ""}, pas encore reversé${colis > 1 ? "s" : ""}` : manque ? "tous les colis sont reversés" : "tout est reversé"}
              {colis && plusAncien >= 1 ? ` · le plus ancien il y a ${plusAncien} j` : ""}
              {onDoit && !seulOnDoit ? <><br />et vous devez {formateMontant(onDoit)} à {e.a_recevoir.length - doivent.length > 1 ? "d'autres livreurs" : "un autre livreur"}</> : null}
              {manque ? <><br /><b className="ec-retard"><a href="#t-versements">{colis ? "dont " : ""}{formateMontant(manque)}{colis ? " qui manquent" : " manquent"} sur {e.manque!.nombre > 1 ? `${e.manque!.nombre} versements` : "un versement"}</a></b></> : null}
            </p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Reçu sur 30 jours</p>
            <p className="tb-valeur"><Compteur valeur={e.trente_jours.recu_millimes} format="montant" /> <span>TND</span></p>
            {/* Au jour du versement ; le tableau de bord, au jour de la livraison (alpha, Nadia N115 : 1 890,600 ici, 1 921,000 là). */}
            <p className="tb-detail">{e.trente_jours.nombre} versement{e.trente_jours.nombre > 1 ? "s" : ""}{e.trente_jours.nombre ? ", y compris pour des colis livrés avant" : ""}</p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Écart sur 30 jours</p>
            <p className="tb-valeur">{formateMontant(ecart30.millimes)} <span>TND</span></p>
            <p className="tb-detail">{typographie(ecart30.dit)}</p>
          </article>
          {pros ? (
            <article className="carte tb-chiffre">
              <p className="tb-libelle"><a href="#t-dus">{dus.actif ? "Dû par les professionnels" : "Dû par vos clients"}</a></p>
              <p className="tb-valeur"><Compteur valeur={dus.du_millimes} format="montant" /> <span>TND</span></p>
              <p className="tb-detail">
                {dus.retard_millimes ? <b className="ec-retard">{formateMontant(dus.retard_millimes)} en retard</b> : dus.du_millimes ? "rien en retard" : "tout est réglé"}
                {dus.a_livrer_millimes ? ` · ${formateMontant(dus.a_livrer_millimes)} à livrer encore` : ""}
              </p>
            </article>
          ) : null}
        </section>

        {e.a_recevoir.length === 0 ? caisses : null}
        {e.a_recevoir.length === 0 ? (
          <div className="vide bo-vide ec-vide">
            <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
            <strong>Rien à recevoir</strong>
            <p>Tous les colis livrés et payés au livreur sont rapprochés d&apos;un versement.</p>
          </div>
        ) : (
          e.a_recevoir.map((g, i) => (
            <section key={g.transporteur ?? "-"} className="carte ec-groupe" aria-labelledby={`ec-groupe-${i}`}>
              <div className="carte-tete ec-groupe-tete">
                <div>
                  <h2 id={`ec-groupe-${i}`} className="carte-titre-icone"><Icone nom="camion" /> {nomTransporteur(g.transporteur)}</h2>
                  <p className="discret">
                    {g.nombre} colis à {g.total_millimes < 0 ? "déduire" : "reverser"} · livré{g.nombre > 1 ? "s" : ""} depuis le {JOUR.format(g.plus_ancienne ? new Date(g.plus_ancienne) : maintenant)}
                  </p>
                </div>
                <p className="ec-groupe-total tabular-nums"><small>{g.total_millimes < 0 ? "vous lui devez" : "à reverser"}</small><span>{formateMontant(Math.abs(g.total_millimes))} <span className="discret">TND</span></span>
                  {g.total_millimes < 0 ? <small>{g.frais_colis_millimes ? `${formateMontant(-aRendre(g))} avec ses frais, ` : ""}à déduire de ses prochains colis</small> : g.frais_colis_millimes ? <small>{aRendre(g) < 0 ? `vous lui devez ${formateMontant(-aRendre(g))} avec ses frais` : `${formateMontant(aRendre(g))} après ses frais`}</small> : null}</p>
              </div>
              {saisit ? (
                <FormVersement action={action} transporteur={g.transporteur} commandes={g.commandes} sansEncaisser={g.sans_encaisser} fraisColis={g.frais_colis_millimes ?? null} proposes={g.frais_proposes} aujourdhui={aujourdhui} maintenant={maintenant.getTime()} />
              ) : (
                <ul className="ec-colis ec-colis-lecture">
                  {g.commandes.map((c) => (
                    <li key={c.numero} className="ec-colis-ligne">
                      <span className="ec-colis-qui"><b>{c.numero}</b><span>{c.client}{c.ville ? ` · ${c.ville}` : ""}{c.rendu_millimes ? ` · échange, ${formateMontant(c.rendu_millimes)} TND rendus au client` : ""}</span></span>
                      <span className="ec-colis-montant tabular-nums">{formateMontant(c.total_millimes)} <span className="discret">TND</span></span>
                    </li>
                  ))}
                  {g.sans_encaisser?.length ? <li className="ec-colis-ligne"><span className="discret">Et {g.sans_encaisser.length} colis porté{g.sans_encaisser.length > 1 ? "s" : ""} sans rien à encaisser.</span></li> : null}
                </ul>
              )}
            </section>
          ))
        )}

        {e.a_recevoir.length ? caisses : null}

        <ReglementsDus dus={dus} slug={slug} boutique={boutique.nom} action={action} saisit={saisit} parDates={messages.vue === "date"} nomDe={nomDe} cle={() => crypto.randomUUID()}
          lien={(vue) => `/gestion/${slug}/encaissements?${new URLSearchParams({ ...(ici ? { lieu: ici } : {}), ...(vue === "date" ? { vue } : {}) })}#t-dus`} />

        <section className="carte" aria-labelledby="t-versements">
          <div className="carte-tete">
            <h2 id="t-versements" className="carte-titre-icone"><Icone nom="journal" /> Versements reçus</h2>
            <p className="discret">Chaque versement, les colis qu&apos;il couvre, ce que le livreur a gardé, et ce qui manque.</p>
          </div>
          {e.versements.length === 0 ? (
            <p className="discret">Aucun versement enregistré pour le moment.</p>
          ) : (
            <>
              {[e.versements.slice(0, 8), e.versements.slice(8)].map((liste, k) => liste.length === 0 ? null : k === 0 ? (
                <ol key={k} className="ec-versements">{liste.map(versement)}</ol>
              ) : (
                <details key={k} className="ec-plus-anciens">
                  <summary>{liste.length > 1 ? `Les ${liste.length} versements plus anciens` : "Un versement plus ancien"}</summary>
                  <ol className="ec-versements">{liste.map(versement)}</ol>
                </details>
              ))}
            </>
          )}
        </section>
      </div>
    </>
  );
}
