import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { type MiseEnPlace as DonneesMiseEnPlace } from "@/lib/console/mise-en-place";
import { clientService } from "@/lib/console/service";
import { boutiqueConsole } from "@/lib/console/boutique-lue";
import { lecture } from "@/lib/console/lecture";
import { exigeAdmin } from "@/lib/console/session";
import { LIBELLES_THEME, adresseVitrine, dateJournal, jourCourt, jourTunis } from "@/lib/console/libelles";
import { equipeDe } from "@/lib/console/equipe-serveur";
import { SOURCES_PROSPECT, motDuProspect } from "@/lib/console/prospects";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { formateMontant } from "@/lib/prix";
import { detailComplet, libelleAction, lienJournal } from "@/lib/console/journal";
import { hoteLocal } from "@/lib/console/etat";
import { SANS_FORMULE, prixDit, type DonneesFormules } from "@/lib/console/formules";
import { initiales, styleAvatar } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { MiseEnPlace } from "@/components/console/MiseEnPlace";
import { CarteClient, type Contact } from "@/components/console/CarteClient";
import { MOTIFS_SUSPENSION } from "@/lib/console/libelles";
import { ChoixMetier } from "@/components/console/ChoixMetier";
import type { Metier } from "@/lib/console/metiers";
import { aFaireMaintenant } from "@/lib/console/ouverture";
import { attendOuverture } from "@/lib/maintenance";
import { titreBoutique } from "@/lib/console/titre-boutique";
import { DepannageBoutique, type DonneesMaintenance } from "@/components/console/Depannage";
import { BranchementDomaine } from "@/components/console/BranchementDomaine";
import { configDomaines, hotePlateforme, type Branchement } from "@/lib/console/domaines-cloudflare";
import { colisFinis, tauxRefus } from "@/lib/console/refus";
import { SEUILS, depuis, vigilances, type ConditionsLues, type ErreursLues, type LignePilotage, type Quotas, type Sante, type SurveillanceLue } from "@/lib/console/pilotage";
import { CANAUX, nomMois, type DonneesConsommation } from "@/lib/console/consommation";
import { Mesure } from "@/components/console/JaugeEnvois";
import { resumeEcarts, type DonneesDroits } from "@/lib/console/droits";
import { configSkanFact } from "@/lib/console/skanfact";
import { Liste } from "@/components/console/Liste";
import type { Piece } from "@/lib/identite";
import { enCoursDit, type DepartLu, type EnCours } from "@/lib/console/depart";
import { activiteDite, choixSources, sourceDite, type AvantCliente, type SourceDemo } from "@/lib/console/cliente";
import { DevientCliente } from "@/components/console/DevientCliente";
import { Confirmation } from "@/components/console/Confirmation";

/** Ce que rend public.console_tableau pour une boutique, sur la période. */
type Activite = { id: string; recues: number; livrees: number; livres_colis?: number; refusees: number; chiffre: number; precedent: { recues: number; chiffre: number } };

type Fiche = {
  boutique: { id: string; slug: string; nom: string; statut: string; langue_defaut: string; created_at: string; demonstration: boolean };
  domaines: { hote: string; type: string; principal: boolean; statut_certificat: string }[];
  theme: { code: string; version: number; updated_at: string } | null;
  compteurs: { produits: number; publies: number; variantes: number; categories: number };
  journal: { at: string; action: string; cible: string | null; acteur: string | null; acteur_nom: string | null; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null }[];
};

const CERTIFICAT: Record<string, { texte: string; classe: string }> = {
  actif: { texte: "Actif", classe: "ui-etat ui-etat-point ui-etat-vert" },
  erreur: { texte: "En erreur", classe: "ui-etat ui-etat-point ui-etat-rouge" },
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params) };
}

/* La vue d'ensemble d'une boutique : ses domaines, son équipe, sa marque,
   son catalogue et le journal de tout ce que la console y a fait. */
export default async function FicheBoutique({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; cree?: string; ok?: string; metier?: string; modele?: string; carte?: string }>;
}) {
  const { user, role } = await exigeAdmin();
  // Le support aide sans engager : formule, statut, retrait d'un domaine restent au super-administrateur.
  const superAdmin = role === "super_admin";
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { data, error } = await boutiqueConsole(slug);
  if (error) throw new Error(`Boutique illisible : ${error.message}`);
  if (!data) notFound();
  const f = data as Fiche;
  const b = f.boutique;
  const hoteConsole = (await headers()).get("host");
  // Une boutique vide peut recevoir le préréglage d'un métier.
  const vide = f.compteurs.categories === 0 && f.compteurs.produits === 0;
  const [equipe, { data: miseEnPlace }, { data: dm }, { data: df }, { data: dn }, { data: dp }, { data: dsa }, { data: dt }, { data: dc }, { data: dsu }, { data: dco }, { data: ddr }, { data: dsv }, { data: dbr }, { data: dcg }, { data: der }, { data: dmt }, { data: dde }, { data: dec }, { data: did }, { data: dpr }] = await Promise.all([
    equipeDe(b.id),
    clientService().rpc("console_mise_en_place", { p_boutique_id: b.id }),
    // Les métiers : le choix d'une boutique vide, et leur nom au journal.
    clientService().rpc("console_metiers", { p_acteur: user.id }),
    lecture("console_formules", { p_acteur: user.id }),
    clientService().rpc("console_notes", { p_acteur: user.id, p_boutique_id: b.id }),
    // L'activité et la santé de la boutique : les mêmes chiffres et les mêmes signaux que l'accueil et le tableau de bord.
    lecture("console_pilotage"),
    lecture("console_sante", { p_acteur: user.id }),
    clientService().rpc("console_tableau", { p_acteur: user.id, p_jours: 30 }),
    clientService().rpc("console_contact", { p_acteur: user.id, p_boutique_id: b.id }),
    b.statut === "suspendue" ? clientService().rpc("console_suspension", { p_acteur: user.id, p_boutique_id: b.id }) : Promise.resolve({ data: null }),
    // Ses envois du mois face à son quota (la même lecture que la page Consommation).
    clientService().rpc("console_consommation", { p_acteur: user.id }),
    // Ses écarts à sa formule (onglet Formule) et son prix propre.
    clientService().rpc("console_droits_boutique", { p_acteur: user.id, p_boutique_id: b.id }),
    // Ce que la surveillance horaire a relevé sur sa vitrine, ses files, son domaine d'envoi.
    lecture("console_surveillance", { p_acteur: user.id }),
    // Ses domaines à lui, chez Cloudflare : branchés, ou ce qu'il reste à poser.
    clientService().rpc("console_branchements", { p_acteur: user.id, p_boutique_id: b.id }),
    // Ses conditions de service acceptées, ou non (une démonstration n'en a pas à accepter) ; ses erreurs de l'application ces 24 heures.
    b.demonstration ? Promise.resolve({ data: null }) : lecture("console_conditions_etat", { p_acteur: user.id }),
    lecture("console_erreurs_etat", { p_acteur: user.id }),
    lecture("console_maintenance", { p_acteur: user.id }),
    // Fermée : la date promise pour ses données ; fermée ou suspendue : ce que ses clients attendent encore.
    b.statut === "fermee" ? lecture("console_departs") : Promise.resolve({ data: null }),
    b.statut === "fermee" || b.statut === "suspendue" ? clientService().rpc("console_en_cours", { p_boutique_id: b.id }) : Promise.resolve({ data: null }),
    clientService().rpc("console_identite", { p_acteur: user.id, p_boutique_id: b.id }),
    // Le prospect qu'il était : ce qu'il avait écrit avant d'être client.
    clientService().rpc("console_prospect_de", { p_acteur: user.id, p_boutique_id: b.id }),
  ]);
  const prospect = dpr as { id: string; nom: string; source: string; note: string | null; le: string } | null;
  const motAvant = motDuProspect(prospect?.note);
  // Ses données effacées, il n'y a plus de vue d'ensemble : seulement son départ.
  const sonDepart = ((dde ?? []) as DepartLu[]).find((x) => x.id === b.id);
  if (sonDepart?.efface_le) redirect(`/boutiques/${b.slug}/depart`);
  // Une démonstration sans commande récente peut recevoir une activité simulée.
  const { count: nbCommandes } = b.demonstration
    ? await clientService().from("commandes").select("id", { count: "exact", head: true }).eq("boutique_id", b.id).gte("created_at", jourTunis(-90))
    : { count: null };
  // Le préfixe des numéros de commande : réglé ici seulement (la boutique ne le change pas).
  const { data: prefixeReglage } = await clientService().from("reglages").select("valeur")
    .eq("boutique_id", b.id).eq("cle", "commande.prefixe_numero").maybeSingle();
  const prefixe = typeof prefixeReglage?.valeur === "string" ? prefixeReglage.valeur.trim().toUpperCase() : "";
  const prefixeDefaut = b.slug.replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase();
  const dom = configDomaines();
  const branchements = ((dbr ?? []) as { hote: string; type: string; branchement: Branchement | null }[])
    .filter((x) => x.type === "personnalise" && !hotePlateforme(x.hote) && x.branchement?.statut !== "actif");
  const droitsBoutique = (ddr ?? null) as DonneesDroits | null;
  const sonPrix = prixDit(droitsBoutique?.offre ?? { prix: droitsBoutique?.prix_boutique ?? null });
  const ecarts = droitsBoutique ? resumeEcarts(droitsBoutique) : { ajoutes: 0, retires: 0 };
  const ouvertsBoutique = droitsBoutique ? droitsBoutique.droits.filter((x) => x.effectif).length : 0;
  const maintenant = new Date().getTime();
  const ligne = ((dp ?? []) as LignePilotage[]).find((x) => x.id === b.id) ?? null;
  const sante = ((dsa ?? []) as Sante[]).find((x) => x.id === b.id) ?? null;
  const activite = (((dt ?? { boutiques: [] }) as { boutiques: Activite[] }).boutiques).find((x) => x.id === b.id) ?? null;
  const consommation = (dco ?? null) as DonneesConsommation | null;
  const envois = consommation?.boutiques.find((x) => x.id === b.id) ?? null;
  const quotas: Quotas | null = envois && !b.demonstration && b.statut === "active" ? {
    boutiques: CANAUX.flatMap(({ cle }) => (envois[cle].quota === null ? [] : [{ id: b.id, canal: cle, envoyes: envois[cle].envoyes, quota: envois[cle].quota! }])),
    forfaits: { email: null, sms: null }, mois: { email: 0, sms: 0 }, jour: { email: 0, sms: 0 },
  } : null;
  // (la surveillance elle-même, si elle ne tourne plus, se dit à l'accueil, pas sur chaque boutique)
  const surveillance = dsv ? { ...(dsv as SurveillanceLue), derniere_heure: null } : null;
  const conditions = (dcg ?? null) as ConditionsLues | null;
  const maintenance = (dmt ?? { plateforme: null, boutiques: [] }) as DonneesMaintenance;
  const enPause = maintenance.boutiques.find((x) => x.id === b.id) ?? null;
  const erreurs = ((Array.isArray(der) ? der : []) as ErreursLues).filter((x) => x.boutique_id === b.id);
  const signaux = ligne ? vigilances([ligne], maintenant, { skanfact: configSkanFact() !== null, sante: sante ? [sante] : [], quotas, surveillance, conditions, erreurs, maintenance, departs: sonDepart ? [sonDepart] : [] }) : [];
  const refus = activite ? tauxRefus(activite) : null;
  const suspension = (dsu ?? null) as { motif: string | null; message: string | null; le: string } | null;
  const contact = (dc ?? null) as Contact | null;
  const enCours = dec ? enCoursDit(dec as EnCours) : [];
  const pourEquipe = b.statut === "active" && attendOuverture(enPause?.message);
  const numeroClient = contact?.telephone ?? contact?.whatsapp ?? null;
  const maintenantFaire = aFaireMaintenant({ slug: b.slug, statut: b.statut, signaux, enCours, pourEquipe, etapes: (miseEnPlace as DonneesMiseEnPlace | null)?.etapes ?? [] });
  const notes = (dn ?? []) as { id: number; texte: string; epinglee: boolean; le: string; auteur: string | null; vous: boolean; rappel: string | null; rappel_fait_le: string | null }[];
  const aujourdhui = jourTunis();
  // Un rappel venu passe devant (après les épinglées) : c'est ce qu'il y a à faire.
  const echu = (n: (typeof notes)[number]) => Boolean(n.rappel && !n.rappel_fait_le && n.rappel <= aujourdhui);
  notes.sort((a, b) => Number(b.epinglee) - Number(a.epinglee) || Number(echu(b)) - Number(echu(a)));
  const formules = (df ?? { formules: [], droits: [], boutiques: [] }) as DonneesFormules;
  const codeFormule = formules.boutiques.find((x) => x.id === b.id)?.formule ?? null;
  const formule = formules.formules.find((x) => x.code === codeFormule) ?? null;
  const metiers = (dm ?? []) as Metier[];
  // Une démonstration vide : les démonstrations dont elle peut prendre le catalogue (même métier d'abord).
  const sourcesDemo = b.demonstration && superAdmin && f.compteurs.produits === 0
    ? (((await clientService().rpc("console_sources_demonstration", { p_cible: b.id })).data ?? []) as
        SourceDemo[])
    : [];
  // Ce qu'elle porte d'inventé, et à qui on la montre : dit avant d'en faire une cliente ou de la vider.
  const avantCliente = b.demonstration && superAdmin
    ? ((await clientService().rpc("console_avant_cliente", { p_acteur: user.id, p_boutique_id: b.id })).data ?? null) as AvantCliente | null
    : null;
  const sources = choixSources(sourcesDemo, avantCliente?.metier?.nom ?? null);
  // Une démonstration ouverte peut se montrer sur le site public de SkanEcom (ses modèles).
  const surLeSite = b.demonstration && Boolean(process.env.NEXT_PUBLIC_SITE_HOTE)
    ? Boolean((await clientService().rpc("console_sur_le_site", { p_acteur: user.id, p_boutique_id: b.id })).data)
    : null;
  const nomsFormules = new Map(formules.formules.map((x) => [x.code, x.nom]));
  const nomsMetiers = new Map(metiers.map((m) => [m.code, m.nom]));
  const nomsDroits = new Map(formules.droits.map((d) => [d.code, d.libelle]));
  const actifs = equipe.filter((m) => m.actif);
  const enAttente = actifs.filter((m) => m.en_attente).length;
  // Le retour d'un geste fait dans une carte s'affiche dans cette carte.
  const retour = (carte: string) => messages.carte !== carte ? null : messages.erreur
    ? <p className="message message-erreur bt-retour" role="alert">{messages.erreur}</p>
    : messages.ok ? <p className="message message-succes bt-retour" role="status">{messages.ok}</p> : null;

  return (
    <div className="pile">
      {messages.cree ? (
        <p className="message message-succes" role="status">
          {messages.modele
            ? `Boutique créée, en préparation, avec l'apparence, les réglages, la livraison et les rayons de ${messages.modele}. Posez son logo et ses images, importez son catalogue, invitez son propriétaire, puis ouvrez-la.`
            : messages.metier
            ? "Boutique créée, en préparation, avec les rayons, les caractéristiques, la palette et l'accueil de son métier. Réglez sa marque, importez son catalogue, invitez son propriétaire, puis ouvrez-la."
            : "Boutique créée, en préparation. Réglez sa marque, importez son catalogue, invitez son propriétaire, puis ouvrez-la."}
        </p>
      ) : null}
      {messages.ok && !messages.carte ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
      {messages.erreur && !messages.carte ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

      {suspension ? (
        <div className="message message-attention fb-suspension" role="status">
          <span>
            <b>Suspendue depuis le {dateJournal(suspension.le).split(" ")[0]}</b>
            {suspension.motif ? <> · {MOTIFS_SUSPENSION[suspension.motif] ?? suspension.motif}</> : null}
            {suspension.message ? <> — son équipe lit en tête de son backoffice : « {suspension.message} »</> : <> — sans message à son équipe.</>}
          </span>
        </div>
      ) : null}

      {/* Une ligne, ce qu'il y a à faire maintenant : le signal le plus pressant, sinon l'étape suivante. */}
      <p className="fb-maintenant" data-niveau={maintenantFaire.niveau}>
        <Icone nom={maintenantFaire.niveau === "calme" ? "succes" : "alerte"} taille={16} />
        <span><b>{maintenantFaire.niveau === "calme" ? "Rien à faire maintenant" : "À faire maintenant"}</b> : {maintenantFaire.texte}</span>
        {maintenantFaire.appeler && numeroClient ? <a href={`tel:${numeroClient}`} className="btn btn-primaire btn-petit"><Icone nom="telephone" taille={13} /> Appeler {contact?.nom ?? "le commerçant"}</a> : null}
        {maintenantFaire.href ? <Link href={maintenantFaire.href} className="btn btn-second btn-petit">{maintenantFaire.geste} <Icone nom="droite" taille={13} /></Link> : null}
      </p>

      <div className="grille-2 fb-tete">
        <CarteClient slug={b.slug} boutiqueId={b.id} contact={contact} retour={retour("client")} piece={(did ?? null) as Piece | null} peutLire={superAdmin} />
        {activite ? (
          <section className="carte" aria-labelledby="t-activite" id="activite">
            <div className="carte-tete">
              <div>
                <h2 id="t-activite" className="carte-titre-icone"><Icone nom="graphique" /> Activité · 30 jours</h2>
                <p>
                  {sante?.derniere_commande ? <>Dernière commande il y a {depuis(sante.derniere_commande, maintenant)}</> : "Aucune commande encore"}
                  {b.demonstration ? " · démonstration : hors tableau de bord" : null}
                </p>
              </div>
            </div>
            <dl className="bt-activite">
              <div><dt>Reçues</dt><dd className="tabular-nums">{activite.recues}</dd></div>
              <div><dt>Livrées</dt><dd className="tabular-nums">{activite.livrees}</dd></div>
              <div data-alerte={refus !== null && colisFinis(activite) >= SEUILS.refusMinimum && refus >= SEUILS.refusAttention ? "" : undefined}>
                <dt>Refus</dt><dd className="tabular-nums">{refus === null ? "—" : `${Math.round(refus * 100)} %`}{refus === null ? null : <small className="bt-base"> sur {colisFinis(activite)} colis terminés</small>}</dd>
              </div>
              <div><dt>Chiffre livré</dt><dd className="tabular-nums">{formateMontant(activite.chiffre)} <small>TND</small></dd></div>
            </dl>
            {signaux.length ? (
              <ul className="bt-signaux" role="list">
                {signaux.map((v) => (
                  <li key={v.cle} data-niveau={v.niveau}><Link href={v.href}><span className="pl-point" aria-hidden="true" />{v.texte}</Link></li>
                ))}
              </ul>
            ) : <p className="aide bt-signaux-calme"><Icone nom="coche" taille={14} /> Rien à signaler.</p>}
            <div className="carte-pied">
              <Link href={`/tableau?boutique=${b.slug}`} className="btn-lien aide inline-flex items-center gap-1 whitespace-nowrap">Comparer aux autres boutiques <Icone nom="droite" taille={12} /></Link>
            </div>
          </section>
        ) : null}
      </div>

      {miseEnPlace ? <MiseEnPlace slug={b.slug} boutiqueId={b.id} donnees={miseEnPlace as DonneesMiseEnPlace} replie={b.statut !== "en_preparation" && !pourEquipe} /> : null}

      <div className="grille-2">
        <div className="pile">
          <section className="carte" aria-labelledby="t-domaines">
            <div className="carte-tete">
              <div>
                <h2 id="t-domaines" className="carte-titre-icone"><Icone nom="domaine" /> Domaines</h2>
                <p>Les adresses qui mènent à la vitrine. Le principal sert aux liens et au référencement.</p>
              </div>
            </div>
            {retour("domaines")}
            <div className="defile">
              <table className="tableau">
                <thead><tr><th>Domaine</th><th>Rôle</th><th>Certificat</th><th aria-label="Gestes" /></tr></thead>
                <tbody>
                  {f.domaines.map((d) => (
                    <tr key={d.hote}>
                      <td>
                        <a href={adresseVitrine(d.hote, hoteConsole)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5">
                          {d.hote} <Icone nom="externe" taille={12} className="discret" />
                        </a>
                      </td>
                      <td>{d.principal ? <span className="ui-etat">Principal</span> : <span className="discret">Secondaire</span>}</td>
                      <td>
                        {/* Un domaine local n'a pas de certificat : il ne se vérifie pas (État technique). */}
                        {hoteLocal(d.hote) ? <span className="ui-etat ui-etat-point">Local</span> : (
                          <span className={CERTIFICAT[d.statut_certificat]?.classe ?? "ui-etat ui-etat-point ui-etat-ambre"}>
                            {CERTIFICAT[d.statut_certificat]?.texte ?? "En attente"}
                          </span>
                        )}
                      </td>
                      <td className="text-end">
                        {d.principal ? null : (
                          <form action={`/boutiques/${b.slug}/domaines`} method="post" className="bt-domaine-gestes">
                            <input type="hidden" name="boutique_id" value={b.id} />
                            <input type="hidden" name="hote" value={d.hote} />
                            <button type="submit" name="geste" value="principal" className="btn-lien" aria-label={`Rendre ${d.hote} principal`}>Rendre principal</button>
                            {d.type === "personnalise" && superAdmin ? (
                              <button type="submit" name="geste" value="retirer" className="btn-lien bt-retirer" aria-label={`Retirer le domaine ${d.hote}`}>Retirer</button>
                            ) : null}
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {branchements.length ? (
              <div className="bt-branchements">
                {branchements.map((x) => (
                  <BranchementDomaine key={x.hote} hote={x.hote} slug={b.slug} boutiqueId={b.id} branchement={x.branchement}
                    cible={dom.cible} saas={dom.saas.mode !== "aucun"} />
                ))}
              </div>
            ) : null}
            <form action={`/boutiques/${b.slug}/domaines`} method="post" className="carte-pied">
              <input type="hidden" name="boutique_id" value={b.id} />
              <div className="champ bt-domaine-champ">
                <label htmlFor="hote" className="sr-only">Ajouter un domaine</label>
                <input id="hote" name="hote" required placeholder="www.maboutique.tn" aria-label="Le domaine à ajouter" />
              </div>
              <label className="opt"><input type="checkbox" name="principal" value="1" /> Principal</label>
              <button type="submit" className="btn btn-second"><Icone nom="plus" /> Ajouter un domaine</button>
            </form>
          </section>

          <section className="carte" aria-labelledby="t-notes" id="notes">
            <div className="carte-tete">
              <div>
                <h2 id="t-notes" className="carte-titre-icone"><Icone nom="note" /> Suivi</h2>
                <p>Ce que SkanEcom retient de ce client : appels, demandes, promesses. Visible de la seule console.</p>
              </div>
            </div>
            {retour("notes")}
            <form action={`/boutiques/${b.slug}/notes`} method="post" className="bt-note-neuve">
              <input type="hidden" name="boutique_id" value={b.id} />
              <input type="hidden" name="geste" value="ajouter" />
              <label className="sr-only" htmlFor="bt-note">Une note sur {b.nom}</label>
              <textarea id="bt-note" className="entree" name="texte" rows={2} maxLength={2000} required placeholder="Ex. Appelé le 12/10 : veut le retrait en magasin à Sousse." />
              <div className="bt-note-actions">
                <label className="bt-note-epingle"><input type="checkbox" name="epinglee" value="1" /> Épingler en tête</label>
                <span className="bt-note-rappel">
                  <label htmlFor="bt-note-rappel">Me le rappeler le</label>
                  <input id="bt-note-rappel" className="entree" type="date" name="rappel" min={aujourdhui} max={jourTunis(366)} aria-describedby="bt-note-rappel-aide" />
                </span>
                <button type="submit" className="btn btn-second btn-petit">Garder la note</button>
              </div>
              <p id="bt-note-rappel-aide" className="aide bt-note-rappel-aide">Le jour venu, la note remonte dans « À surveiller » jusqu&apos;à ce qu&apos;elle soit dite faite.</p>
            </form>
            {notes.length || (prospect && motAvant) ? (
              <ul className="bt-notes" role="list">
                {/* Ce qu'il a écrit avant d'être client : la demande laissée sur le site ne se perd plus à la création (alpha, console N128). */}
                {prospect && motAvant ? (
                  <li>
                    <p className="bt-note-texte">{motAvant}</p>
                    <div className="bt-note-meta">
                      <span className="ui-etat">Avant d&apos;être client</span>
                      <span>{SOURCES_PROSPECT[prospect.source] ?? "Prospect"} · {dateJournal(prospect.le)}</span>
                      <span className="bt-note-gestes"><Link className="btn-lien" href={`/prospects?${new URLSearchParams({ etape: "gagne", vu: prospect.id })}#p-${prospect.id}`}>Sa fiche de prospect</Link></span>
                    </div>
                  </li>
                ) : null}
                {notes.map((n) => (
                  <li key={n.id} data-epinglee={n.epinglee ? "" : undefined} data-rappel={echu(n) ? "" : undefined}>
                    <p className="bt-note-texte">{n.texte}</p>
                    <div className="bt-note-meta">
                      {n.epinglee ? <span className="ui-etat">Épinglée</span> : null}
                      {n.rappel ? (
                        n.rappel_fait_le ? <span className="ui-etat ui-etat-vert"><Icone nom="coche" taille={12} /> Rappel fait</span>
                        : n.rappel < aujourdhui ? <span className="ui-etat ui-etat-rouge"><Icone nom="cloche" taille={12} /> À rappeler depuis le {jourCourt(n.rappel)}</span>
                        : n.rappel === aujourdhui ? <span className="ui-etat ui-etat-ambre"><Icone nom="cloche" taille={12} /> À rappeler aujourd&apos;hui</span>
                        : <span className="ui-etat"><Icone nom="cloche" taille={12} /> Rappel le {jourCourt(n.rappel)}</span>
                      ) : null}
                      <span>{n.auteur ?? "—"} · {dateJournal(n.le)}</span>
                      <form action={`/boutiques/${b.slug}/notes`} method="post" className="bt-note-gestes">
                        <input type="hidden" name="note_id" value={n.id} />
                        {n.rappel && !n.rappel_fait_le ? <button type="submit" name="geste" value="rappel_fait" className="btn-lien">C&apos;est fait</button> : null}
                        <button type="submit" name="geste" value={n.epinglee ? "detacher" : "epingler"} className="btn-lien">{n.epinglee ? "Détacher" : "Épingler"}</button>
                        {n.vous || superAdmin ? <button type="submit" name="geste" value="supprimer" className="btn-lien" aria-label="Retirer cette note">Retirer</button> : null}
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="discret bt-notes-vide">Aucune note pour l&apos;instant.</p>}
          </section>

          <section className="carte" aria-labelledby="t-journal">
            <div className="carte-tete">
              <div>
                <h2 id="t-journal" className="carte-titre-icone"><Icone nom="journal" /> Journal</h2>
                <p>Chaque geste fait depuis la console, avec son auteur.</p>
              </div>
            </div>
            {f.journal.length === 0 ? (
              <p className="discret">Aucune action tracée.</p>
            ) : (
              <>
                <ol className="bt-journal" role="list">
                  {f.journal.map((j, i) => {
                    const d = detailComplet(j, { formules: nomsFormules, metiers: nomsMetiers, droits: nomsDroits });
                    const ou = lienJournal({ ...j, boutique: b });
                    return (
                      <li key={i}>
                        <p className="bt-journal-quoi"><b>{libelleAction(j.action)}</b>{d ? <span className="discret"> · {ou ? <Link href={ou}>{d}</Link> : d}</span> : null}</p>
                        <p className="bt-journal-qui">
                          {j.acteur ? (
                            <span className="bt-journal-acteur">
                              <span className="avatar" style={styleAvatar(j.acteur, { inlineSize: 20, blockSize: 20, fontSize: ".5rem" })} aria-hidden="true">{initiales(j.acteur_nom ?? j.acteur)}</span>
                              <span title={j.acteur}>{j.acteur_nom ?? j.acteur}</span>
                            </span>
                          ) : <span className="discret">—</span>}
                          <time className="tabular-nums discret" dateTime={j.at}>{dateJournal(j.at)}</time>
                        </p>
                      </li>
                    );
                  })}
                </ol>
                <p className="bt-journal-tout"><Link href={`/journal?boutique=${b.slug}`} className="btn-lien aide inline-flex items-center gap-1">Tout son journal <Icone nom="droite" taille={12} /></Link>
                  <Link href={`/etat?pour=${b.slug}&periode=7#t-chronologie`} className="btn-lien aide inline-flex items-center gap-1">Sa chronologie technique <Icone nom="droite" taille={12} /></Link></p>
              </>
            )}
          </section>

          <DepannageBoutique b={{ id: b.id, slug: b.slug }} pause={enPause} superAdmin={superAdmin} message={retour("depannage")} />

          <section className="carte" aria-labelledby="t-vie" id="vie">
            <div className="carte-tete">
              <div>
                <h2 id="t-vie" className="carte-titre-icone"><Icone nom="reglages" /> Cycle de vie</h2>
                <p>Renommer, partir de cette boutique pour une autre, la fermer à la fin du contrat.</p>
              </div>
            </div>
            {retour("vie")}
            <div className="bt-vie">
              <form action={`/boutiques/${b.slug}/renommer`} method="post" className="bt-vie-ligne">
                <input type="hidden" name="boutique_id" value={b.id} />
                <label htmlFor="bt-nom">Nom</label>
                <input id="bt-nom" className="entree" name="nom" defaultValue={b.nom} required minLength={2} maxLength={80} />
                <button type="submit" className="btn btn-second btn-petit">Renommer</button>
                <span className="aide">L&apos;adresse ({b.slug}) ne change pas : les liens déjà partagés marchent toujours.</span>
              </form>
              <form action={`/boutiques/${b.slug}/prefixe`} method="post" className="bt-vie-ligne">
                <input type="hidden" name="boutique_id" value={b.id} />
                <label htmlFor="bt-prefixe">Numéros</label>
                <input id="bt-prefixe" className="entree bt-prefixe" name="prefixe" defaultValue={prefixe} placeholder={prefixeDefaut}
                  maxLength={6} pattern="[A-Za-z0-9]{2,6}" title="De 2 à 6 lettres ou chiffres, sans espace ni accent." autoCapitalize="characters" spellCheck={false} aria-describedby="bt-prefixe-aide" />
                <button type="submit" className="btn btn-second btn-petit">Changer le préfixe</button>
                <span className="aide" id="bt-prefixe-aide">
                  Les commandes sont numérotées {prefixe || prefixeDefaut}-{new Date().getFullYear()}-00001. De 2 à 6 lettres ou chiffres, sans espace ni accent ; vide, les trois
                  premières lettres de l&apos;adresse ({prefixeDefaut}). Les commandes déjà passées gardent leur numéro.
                </span>
              </form>
              <div className="bt-vie-ligne">
                <span className="bt-vie-titre">Cloner</span>
                <Link href={`/nouvelle-boutique?modele=${b.slug}`} className="btn btn-second btn-petit"><Icone nom="copier" taille={14} /> Nouvelle boutique à partir de celle-ci</Link>
                <span className="aide">Son apparence, ses réglages, sa livraison, ses rayons. Ni ses images, ni son catalogue, ni ses clients.</span>
              </div>
              {b.statut !== "fermee" && !superAdmin ? (
                <p className="aide">La fermer, à la fin du contrat : un super-administrateur.</p>
              ) : b.statut !== "fermee" ? (
                <div className="bt-vie-ligne">
                  <span className="bt-vie-titre">Fermer</span>
                  <Link href={`/boutiques/${b.slug}/depart`} className="btn btn-second btn-petit"><Icone nom="sortie" taille={14} /> Fermer la boutique…</Link>
                  <span className="aide">
                    À la fin du contrat : ce qui est encore en cours, le mot au commerçant, ses données rendues, puis effacées à la date promise. Rien ne part avec ce bouton : la page
                    suivante explique, et demande.
                  </span>
                </div>
              ) : (
                <p className="aide">Fermée : sa vitrine n&apos;est plus servie. « Rouvrir la boutique », en haut, la rouvre. <Link href={`/boutiques/${b.slug}/depart`} className="btn-lien">Rendre et effacer ses données</Link></p>
              )}
            </div>
          </section>
        </div>

        <div className="pile">
          <section className="carte" aria-labelledby="t-formule" id="formule">
            <div className="carte-tete">
              <div>
                <h2 id="t-formule" className="carte-titre-icone"><Icone nom="billet" /> Formule</h2>
                <p>
                  {formule
                    ? <>{formule.nom}{droitsBoutique?.prix_boutique == null && formule.prix !== null ? <> · {formateMontant(formule.prix)} TND HT / mois</> : null} · {ouvertsBoutique} droit{ouvertsBoutique > 1 ? "s" : ""} sur {formules.droits.length}</>
                    : <>{SANS_FORMULE}{ecarts.retires ? "" : " : tout est ouvert"}</>}
                  {ecarts.ajoutes || ecarts.retires
                    ? <> · <b className="bt-ecarts">{[ecarts.ajoutes ? `${ecarts.ajoutes} ajouté${ecarts.ajoutes > 1 ? "s" : ""}` : null, ecarts.retires ? `${ecarts.retires} retiré${ecarts.retires > 1 ? "s" : ""}` : null].filter(Boolean).join(", ")}</b></>
                    : null}
                  {droitsBoutique?.prix_boutique != null ? <> · son prix : {sonPrix?.phrase}</> : null}
                </p>
              </div>
            </div>
            {/* Ce que le changement a coupé ou éteint, dit dans la carte, là où l'on vient de cliquer. */}
            {retour("formule")}
            {!superAdmin ? (
              <p className="carte-pied aide">Seul un super-administrateur change la formule. <Link href={`/boutiques/${b.slug}/droits`}>Le détail de ses droits</Link></p>
            ) : <form action={`/boutiques/${b.slug}/formule`} method="post" className="carte-pied bt-formule">
              <input type="hidden" name="boutique_id" value={b.id} />
              <label className="sr-only" htmlFor="bt-formule">Formule de {b.nom}</label>
              <Liste id="bt-formule" className="entree" key={codeFormule ?? "sur-mesure"} name="formule" defaultValue={codeFormule ?? ""}>
                <option value="">{SANS_FORMULE}</option>
                {formules.formules.map((x) => <option key={x.code} value={x.code}>{x.nom}{x.prix !== null ? ` · ${formateMontant(x.prix)} TND HT` : ""}</option>)}
              </Liste>
              <button type="submit" className="btn btn-second">Changer</button>
              <Link href={`/boutiques/${b.slug}/droits`} className="aide bt-formule-lien">Personnaliser ses droits et son prix</Link>
            </form>}
          </section>

          {envois && consommation ? (
            <section className="carte" aria-labelledby="t-envois" id="envois">
              <div className="carte-tete">
                <div>
                  <h2 id="t-envois" className="carte-titre-icone"><Icone nom="jauge" /> Envois du mois</h2>
                  <p>
                    E-mails et SMS de {nomMois(consommation.mois)}
                    {envois.depassement === "codes_par_email" ? " · au-delà, codes par e-mail" : ""}
                  </p>
                </div>
                <Link href={`/consommation#t-b-${b.slug}`} className="btn btn-fantome btn-petit">{superAdmin ? "Régler" : "Détail"}</Link>
              </div>
              <div className="carte-pied bt-envois">
                {CANAUX.map(({ cle, libelle }) => <Mesure key={cle} libelle={libelle} c={envois[cle]} d={consommation} />)}
              </div>
            </section>
          ) : null}

          <section className="carte" aria-labelledby="t-equipe">
            <div className="carte-tete">
              <div>
                <h2 id="t-equipe" className="carte-titre-icone"><Icone nom="equipe" /> Équipe</h2>
                <p>
                  {equipe.length === 0
                    ? "Personne n'entre encore dans son backoffice."
                    : `${actifs.length} ${actifs.length > 1 ? "personnes ont" : "personne a"} accès au backoffice${enAttente ? ` · ${enAttente} invitation${enAttente > 1 ? "s" : ""} en attente` : ""}`}
                </p>
              </div>
            </div>
            {actifs.length > 0 ? (
              // Qui, et avec quel rôle : des initiales empilées ne le disaient pas.
              <ul className="bt-membres" role="list">
                {actifs.slice(0, 4).map((m) => (
                  <li key={m.user_id}>
                    <span className="avatar" style={styleAvatar(m.email ?? "?", { inlineSize: 26, blockSize: 26, fontSize: ".5625rem" })} aria-hidden="true">
                      {initiales(m.email ?? "?")}
                    </span>
                    <span className="bt-membre-qui">{m.nom ?? m.email ?? m.telephone ?? "Sans adresse"}</span>
                    <span className="bt-membre-role">{m.en_attente ? "Invitation en attente" : LIBELLES_ROLE[m.role] ?? m.role}</span>
                  </li>
                ))}
                {actifs.length > 4 ? <li className="bt-membres-plus">et {actifs.length - 4} autre{actifs.length - 4 > 1 ? "s" : ""}</li> : null}
              </ul>
            ) : null}
            <div className="carte-pied">
              <Link href={`/boutiques/${b.slug}/equipe`} className="btn btn-second btn-bloc">
                {equipe.length === 0 ? "Inviter le propriétaire" : "Gérer l'équipe"}
              </Link>
            </div>
          </section>

          <section className="carte" aria-labelledby="t-catalogue">
            <div className="carte-tete">
              <div>
                <h2 id="t-catalogue" className="carte-titre-icone"><Icone nom="colis" /> Catalogue</h2>
              </div>
            </div>
            <dl className="liste-def tabular-nums">
              <div><dt>Produits</dt><dd>{f.compteurs.produits}</dd></div>
              <div><dt>Publiés</dt><dd>{f.compteurs.publies}</dd></div>
              <div><dt>Variantes</dt><dd>{f.compteurs.variantes}</dd></div>
              <div><dt>Rayons</dt><dd>{f.compteurs.categories}</dd></div>
            </dl>
            {sourcesDemo.length ? (
              <form action={`/boutiques/${b.slug}/remplir`} method="post" className="carte-corps pile">
                <input type="hidden" name="boutique_id" value={b.id} />
                <p className="aide">
                  Une démonstration vide ne montre rien. Prenez le catalogue d&apos;une autre : ses articles, leurs versions et leurs photos,
                  et son accueil, au nom de cette boutique. Tout se change ensuite, et se vide d&apos;un geste.
                </p>
                {sources.dit ? <p className="message message-attention"><span>{sources.dit}</span></p> : null}
                <label className="champ">
                  <span>Catalogue de</span>
                  <Liste name="source" className="entree" defaultValue={sources.dOffice} required>
                    <option value="" disabled>Choisir une démonstration…</option>
                    {sources.memes.length ? (
                      <optgroup label={`Même métier (${avantCliente?.metier?.nom ?? ""})`}>{sources.memes.map((d) => <option key={d.id} value={d.id}>{sourceDite(d)}</option>)}</optgroup>
                    ) : null}
                    {sources.autres.length ? (
                      <optgroup label={sources.memes.length ? "Un autre métier" : "Les autres démonstrations"}>{sources.autres.map((d) => <option key={d.id} value={d.id}>{sourceDite(d)}</option>)}</optgroup>
                    ) : null}
                  </Liste>
                </label>
                <button type="submit" className="btn btn-primaire btn-bloc"><Icone nom="colis" /> Remplir la démonstration</button>
              </form>
            ) : null}
            <div className="carte-pied">
              <Link href={`/boutiques/${b.slug}/import`} className="btn btn-second btn-bloc">
                <Icone nom="importer" /> Importer un catalogue
              </Link>
            </div>
            {vide && metiers.length ? (
              <details className="mt-appliquer">
                <summary className="btn btn-second btn-bloc"><Icone nom="modules" /> Partir du préréglage d&apos;un métier</summary>
                <form action={`/boutiques/${b.slug}/metier`} method="post" className="pile mt-4">
                  <input type="hidden" name="boutique_id" value={b.id} />
                  <p className="aide">Ses rayons, ses caractéristiques, sa palette et son gabarit, posés d&apos;un geste ; tout se change ensuite. Seulement sur une boutique vide.</p>
                  <ChoixMetier metiers={metiers} aucun={false} />
                  <button type="submit" className="btn btn-primaire">Poser le préréglage</button>
                </form>
              </details>
            ) : null}
          </section>

          <section className="carte" aria-labelledby="t-marque">
            <div className="carte-tete">
              <div>
                <h2 id="t-marque" className="carte-titre-icone"><Icone nom="marque" /> Marque</h2>
                <p>{f.theme ? `Gabarit ${(LIBELLES_THEME[f.theme.code] ?? f.theme.code).toLowerCase()} · version ${f.theme.version}` : "Aucun thème"}</p>
              </div>
            </div>
            <div className="carte-pied">
              <Link href={`/boutiques/${b.slug}/marque`} className="btn btn-second btn-bloc">Régler la marque</Link>
            </div>
          </section>

          <section className="carte" aria-labelledby="t-demonstration">
            <div className="carte-tete">
              <div>
                <h2 id="t-demonstration" className="carte-titre-icone"><Icone nom="apercu" /> {b.demonstration ? "Boutique de démonstration" : "Boutique cliente"}</h2>
                <p>
                  {b.demonstration
                    ? "Montrée aux prospects : ses commandes ne comptent pas dans la synthèse de la console ni dans « À surveiller », et elle n'a pas de client à facturer. Sa vitrine, elle, ne change pas."
                    : "Un vrai client : ses commandes comptent dans la synthèse, celles qui attendent passent dans « À surveiller »."}
                </p>
              </div>
            </div>
            {b.demonstration && superAdmin ? (
              (nbCommandes ?? 0) <= 20 ? (
                <form action={`/boutiques/${b.slug}/simuler`} method="post" className="carte-corps pl-simuler">
                  <input type="hidden" name="boutique_id" value={b.id} />
                  <p>
                    Son backoffice est {nbCommandes ? "presque vide" : "vide"}. Donnez-lui deux mois et demi de vie tirés de son catalogue :
                    des clients, des commandes à toutes les étapes (à confirmer, chez le livreur, livrées, refusées, annulées), des visites
                    et des paniers laissés. Son stock ne se vide pas. Aucun avis client n&apos;est inventé.
                  </p>
                  <button type="submit" className="btn btn-primaire btn-bloc" disabled={f.compteurs.publies === 0}>Simuler l&apos;activité</button>
                  {f.compteurs.publies === 0 ? <p className="champ-aide">Publiez d&apos;abord des produits : l&apos;activité se tire du catalogue.</p> : null}
                </form>
              ) : (
                <p className="carte-corps champ-aide">Activité en place : {nbCommandes} commande{(nbCommandes ?? 0) > 1 ? "s" : ""} dans son backoffice.</p>
              )
            ) : null}
            {avantCliente && (f.compteurs.produits > 0 || activiteDite(avantCliente)) ? (
              <div className="carte-corps dc-vider">
                {/* Remplie avec le mauvais catalogue : il fallait refaire une boutique et fermer celle-ci (alpha, console N113). */}
                <Confirmation id="vider-demonstration" declencheur={<><Icone nom="corbeille" taille={14} /> Vider la démonstration…</>}
                  titre={`Vider ${b.nom} ?`} texte="Rien ne se rattrape. Son équipe, sa marque, ses domaines et ses réglages restent."
                  action={`/boutiques/${b.slug}/vider`} champs={{ boutique_id: b.id }} bouton="Vider">
                  {activiteDite(avantCliente) ? (
                    <label className="opt confirmation-case"><input type="radio" name="quoi" value="activite" defaultChecked /> <span>Son activité seulement : {activiteDite(avantCliente)}</span></label>
                  ) : null}
                  {f.compteurs.produits > 0 ? (
                    <label className="opt confirmation-case"><input type="radio" name="quoi" value="tout" defaultChecked={!activiteDite(avantCliente)} /> <span>Tout : ses {f.compteurs.produits.toLocaleString("fr-FR")} articles, ses rayons, son accueil, et son activité</span></label>
                  ) : null}
                </Confirmation>
              </div>
            ) : null}
            {surLeSite !== null ? (
              <form action={`/boutiques/${b.slug}/site`} method="post" className="carte-corps pl-site">
                <input type="hidden" name="boutique_id" value={b.id} />
                <input type="hidden" name="sur_le_site" value={surLeSite ? "false" : "true"} />
                <p>
                  <b>Sur le site de SkanEcom : {surLeSite ? "oui" : "non"}.</b>{" "}
                  {surLeSite
                    ? b.statut === "active"
                      ? "Elle est l'un des modèles de la page publique, en aperçu vivant, avec « Ouvrir la démonstration »."
                      : "Elle y paraîtra dès qu'elle sera ouverte."
                    : "Mise sur le site, elle devient l'un des modèles de la page publique, en aperçu vivant. Seulement une démonstration au nom inventé, jamais celle d'une vraie marque : un visiteur la prend pour une cliente."}
                </p>
                {superAdmin ? (
                  <button type="submit" className="btn btn-second btn-petit">{surLeSite ? "La retirer du site" : "La montrer sur le site"}</button>
                ) : null}
              </form>
            ) : null}
            {superAdmin && b.demonstration ? (
              <div className="carte-pied dc-pied">
                <p className="champ-aide">Son activité reste récente toute seule : chaque jour, les dates de ses commandes, clients et visites avancent.</p>
                <DevientCliente boutiqueId={b.id} slug={b.slug} hote={f.domaines.find((d) => d.principal)?.hote ?? null} avant={avantCliente} sansFormule={codeFormule === null} />
              </div>
            ) : superAdmin ? (
              <form action={`/boutiques/${b.slug}/demonstration`} method="post" className="carte-pied">
                <input type="hidden" name="boutique_id" value={b.id} />
                <input type="hidden" name="demonstration" value="true" />
                <p className="champ-aide">Jamais pour une boutique qui vend vraiment : les dates de ses commandes avanceraient chaque jour, pour rester récentes.</p>
                <button type="submit" className="btn btn-second btn-bloc">C&apos;est une boutique de démonstration</button>
              </form>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
