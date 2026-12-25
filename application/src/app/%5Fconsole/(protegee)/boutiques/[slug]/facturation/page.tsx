import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { dateJournal, deNom } from "@/lib/console/libelles";
import {
  accueilSkanFact, chercherClients, configSkanFact, contratsDuClient, jourLisible, joursDepuis, lienEcran, montant, relire,
  type FactureAPayer, type Lecture, type RechercheClients, type SituationSkanFact,
} from "@/lib/console/skanfact";
import { Icone, type NomIcone } from "@/components/console/Icone";
import { AbonnementSkanFact, type ValeursAbonnement } from "@/components/console/AbonnementSkanFact";
import type { DonneesDroits } from "@/lib/console/droits";
import { titreBoutique } from "@/lib/console/titre-boutique";
import { Confirmation } from "@/components/console/Confirmation";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import type { Contact } from "@/components/console/CarteClient";
import { ficheARecopier } from "@/lib/console/bon-client";
import { memeMatricule, noyauMatricule } from "@/lib/matricule";
import { compareClient, numeroMontre } from "@/lib/console/bon-client";
import type { Piece } from "@/lib/identite";
import { Relancer, SuiviFacture, type AQui, type ARelire, type RelanceGardee } from "@/components/console/Relancer";
import type { FactureSuivie } from "@/lib/console/relance";
import { paiementSkanEcom } from "@/lib/console/payer-serveur";
import { jourEntier } from "@/lib/console/depart";
import { jourValide } from "@/lib/console/journal";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params, "Facturation") };
}

type Facturation = {
  lien: { client: string; raison_sociale: string; identifiant: string | null; lie_le: string; lie_par: string | null; contrat: string | null } | null;
  situation: SituationSkanFact | null;
  /** Avec ce que la console en a dit : à ne pas payer, repoussée, son PDF. */
  factures: (FactureAPayer & FactureSuivie)[] | null;
  lue_le: string | null;
  matricule: string | null;
  /** D'où il vient : les mentions légales de la boutique, ou la fiche du client. */
  matricule_de: "mentions" | "fiche" | null;
  /** Les clients SkanFact déjà reliés à d'autres boutiques. */
  autres: { client: string; slug: string; nom: string }[];
  dernier_avis: { evenement: string; recu_le: string } | null;
  /** SkanFact a déjà envoyé un avis, pour ce client ou un autre : l'abonnement, commun à la plateforme, est fait. */
  avis_recus?: boolean;
  /** La première facture convenue pour ce jour n'est jamais partie (console N112). */
  premiere_passee: string | null;
  /** La même, dès trois jours avant (private.premiere_facture_due) ; absente d'une base d'avant. */
  premiere_due?: string | null;
  courriels: string[]; contact: AQui | null; relances: RelanceGardee[];
};

const EVENEMENTS: Record<string, string> = {
  "facture.emise": "facture émise",
  "facture.reglee": "facture réglée",
  "reglement.enregistre": "règlement enregistré",
};

const REGLES: { icone: NomIcone; texte: string }[] = [
  { icone: "oeil", texte: "La console lit les factures et tient l'abonnement ; émettre à la main, signer, envoyer à la TTN et encaisser se font dans SkanFact." },
  { icone: "cloche", texte: "Un règlement ou une facture saisis dans SkanFact arrivent ici par son avis, sans attendre." },
  { icone: "bouclier", texte: "Un lien vers SkanFact ne donne aucun droit : chacun s'y connecte avec son propre compte." },
];

/** Ce que la boutique a déclaré d'elle (ses mentions légales, sinon la fiche du client), à recopier dans SkanFact. */
async function saFiche(boutiqueId: string, acteur: string, nom: string, matricule: string | null, piece: Piece | null) {
  const [{ data: mentions }, { data: contact }] = await Promise.all([
    clientService().from("reglages").select("cle, valeur").eq("boutique_id", boutiqueId)
      .in("cle", ["legal.raison_sociale", "legal.adresse", "legal.email", "contact.telephone"]),
    clientService().rpc("console_contact", { p_acteur: acteur, p_boutique_id: boutiqueId }),
  ]);
  return ficheARecopier({
    nom, matricule, piece, contact: contact as Contact | null,
    mentions: Object.fromEntries((mentions ?? []).map((r) => [r.cle, typeof r.valeur === "string" ? r.valeur : ""])),
  });
}

/* La facturation d'une boutique cliente (cadrage 06, D20) : ses factures se
   font dans SkanFact, au nom de son client ; la console relie la boutique à
   ce client (retrouvé par son matricule ou son nom ; s'ils sont plusieurs à
   porter le même matricule, tous, avec un avertissement), puis lit sa situation et ses
   factures à payer, à chaque visite. SkanFact injoignable : la dernière
   lecture, avec son heure. */
export default async function PageFacturation({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; identifiant?: string; sujet?: string; texte?: string; relire?: string; genre?: string; echeance?: string; mot?: string; enregistree?: string } & ValeursAbonnement>;
}) {
  const { role, user } = await exigeAdmin();
  // Relier, délier, l'abonnement engagent le client : le super-administrateur seul (la base le redit).
  const superAdmin = role === "super_admin";
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const boutique = await boutiqueDe(slug);
  if (!boutique) notFound();
  const [{ data, error }, { data: di }] = await Promise.all([
    clientService().rpc("console_facturation", { p_boutique_id: boutique.id }),
    clientService().rpc("console_identite", { p_acteur: user.id, p_boutique_id: boutique.id }),
  ]);
  if (error) throw new Error(`Facturation illisible : ${error.message}`);
  let f = data as Facturation;
  // Ce que la boutique a donné d'elle-même : à comparer au numéro de la fiche SkanFact, avant de relier et après.
  const donne = { matricule: f.matricule, piece: di as Piece | null };
  const config = configSkanFact();
  const base = `/boutiques/${slug}/facturation`;
  const demonstration = boutique.demonstration === true;
  const hote = (await headers()).get("host");

  const bandeaux = (
    <>
      {f.premiere_passee ? (
        <p className="message message-attention" role="note">
          <span><b>Sa première facture devait partir le {jourEntier(f.premiere_passee)}, et rien n&apos;est parti.</b> {f.lien ? "Créez son abonnement ci-dessous" : "Reliez-la à son client, puis créez son abonnement"}, ou <Link href={`/boutiques/${slug}/droits`}>convenez d&apos;une autre date</Link>. Le commerçant lit qu&apos;elle n&apos;est pas encore partie.</span>
        </p>
      ) : null}
      {!f.premiere_passee && f.premiere_due ? (
        <p className="message message-attention" role="note">
          <span><b>Sa première facture est convenue pour le {jourEntier(f.premiere_due)}, et rien n&apos;est prêt.</b> {f.lien ? "Créez son abonnement ci-dessous" : "Reliez-la à son client, puis créez son abonnement"}, ou <Link href={`/boutiques/${slug}/droits`}>convenez d&apos;une autre date</Link>.</span>
        </p>
      ) : null}
      {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
      {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
    </>
  );

  if (!config) {
    return (
      <div className="pile">
        {bandeaux}
        <div className="vide">
          <span className="vide-icone"><Icone nom="billet" taille={20} /></span>
          <strong>SkanFact n&apos;est pas branché sur cette console</strong>
          <p>
            Les factures des clients se font dans SkanFact ; la console les lit avec une clé de l&apos;entreprise SkanEcom.
            Il manque ses secrets : <code>SKANFACT_URL</code>, <code>SKANFACT_ENTREPRISE</code> et <code>SKANFACT_CLE</code> (une clé qui n&apos;a
            que le geste « voir les pièces de vente »).
          </p>
        </div>
      </div>
    );
  }

  if (!f.lien && demonstration) {
    return (
      <div className="pile">
        {bandeaux}
        <div className="vide">
          <span className="vide-icone"><Icone nom="apercu" taille={20} /></span>
          <strong>Une boutique de démonstration n&apos;a pas de client à facturer</strong>
          <p>Si {boutique.nom} devient une vraie cliente, dites-le sur sa vue d&apos;ensemble ; elle se reliera ensuite à son client SkanFact.</p>
          <Link href={`/boutiques/${slug}#t-demonstration`} className="btn btn-second">Ouvrir sa vue d&apos;ensemble</Link>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------ pas encore reliée */
  if (!f.lien) {
    const cherche = (messages.identifiant ?? "").trim().slice(0, 80);
    const recherche: Lecture<RechercheClients> | null = cherche ? await chercherClients(config, cherche) : null;
    const trouves = recherche?.ok ? recherche.donnees.clients : [];
    // Le même matricule sur deux fiches : une facture part vite au mauvais nom (alpha, 28/12).
    // Introuvable : la clé de la console ne fait que lire, il se crée à la main ; autant tout avoir sous la main.
    const aRecopier = recherche?.ok && trouves.length === 0 ? await saFiche(boutique.id, user.id, boutique.nom, f.matricule, donne.piece) : [];
    const jumeaux = trouves.filter((c) => trouves.some((x) => x.id !== c.id && memeMatricule(x.identifiant, c.identifiant)));
    return (
      <div className="pile">
        {bandeaux}
        <section className="carte" aria-labelledby="t-fa-relier">
          <div className="carte-tete">
            <div>
              <h2 id="t-fa-relier" className="carte-titre-icone"><Icone nom="lien" /> Relier {boutique.nom} à son client SkanFact</h2>
              <p>
                Ses factures se font dans SkanFact, au nom de son client. Retrouvez-le par son matricule fiscal ou par son nom : la console lira
                ensuite ce qu&apos;il doit, ce qui est échu et son dernier règlement.
              </p>
            </div>
          </div>
          <form action={base} method="get" className="fa-recherche" role="search" aria-label="Chercher un client dans SkanFact">
            <div className="champ">
              <label htmlFor="fa-identifiant">Matricule fiscal, ou nom du client</label>
              <input id="fa-identifiant" name="identifiant" required maxLength={80} autoComplete="off" spellCheck={false}
                defaultValue={cherche || f.matricule || boutique.nom} placeholder="1234567A/M/000" />
              <p className="aide">
                {f.matricule && !cherche
                  ? `${f.matricule_de === "fiche" ? "Celui de la fiche du client." : "Celui que la boutique a déclaré dans ses mentions légales."} Les espaces, les barres et les majuscules ne comptent pas.`
                  : "Les espaces, les barres et les majuscules ne comptent pas. Pas de matricule : son nom, tel qu'il est écrit dans SkanFact."}
              </p>
            </div>
            <button type="submit" className="btn btn-primaire"><Icone nom="recherche" taille={16} /> Chercher dans SkanFact</button>
          </form>

          {recherche && !recherche.ok ? (
            <p className="message message-erreur" role="alert">{recherche.raison}.</p>
          ) : null}
          {recherche?.ok && !recherche.donnees.complete ? (
            <p className="message message-attention" role="note"><span>SkanFact n&apos;a pas donné la liste entière de ses clients : un autre client peut porter ce matricule, écrit autrement. Vérifiez dans SkanFact avant de relier.</span></p>
          ) : null}
          {recherche?.ok && trouves.length === 0 ? (
            <div className="fa-aucun" role="status">
              <p><b>Aucun client de l&apos;entreprise SkanEcom ne correspond à « {cherche} » dans SkanFact.</b></p>
              <p className="aide">Essayez son nom, ou une partie. S&apos;il n&apos;y est vraiment pas, créez-le dans SkanFact avec ce que la boutique a déclaré, puis cherchez à nouveau.</p>
              <dl className="fa-recopier" aria-label="Sa fiche, à recopier dans SkanFact">
                {aRecopier.map((x) => (
                  <div key={x.nom}>
                    <dt>{x.nom}</dt>
                    <dd>{x.valeur ?? <span className="discret">{x.manque}</span>}</dd>
                    {x.valeur ? <BoutonCopier texte={x.valeur} libelle="Copier" classe="btn btn-fantome btn-petit" /> : null}
                  </div>
                ))}
              </dl>
              <a className="btn btn-second" href={accueilSkanFact(config)} target="_blank" rel="noopener">
                Ouvrir SkanFact <Icone nom="externe" taille={14} />
              </a>
            </div>
          ) : null}
          {jumeaux.length ? (
            <p className="message message-attention" role="alert">
              <span>
                <b>{jumeaux.length} clients portent ce matricule dans SkanFact</b>, écrit autrement : {jumeaux.map((c) => c.raison_sociale).join(", ")}. Un seul est le bon. Ouvrez leurs
                fiches, reliez celui qui doit recevoir les factures {deNom(boutique.nom)}, et corrigez l&apos;autre dans SkanFact.
              </span>
            </p>
          ) : null}
          {trouves.length > 0 ? (
            <ul className="fa-clients" role="list" aria-label="Clients trouvés dans SkanFact">
              {trouves.map((c) => {
                const fiche = lienEcran(config, c.ecran);
                const deja = f.autres.filter((x) => x.client === c.id);
                const vu = compareClient(c.identifiant, donne);
                // Trouvé par son nom seul, sans numéro à comparer : à confirmer aussi. (Un numéro tapé à la main le désigne déjà.)
                const doute = vu.sien === "non" || (vu.sien === "inconnu" && c.par === "nom");
                return (
                  <li key={c.id} className="fa-client">
                    <span className="initiale" aria-hidden="true">{c.raison_sociale.trim().charAt(0).toUpperCase()}</span>
                    <span className="fa-client-nom">
                      <b>{c.raison_sociale}</b>
                      <span className="discret">{[numeroMontre(c.identifiant) ?? "sans matricule", c.pays, c.devise].filter(Boolean).join(" · ")}</span>
                      {vu.mot ? <span className={`ui-etat ui-etat-point ${vu.sien === "oui" ? "ui-etat-vert" : "ui-etat-ambre"}`}>{vu.mot}</span> : null}
                      {deja.length ? <span className="ui-etat ui-etat-point ui-etat-ambre">Déjà relié à {deja.map((x) => x.nom).join(", ")}</span> : null}
                    </span>
                    <span className="fa-client-gestes">
                      {fiche ? (
                        <a href={fiche} target="_blank" rel="noopener" className="btn btn-fantome"
                          aria-label={`Voir la fiche de ${c.raison_sociale} dans SkanFact (nouvel onglet)`}>
                          Voir <Icone nom="externe" taille={14} />
                        </a>
                      ) : null}
                      {!superAdmin ? <span className="aide">Un super-administrateur le relie.</span>
                        : jumeaux.includes(c) || doute || deja.length ? (
                          // Un doute sur le bon client : le geste demande d'abord, avec ce qui cloche.
                          <Confirmation id={`relier-${c.id}`} declencheur="Relier à ce client" classeDeclencheur="btn btn-second"
                            titre={`Facturer ${boutique.nom} au nom de « ${c.raison_sociale} » ?`}
                            texte={[jumeaux.includes(c) ? "Un autre client porte le même matricule." : null, doute ? vu.phrase : null,
                              deja.length ? `Il est déjà relié à ${deja.map((x) => x.nom).join(", ")}.` : null, "Les factures de l'abonnement partiront à ce nom."].filter(Boolean).join(" ")}
                            action={`${base}/lier`} champs={{ client: c.id, confirme: "1" }} bouton="Oui, c'est lui" classeBouton="btn btn-primaire btn-petit" />
                        ) : (
                          <form action={`${base}/lier`} method="post">
                            <input type="hidden" name="client" value={c.id} />
                            <button type="submit" className="btn btn-primaire">Relier à ce client</button>
                          </form>
                        )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
        <Regles config={config} hote={hote} avis={f.dernier_avis} branche={f.avis_recus} />
      </div>
    );
  }

  /* ------------------------------------------------ reliée : la lecture */
  const lien = f.lien;
  const [lecture, contrats, { data: droits }] = await Promise.all([
    relire(config, boutique.id, lien.client), contratsDuClient(config, lien.client),
    clientService().rpc("console_droits_boutique", { p_acteur: user.id, p_boutique_id: boutique.id }),
  ]);
  // La prochaine facture, gardée pour le commerçant (son Abonnement, ses conditions) : la console seule lit SkanFact.
  const suivi = lien.contrat && contrats.ok ? contrats.donnees.find((c) => c.id === lien.contrat) : null;
  if (suivi) {
    await clientService().rpc("console_noter_echeance", {
      p_boutique_id: boutique.id, p_contrat: suivi.id, p_prochaine: suivi.actif ? suivi.prochaine.slice(0, 10) : null, p_periode: suivi.periode,
    });
  }
  const d = droits as DonneesDroits | null;
  // La lecture vient d'être gardée : la relire en base la rend avec les consignes (« à ne pas payer » n'est plus en retard).
  const [{ data: apres }, paiement] = await Promise.all([
    lecture.ok ? clientService().rpc("console_facturation", { p_boutique_id: boutique.id }) : Promise.resolve({ data: null }), paiementSkanEcom(),
  ]);
  if (apres) f = apres as Facturation;
  const situation = f.situation;
  const factures = f.factures ?? [];
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date());
  // Une consigne choisie, son e-mail pas encore parti : il se relit sous sa facture (alpha, console N124).
  const aRelire: ARelire | null = superAdmin && messages.relire && ["", "ne_pas_payer", "repoussee"].includes(messages.genre ?? "") ? {
    numero: messages.relire, genre: (messages.genre ?? "") as ARelire["genre"], echeance: jourValide(messages.echeance), mot: (messages.mot ?? "").slice(0, 300), sujet: messages.sujet, texte: messages.texte, enregistree: messages.enregistree === "1",
  } : null;
  const instant = new Date();
  const lueLe = lecture.ok ? instant.toISOString() : f.lue_le;
  const maintenant = instant.getTime();
  const fiche = lienEcran(config, situation?.client.ecran);
  const sonMatricule = situation?.client.identifiant ?? lien.identifiant;
  const aussi = f.autres.filter((x) => x.client === lien.client).map((x) => x.nom);
  const vu = compareClient(sonMatricule, donne);
  const mauvais = [
    vu.sien === "non" ? vu.phrase : null,
    aussi.length ? `Ce client est aussi relié à ${aussi.join(", ")}.` : null,
  ].filter((x): x is string => x !== null);

  return (
    <div className="pile">
      {bandeaux}
      {!lecture.ok ? (
        <p className="message message-erreur" role="alert">
          {lecture.statut === 404
            ? `« ${lien.raison_sociale} » n'est plus un client de l'entreprise SkanEcom dans SkanFact : reliez la boutique à son client actuel.`
            : `${lecture.raison}.`}{" "}
          {f.lue_le ? `Ci-dessous, la situation lue le ${dateJournal(f.lue_le)}.` : "Aucune situation n'a encore été lue."}
        </p>
      ) : null}

      <div className="grille-2">
        <div className="pile">
          <section className="carte" aria-labelledby="t-fa-situation">
            <div className="carte-tete">
              <div>
                <h2 id="t-fa-situation" className="carte-titre-icone"><Icone nom="billet" /> Situation</h2>
                <p>
                  {lueLe ? <>Lue dans SkanFact le {dateJournal(lueLe)}{situation?.au ? <>, arrêtée au {jourLisible(situation.au)}</> : null}.</> : "Pas encore lue."}{" "}
                  <Link href={base} className="fa-relire">Relire</Link>
                </p>
              </div>
            </div>
            {situation ? <Soldes situation={situation} config={config} /> : null}
          </section>

          <Relancer base={base} slug={slug} nom={boutique.nom} factures={factures} courriels={f.courriels} contact={f.contact} paiement={paiement} relances={f.relances} maintenant={maintenant}
            repris={aRelire ? undefined : { sujet: messages.sujet, texte: messages.texte }} />

          <section className="carte" aria-labelledby="t-fa-factures">
            <div className="carte-tete">
              <div>
                <h2 id="t-fa-factures" className="carte-titre-icone"><Icone nom="fichier" /> Factures à payer</h2>
                <p>
                  {factures.length === 0
                    ? "Aucune : tout ce que SkanFact a facturé à ce client est réglé."
                    : `${factures.length} facture${factures.length > 1 ? "s" : ""}, la plus récente en haut.`}
                </p>
              </div>
            </div>
            {factures.length ? (
              <div className="defile">
                <table className="tableau fa-factures">
                  <thead>
                    <tr><th>Facture</th><th>Échéance</th><th className="fa-num">Reste à payer</th></tr>
                  </thead>
                  <tbody>
                    {factures.map((x) => {
                      const ecran = lienEcran(config, x.ecran);
                      const j = x.echeance && x.consigne?.genre !== "ne_pas_payer" ? joursDepuis(x.echeance, maintenant) : null;
                      return (
                        <Fragment key={x.id}>
                        <tr data-suite="">
                          <td>
                            {ecran ? (
                              <a href={ecran} target="_blank" rel="noopener" className="fa-numero"
                                aria-label={`${x.numero ?? "La facture"}, à ouvrir dans SkanFact (nouvel onglet)`}>
                                {x.numero ?? "Sans numéro"} <Icone nom="externe" taille={12} />
                              </a>
                            ) : (
                              <b className="fa-numero">{x.numero ?? "Sans numéro"}</b>
                            )}
                            <span className="fa-detail discret">{x.objet ? `${x.objet} · ` : ""}émise le {jourLisible(x.datePiece)}</span>
                          </td>
                          <td className="whitespace-nowrap">
                            <span className="tabular-nums">{jourLisible(x.echeance)}</span>
                            {j === null ? null : j > 0 ? (
                              <span className="fa-detail"><span className={`ui-etat ui-etat-point ${x.dite_payee ? "ui-etat-ambre" : "ui-etat-rouge"}`}>échue depuis {j} j</span></span>
                            ) : j === 0 ? (
                              <span className="fa-detail"><span className="ui-etat ui-etat-point ui-etat-ambre">échoit aujourd&apos;hui</span></span>
                            ) : (
                              <span className="fa-detail discret">dans {-j} j</span>
                            )}
                          </td>
                          <td className="fa-num">
                            <b className="tabular-nums whitespace-nowrap">{montant(x.reste, x.devise)}</b>
                            {x.reste !== x.netAPayer ? <span className="fa-detail discret tabular-nums whitespace-nowrap">sur {montant(x.netAPayer, x.devise)}</span> : null}
                          </td>
                        </tr>
                        <tr className="fa-suite"><td colSpan={3}><SuiviFacture base={base} nom={boutique.nom} contact={f.contact?.nom ?? null} facture={x} aujourdhui={aujourdhui} peutConsigner={superAdmin}
                          courriels={f.courriels} aRelire={aRelire?.numero === x.numero ? aRelire : null} /></td></tr>
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </div>

        <div className="pile">
          <section className="carte" aria-labelledby="t-fa-client">
            <div className="carte-tete">
              <div>
                <h2 id="t-fa-client" className="carte-titre-icone"><Icone nom="personne" /> Client SkanFact</h2>
                <p>Les factures {deNom(boutique.nom)} sont faites à son nom.</p>
              </div>
            </div>
            <dl className="liste-def fa-fiche">
              <div><dt>Raison sociale</dt><dd>{situation?.client.raisonSociale ?? lien.raison_sociale}</dd></div>
              <div><dt>{noyauMatricule(sonMatricule) || !sonMatricule ? "Matricule" : "Identité"}</dt><dd className="tabular-nums">{numeroMontre(sonMatricule) ?? "—"}</dd></div>
              <div><dt>Relié le</dt><dd className="tabular-nums">{dateJournal(lien.lie_le)}{lien.lie_par ? <span className="discret"> · {lien.lie_par}</span> : null}</dd></div>
            </dl>
            {mauvais.length ? (
              <p className="message message-attention" role="note"><span>{mauvais.join(" ")} Si ce n&apos;est pas le bon client, déliez-le et cherchez à nouveau.</span></p>
            ) : null}
            <div className="carte-pied fa-pied">
              {fiche ? (
                <a href={fiche} target="_blank" rel="noopener" className="btn btn-second">
                  Sa fiche dans SkanFact <Icone nom="externe" taille={14} />
                </a>
              ) : null}
              {superAdmin ? <details className="fa-delier">
                <summary className="btn btn-fantome">Délier</summary>
                <form action={`${base}/delier`} method="post" className="pile">
                  {suivi?.actif ? (
                    <>
                      <p className="aide">
                        Son abonnement est <b>actif</b> : prochaine facture le {jourLisible(suivi.prochaine)}, au nom de « {situation?.client.raisonSociale ?? lien.raison_sociale} ».
                        Si ce n&apos;est pas le bon client, arrêtez-le en même temps ; délié seulement, il continue de facturer ce nom.
                      </p>
                      <button type="submit" name="suspendre" value="1" className="btn btn-danger">Suspendre l&apos;abonnement et délier</button>
                      <button type="submit" className="btn btn-second">Délier seulement</button>
                    </>
                  ) : (
                    <>
                      <p className="aide">La console oubliera ce client et sa situation. Dans SkanFact, rien ne change : ni le client, ni ses factures.</p>
                      <button type="submit" className="btn btn-danger">Délier ce client</button>
                    </>
                  )}
                </form>
              </details> : null}
            </div>
          </section>
          {superAdmin ? (
            <AbonnementSkanFact base={base} config={config} nom={boutique.nom} suivi={lien.contrat} offre={d?.offre ?? null} premiereLe={d?.premiere_le ?? null} contrats={contrats} maintenant={instant}
              valeurs={{ objet: messages.objet, designation: messages.designation, prix: messages.prix, prix_en: messages.prix_en, tva: messages.tva, periode: messages.periode,
                prochaine: messages.prochaine, emettre_seul: messages.emettre_seul }} />
          ) : <p className="message">L&apos;abonnement de {boutique.nom} se tient dans SkanFact, par un super-administrateur.</p>}
          <Regles config={config} hote={hote} avis={f.dernier_avis} branche={f.avis_recus} />
        </div>
      </div>
    </div>
  );
}

/** Ce qui reste à payer, par devise ; le retard ; le dernier règlement. */
function Soldes({ situation: s, config }: { situation: SituationSkanFact; config: NonNullable<ReturnType<typeof configSkanFact>> }) {
  const retard = s.retard;
  const ecranRetard = lienEcran(config, retard?.ecran);
  return (
    <div className="pile fa-soldes">
      {s.soldes.length === 0 ? (
        <p className="fa-ajour"><span className="ui-etat ui-etat-point ui-etat-vert">À jour</span> Rien à payer.</p>
      ) : (
        s.soldes.map((d) => (
          <dl key={d.devise} className="chiffres-cles fa-chiffres">
            <div className="chiffre-cle">
              <dt>Reste à payer</dt>
              <dd>{montant(d.reste, d.devise)}</dd>
              <p className="aide">{d.facturesAPayer} facture{d.facturesAPayer > 1 ? "s" : ""}</p>
            </div>
            <div className={`chiffre-cle${d.facturesEchues ? " fa-echu" : ""}`}>
              <dt>Dont échu</dt>
              <dd>{montant(d.echu, d.devise)}</dd>
              <p className="aide">{d.facturesEchues ? `${d.facturesEchues} facture${d.facturesEchues > 1 ? "s" : ""} échue${d.facturesEchues > 1 ? "s" : ""}` : "rien d'échu"}</p>
            </div>
          </dl>
        ))
      )}
      {retard ? (
        <p className="fa-retard">
          <Icone nom="alerte" taille={16} />
          <span>
            En retard depuis <b>{retard.jours} jour{retard.jours > 1 ? "s" : ""}</b> : {ecranRetard
              ? <a href={ecranRetard} target="_blank" rel="noopener">{retard.numero ?? "la facture"}</a>
              : (retard.numero ?? "une facture")}, échue le {jourLisible(retard.depuis)}.
          </span>
        </p>
      ) : null}
      <p className="aide">
        {s.dernierReglement
          ? <>Dernier règlement : <b className="tabular-nums">{montant(s.dernierReglement.montant, s.dernierReglement.devise)}</b> le {jourLisible(s.dernierReglement.date)}{s.dernierReglement.facture ? `, sur ${s.dernierReglement.facture}` : ""}.</>
          : "Aucun règlement enregistré dans SkanFact."}
      </p>
    </div>
  );
}

/** Ce que fait la console, et si les avis de SkanFact arrivent. */
function Regles({ config, hote, avis, branche }: {
  config: NonNullable<ReturnType<typeof configSkanFact>>;
  hote: string | null;
  avis: Facturation["dernier_avis"];
  branche?: boolean;
}) {
  return (
    <section className="carte" aria-labelledby="t-fa-regles">
      <div className="carte-tete">
        <div>
          <h2 id="t-fa-regles" className="carte-titre-icone"><Icone nom="fichier" /> Les factures se font dans SkanFact</h2>
        </div>
      </div>
      <ul className="sp-regles" role="list">
        {REGLES.map((r) => (
          <li key={r.icone}>
            <span className="sp-regle-icone" aria-hidden="true"><Icone nom={r.icone} taille={16} /></span>
            <span>{r.texte}</span>
          </li>
        ))}
      </ul>
      <p className="aide fa-avis">
        {avis
          ? <>Dernier avis reçu de SkanFact : {EVENEMENTS[avis.evenement] ?? avis.evenement}, le {dateJournal(avis.recu_le)}.</>
          : branche ? <>Aucun avis reçu de SkanFact pour ce client, pour l&apos;instant.</>
          : <>Aucun avis reçu de SkanFact pour l&apos;instant. L&apos;abonnement se fait une fois, dans SkanFact, vers cette adresse :
              <code className="code-secret fa-adresse">https://{hote ?? "console"}/crochets/skanfact</code></>}
      </p>
      <div className="carte-pied">
        <a className="btn btn-second btn-bloc" href={accueilSkanFact(config)} target="_blank" rel="noopener">
          Ouvrir SkanFact <Icone nom="externe" taille={14} />
        </a>
      </div>
    </section>
  );
}
