import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { bilanLot } from "@/lib/gestion/tournee";
import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { Pagination } from "@/components/console/Pagination";
import { Icone } from "@/components/console/Icone";
import { AlertesCommandes } from "@/components/console/Veille";
import { RaccourciRecherche } from "@/components/console/Raccourcis";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { EXPEDIER, LIVRER, ecranFerme } from "@/lib/gestion/roles";
import { lieu } from "@/lib/commande";
import { formatePrix } from "@/lib/prix";
import {
  ETAPES,
  LIBELLES_RESULTAT,
  age,
  libelleStatut,
  lienAppel,
  telephoneLisible,
  type Etape,
  PEUT_CONFIRMER,
} from "@/lib/gestion/libelles";
import { SIGNES, type ProchainAppel } from "@/lib/gestion/prevenir";
import { ouPrendre, type ChoixLieu, type Prise } from "@/lib/gestion/lieux";
import { rappelEnvois, type EtatEnvois } from "@/lib/gestion/envois";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { jourArrivageCourt } from "@/lib/gestion/arrivages";
import { BarreLot } from "@/components/console/BarreLot";
import { dansLeLot, type AvantDePartir } from "@/lib/gestion/avant-de-partir";

export const metadata: Metadata = { title: "Commandes" };

/* ============================================================================
   LES COMMANDES — par étape du travail : à confirmer (la plus ancienne
   d'abord : c'est elle qu'on appelle), à préparer, expédiées, clôturées.

   Sur téléphone, chaque commande à confirmer a son bouton d'appel : on
   appelle depuis la liste, on note le résultat sur la fiche. Les etats
   disent ce qu'on doit savoir avant d'appeler : nouveau client, numéro
   vérifié par SMS (un compte e-mail, lui, ne l'a pas prouvé), refus passés,
   appels déjà tentés.
   ========================================================================== */

type Ligne = {
  numero: string;
  statut: string;
  cree_le: string;
  contact_nom: string;
  contact_telephone: string;
  mode_livraison: "domicile" | "retrait";
  ville: string | null;
  gouvernorat: string | null;
  total_millimes: number;
  /** Payée en ligne (Konnect, montant reçu) : le livreur n'encaisse rien (migration …_point_livreur). */
  payee_en_ligne?: boolean;
  /** Le client règle la boutique par chèque ou virement : le livreur n'encaisse rien non plus (…_paiement_a_echeance). */
  a_echeance?: boolean;
  /** Elle se payait à la remise, et il a déjà payé (…_il_a_deja_paye) ; reste_millimes : ce qui manque, si elle vaut plus depuis. */
  payee_avance?: boolean;
  reste_millimes?: number | null;
  origine: string;
  articles: number;
  premier_article: string | null;
  appels: number;
  dernier_appel: string | null;
  client: { nb_commandes: number; nb_refus: number; niveau_risque: string; compte: boolean } | null;
  /** Elle attend un arrivage (précommande) : la date prévue du dernier. */
  arrivage_prevu?: string | null;
  attend_pieces?: boolean;
  /** Qui s'en occupe (migration 125500) : son adresse, et si c'est moi. */
  pris_par?: string | null;
  a_moi?: boolean;
  transporteur?: string | null;
  /** D'où elle part et, à préparer, où prendre ses pièces ; null à un seul lieu (…_lieu_des_commandes). */
  lieu?: string | null;
  prises?: Prise[] | null;
  /** « 2 pièces à « Magasin Sfax » » : ce qui lui manque pour être prête ; null, tout est là. */
  attend?: string | null;
};

type Liste = {
  /** Les lieux de la boutique, avec ce que chacun a à cette étape ; null à un seul lieu. */
  lieux?: (ChoixLieu & { nombre: number })[] | null;
  etape: Etape;
  total: number;
  compteurs: Record<"a_confirmer" | "a_preparer" | "precommandes" | "expediees" | "cloturees", number> & { a_moi?: number };
  commandes: Ligne[];
};

const PAR_PAGE = 50;

/* Les gestes groupés (…_gestes_groupes.sql) : remettre au livreur, le point du livreur. */
const FORMULAIRE_LOT = "lot-commandes";

export default async function Commandes({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ etape?: string; q?: string; page?: string; fait?: string; n?: string; ignorees?: string; attendent?: string; partis?: string; recevoir?: string; colis?: string; erreur?: string; depuis?: string; moi?: string; livreur?: string; lieu?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  // Sans onglet demandé, chacun arrive sur son travail : la préparation et le magasin
  // sur « À préparer », la comptabilité sur toutes, les autres sur « À confirmer ».
  const parDefaut = boutique.role === "preparateur" || boutique.role === "vendeur" ? "a_preparer" : boutique.role === "comptable" ? "toutes" : "a_confirmer";
  const etape = ETAPES.find((e) => e.cle === (recherche.etape ?? parDefaut)) ?? ETAPES[0];
  const q = (recherche.q ?? "").trim().slice(0, 60);
  // « À moi » : les commandes dont je m'occupe (la répartition dans l'équipe).
  const moi = recherche.moi === "1";
  const page = Math.max(1, Number.parseInt(recherche.page ?? "1", 10) || 1);
  const ici = /^[0-9a-f-]{36}$/.test(recherche.lieu ?? "") ? recherche.lieu! : null;

  const sb = await clientSession();
  const nomDe = await nomsEquipe(boutique.boutique_id);
  // Un site vitrine qui ne vend pas (aucune commande) : son travail, ce sont les demandes de
  // contact — c'est là qu'il arrive (revue de Luna, doc. 6). Une commande saisie ramène ici.
  if (!recherche.etape && !q) {
    const { data: dem } = await sb.rpc("gestion_demandes_etat", { p_boutique_id: boutique.boutique_id });
    const d = dem as { actif: boolean; site_vitrine: boolean; total: number } | null;
    if (d?.site_vitrine && (d.actif || d.total)) {
      const { count } = await sb.from("commandes").select("id", { count: "exact", head: true }).eq("boutique_id", boutique.boutique_id);
      if ((count ?? 0) === 0) redirect(`/gestion/${slug}/demandes`);
    }
  }
  const { data, error } = await sb.rpc("gestion_liste_commandes", {
    p_boutique_id: boutique.boutique_id,
    p_etape: etape.cle,
    p_recherche: q || null,
    p_limite: PAR_PAGE,
    p_decalage: (page - 1) * PAR_PAGE,
    p_moi: moi,
    p_lieu: ici,
  });
  if (error) throw new Error(`Commandes illisibles : ${error.message}`);
  const listeBrute = data as Liste;
  // Le point du livreur se fait livreur par livreur : les colis en route se filtrent par transporteur (sur la page lue).
  const livreurs = [...new Set(listeBrute.commandes.map((c) => (c.transporteur ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const livreur = etape.cle === "expediees" && livreurs.includes(recherche.livreur ?? "") ? recherche.livreur! : null;
  const liste: Liste = livreur ? { ...listeBrute, commandes: listeBrute.commandes.filter((c) => (c.transporteur ?? "").trim() === livreur) } : listeBrute;
  // Un client appelle pour une commande déjà partie : rien dans l'onglet ouvert,
  // la recherche passe à toutes les commandes (et le dit).
  if (q && liste.total === 0 && etape.cle !== "toutes") {
    redirect(`/gestion/${slug}?etape=toutes&q=${encodeURIComponent(q)}&depuis=${etape.cle}${ici ? `&lieu=${ici}` : ""}`);
  }
  const depuis = q && etape.cle === "toutes" ? ETAPES.find((e) => e.cle === recherche.depuis && e.cle !== "toutes") : undefined;
  // Un compte e-mail n'a pas prouvé son numéro : seul un compte SMS confirmé est « vérifié ».
  const { data: verifiees } = liste.commandes.some((c) => c.client?.compte)
    ? await sb.rpc("gestion_numeros_verifies", {
        p_boutique_id: boutique.boutique_id,
        p_commandes: liste.commandes.filter((c) => c.client?.compte).map((c) => c.numero),
      })
    : { data: [] };
  const numeroVerifie = new Set((verifiees as string[] | null) ?? []);
  // Un échange, un colis dit non reçu, un client à prévenir, une facture à remettre : la ligne le dit (…_factures_dites).
  const { data: lusSignes } = liste.commandes.length
    ? await sb.rpc("gestion_signes", { p_boutique_id: boutique.boutique_id, p_numeros: liste.commandes.map((c) => c.numero) })
    : { data: null };
  const signes = (lusSignes ?? {}) as Record<string, string[]>;
  // Qui appeler maintenant : la plus ancienne, sauf celles qu'on vient d'essayer (…_prochain_appel).
  const { data: lueProchaine } = PEUT_CONFIRMER.includes(boutique.role) && etape.cle === "a_confirmer" && !q && liste.commandes.length > 1
    ? await sb.rpc("gestion_prochain_appel", { p_boutique_id: boutique.boutique_id })
    : { data: null };
  const aAppeler = lueProchaine as ProchainAppel | null;
  const maintenant = new Date();
  const pages = Math.max(1, Math.ceil(liste.total / PAR_PAGE));
  // Les bordereaux ne servent qu'aux colis livrés : pas aux commandes à retirer.
  const aExpedier = liste.total <= liste.commandes.length
    ? liste.commandes.filter((c) => c.mode_livraison !== "retrait").length
    : liste.compteurs.a_preparer;
  // La tournée : ce que le livreur peut prendre maintenant. Un colis à qui il manque une pièce n'en est pas.
  const aLivrer = liste.commandes.filter((c) => c.mode_livraison !== "retrait" && !c.attend).length;
  // Le geste groupé de cette étape, si le rôle le permet.
  const geste = etape.cle === "a_preparer" && EXPEDIER.includes(boutique.role) ? "expedier"
    : etape.cle === "expediees" && LIVRER.includes(boutique.role) ? "livrer" : null;
  const imprime = ecranFerme(boutique, `/gestion/${slug}/bordereaux`) === null;
  const statutLot = geste === "expedier" ? "confirmee" : "expediee";
  // Les appels (le bouton, l'ordre d'appel, les alertes) : pour qui confirme.
  const appelle = PEUT_CONFIRMER.includes(boutique.role);
  // Remettre au livreur : le transporteur habituel déjà écrit, comme sur la fiche (sinon les colis partaient sans).
  const { data: transporteurRegle } = geste === "expedier"
    ? await sb.from("reglages").select("valeur").eq("boutique_id", boutique.boutique_id).eq("cle", "livraison.transporteur").maybeSingle()
    : { data: null };
  const { data: tu } = geste === "expedier"
    ? await sb.from("commandes").select("transporteur").eq("boutique_id", boutique.boutique_id).not("transporteur", "is", null)
        .order("expediee_at", { ascending: false }).limit(300)
    : { data: null };
  // Ce que les clients de ces colis ont écrit, et que personne n'a lu : la barre le dit avant qu'ils partent (clients N072).
  const { data: ap } = geste === "expedier" && liste.commandes.length
    ? await sb.rpc("gestion_avant_de_partir", { p_boutique_id: boutique.boutique_id, p_numeros: liste.commandes.map((c) => c.numero) })
    : { data: null };
  const avantDePartir = dansLeLot((ap ?? []) as AvantDePartir[], maintenant);
  const transporteurHabituel = typeof transporteurRegle?.valeur === "string" ? transporteurRegle.valeur : "";
  const transporteursConnus = [...new Set([transporteurHabituel, ...((tu ?? []) as { transporteur: string | null }[]).map((t) => (t.transporteur ?? "").trim())].filter(Boolean))].slice(0, 12);
  // Entre magasins : ce que ce lieu doit envoyer à un autre, et ce qui arrive (…_envois_entre_magasins).
  const { data: ev } = etape.cle === "a_preparer" && boutique.plusieurs_lieux && imprime
    ? await sb.rpc("gestion_envois_etat", { p_boutique_id: boutique.boutique_id, p_lieu: ici })
    : { data: null };
  const envois = rappelEnvois(ev as EtatEnvois | null);
  const bilan = bilanLot(recherche);
  const remis = recherche.fait === "lot-expedier" ? (recherche.colis ?? "").split(",").filter((x) => /^[A-Z0-9-]{3,40}$/.test(x)) : [];
  const lien = (e: string, p = 1, m = moi, l = ici) => `/gestion/${slug}?etape=${e}${q ? `&q=${encodeURIComponent(q)}` : ""}${p > 1 ? `&page=${p}` : ""}${m ? "&moi=1" : ""}${l ? `&lieu=${l}` : ""}`;
  const lienLivreur = (l: string | null) => `${lien(etape.cle)}${l ? `&livreur=${encodeURIComponent(l)}` : ""}`;

  return (
    <>
      <EnTetePage
        titre="Commandes"
        description={etape.cle === "a_confirmer" ? (appelle ? "La plus ancienne en haut. Celles qu'on vient d'essayer attendent leur tour." : "La plus ancienne en haut. L'équipe des appels les confirme.")
          : etape.cle === "precommandes" ? "Des pièces sont à recevoir. À la réception (Catalogue → Arrivages), elles sont servies dans l'ordre et passent « À préparer »." : undefined}
        actions={
          <>
            <form role="search" method="get" action={`/gestion/${slug}`} className="bo-recherche">
              <input type="hidden" name="etape" value={etape.cle} />
              <label htmlFor="q" className="sr-only">Chercher une commande</label>
              <span className="bo-recherche-champ">
                <Icone nom="recherche" />
                <input id="q" name="q" type="search" className="entree" defaultValue={q} placeholder="N°, nom ou téléphone" autoComplete="off" />
                <kbd className="bo-recherche-touche" aria-hidden="true">/</kbd>
              </span>
              <RaccourciRecherche cible="q" />
              <button type="submit" className="btn btn-second">Chercher</button>
            </form>
            {etape.cle === "a_confirmer" && appelle ? <AlertesCommandes /> : null}
            {PEUT_SAISIR.includes(boutique.role) ? (
              <Link href={`/gestion/${slug}/commandes/nouvelle`} className="btn btn-second">
                <Icone nom="plus" /> Saisir une commande
              </Link>
            ) : null}
            {etape.cle === "a_preparer" && aExpedier > 0 && imprime ? (
              <Link href={`/gestion/${slug}/bordereaux?etape=a_preparer${ici ? `&lieu=${ici}` : ""}`} className="btn btn-primaire">
                <Icone nom="fichier" /> Bordereaux ({aExpedier})
              </Link>
            ) : null}
            {etape.cle === "a_preparer" && aExpedier > 1 && imprime ? (
              <Link href={`/gestion/${slug}/bordereaux?etape=a_preparer&vue=liste${ici ? `&lieu=${ici}` : ""}`} className="btn btn-second">
                <Icone nom="liste" /> Liste de préparation
              </Link>
            ) : null}
            {/* La tournée part en message : avant de remettre les colis, ou une fois qu'ils sont en route. */}
            {(etape.cle === "a_preparer" || etape.cle === "expediees") && aLivrer > 0 && imprime ? (
              <Link href={`/gestion/${slug}/bordereaux?etape=${etape.cle}&vue=tournee${ici ? `&lieu=${ici}` : ""}${livreur ? `&livreur=${encodeURIComponent(livreur)}` : ""}`} className="btn btn-second">
                <Icone nom="message" /> Envoyer la tournée
              </Link>
            ) : null}
          </>
        }
      />

      <nav className="onglets bo-etapes" aria-label="Étapes des commandes">
        {ETAPES.filter((e) => e.cle !== "precommandes" || liste.compteurs.precommandes > 0 || etape.cle === "precommandes").map((e) => (
          <Link key={e.cle} href={lien(e.cle)} aria-current={e.cle === etape.cle ? "page" : undefined}>
            {e.libelle}
            {e.cle !== "toutes" ? <span className="compte-onglet">{liste.compteurs[e.cle]}</span> : null}
          </Link>
        ))}
      </nav>
      {/* Plusieurs dans l'équipe : « À moi » ne garde que les commandes dont je m'occupe. */}
      {(liste.compteurs.a_moi ?? 0) > 0 || moi ? (
        <p className="bo-filtre-moi">
          <Link href={lien(etape.cle, 1, !moi)} className="ui-puce" aria-pressed={moi}>
            <Icone nom="personne" taille={14} /> À moi <span className="compte-onglet">{liste.compteurs.a_moi ?? 0}</span>
          </Link>
          {moi ? <span className="discret">Seulement les commandes dont vous vous occupez.</span> : null}
        </p>
      ) : null}

      {liste.lieux?.length ? (
        <nav className="bo-filtre-moi" aria-label="Par lieu">
          <Link href={lien(etape.cle, 1, moi, null)} className="ui-puce" aria-pressed={!ici}>Tous les lieux</Link>
          {liste.lieux.map((l) => (
            <Link key={l.id} href={lien(etape.cle, 1, moi, l.id)} className="ui-puce" aria-pressed={ici === l.id}>
              <Icone nom="lieu" taille={14} /> {l.nom} <span className="compte-onglet">{l.nombre}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      {etape.cle === "expediees" && livreurs.length > 1 ? (
        <nav className="bo-filtre-moi" aria-label="Par livreur">
          <Link href={lienLivreur(null)} className="ui-puce" aria-pressed={!livreur}>Tous</Link>
          {livreurs.map((l) => (
            <Link key={l} href={lienLivreur(l)} className="ui-puce" aria-pressed={livreur === l}>
              <Icone nom="camion" taille={14} /> {l} <span className="compte-onglet">{listeBrute.commandes.filter((c) => (c.transporteur ?? "").trim() === l).length}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      {envois.length ? (
        <p className="message bo-message bo-envois">
          <span>{envois.map((x) => x.texte).join(" · ")}. <Link href={`/gestion/${slug}/stock/envois${ici ? `?lieu=${ici}` : ""}`}>Ouvrir « Entre magasins »</Link></span>
        </p>
      ) : null}
      {bilan ? (
        <p className="message message-succes bo-message" role="status">
          {bilan}
          {remis.length && imprime ? <>{" "}<Link href={`/gestion/${slug}/bordereaux?${new URLSearchParams([...remis.map((x) => ["n", x]), ["vue", "tournee"]])}`}>Envoyer la tournée au livreur</Link></> : null}
        </p>
      ) : null}
      {recherche.erreur ? <p className="message message-erreur bo-message" role="alert">{recherche.erreur}</p> : null}
      {geste ? (
        <form id={FORMULAIRE_LOT} method="post" action={`/gestion/${slug}/commandes/lot`} hidden>
          <input type="hidden" name="geste" value={geste} />
        </form>
      ) : null}

      {q ? (
        <p className="bo-resultat" role="status">
          {liste.total === 0
            ? `Aucune commande pour « ${q} »${depuis ? ", toutes étapes confondues" : ""}`
            : depuis
              ? `Rien dans « ${depuis.libelle} » : ${liste.total} commande${liste.total > 1 ? "s" : ""} pour « ${q} », toutes étapes confondues`
              : `${liste.total} commande${liste.total > 1 ? "s" : ""} pour « ${q} »`}
          <Link href={lien(etape.cle).replace(/&q=[^&]*/, "")} className="btn btn-fantome btn-petit"><Icone nom="croix" taille={14} /> Effacer</Link>
        </p>
      ) : null}

      {liste.commandes.length === 0 ? (
        <div className="vide bo-vide">
          <span className="vide-icone"><Icone nom={q ? "recherche" : "commandes"} taille={20} /></span>
          <strong>{q ? "Aucun résultat" : "Rien ici"}</strong>
          <p>{q ? (etape.cle === "toutes" ? `Aucune commande ne correspond à « ${q} » : ni ce nom, ni ce numéro.` : `Aucune commande « ${etape.libelle.toLowerCase()} » ne correspond à « ${q} ».`) : etape.vide}</p>
        </div>
      ) : (
        <ul className="bo-liste" role="list">
          {liste.commandes.map((c) => {
            const aConfirmer = c.statut === "recue" || c.statut === "a_arbitrer";
            const premier = aAppeler?.numero === c.numero && !aAppeler.pas_avant;
            return (
              <li key={c.numero} className="bo-ligne" data-statut={c.statut}>
                {geste && c.statut === statutLot && c.mode_livraison === "domicile" && !c.attend ? (
                  <label className="bo-coche">
                    <input type="checkbox" form={FORMULAIRE_LOT} name="n" value={c.numero} data-encaisser={c.payee_en_ligne || c.a_echeance ? 0 : c.total_millimes}
                           aria-label={`${geste === "expedier" ? "Remettre au livreur" : "Livrée"} : ${c.numero}, ${c.contact_nom}`} />
                  </label>
                ) : null}
                <Link href={`/gestion/${slug}/commandes/${c.numero}`} className="bo-ligne-lien">
                  <span className="bo-ligne-id">
                    <span className="bo-numero">{c.numero}</span>
                    <span className="bo-age" title={c.cree_le}><Icone nom="horloge" taille={13} /> {age(c.cree_le, maintenant)}</span>
                    {premier ? <span className="bo-premier">À appeler en premier</span> : null}
                  </span>
                  <span className="bo-ligne-client">
                    <span className="avatar" style={styleAvatar(c.contact_nom)} aria-hidden="true">{initiales(c.contact_nom)}</span>
                    <span className="bo-ligne-client-texte">
                      <strong>{c.contact_nom}</strong>
                      <span className="bo-ligne-coord">
                        {c.contact_telephone ? <span>{telephoneLisible(c.contact_telephone)}</span> : null}
                        <span className="bo-ligne-lieu">
                          <Icone nom={c.mode_livraison === "retrait" ? "boutique" : "lieu"} taille={12} />
                          {c.mode_livraison === "retrait" ? "retrait en magasin" : lieu(c.ville, c.gouvernorat)}
                        </span>
                      </span>
                    </span>
                  </span>
                  <span className="bo-ligne-articles">
                    {c.articles} article{c.articles > 1 ? "s" : ""}
                    {c.premier_article ? <span> · {c.premier_article}</span> : null}
                  </span>
                  <span className="bo-badges ui-etats">
                    {c.attend_pieces ? (
                      <span className="ui-etat ui-etat-bleu"><Icone nom="calendrier" taille={12} /> {c.arrivage_prevu ? <>Attend l&apos;arrivage · {jourArrivageCourt(c.arrivage_prevu)}</> : "Attend des pièces"}</span>
                    ) : null}
                    {c.mode_livraison === "retrait" ? <span className="ui-etat ui-etat-violet"><Icone nom="boutique" taille={12} /> À retirer</span> : null}
                    {/* Où prendre les pièces ; d'où elle part, aux autres étapes. */}
                    {c.attend ? <span className="ui-etat ui-etat-ambre"><Icone nom="camion" taille={12} /> Attend {c.attend.replace(/« | »/g, "")}</span> : null}
                    {c.lieu ? <span className={!c.attend && c.prises && c.prises.length > 1 ? "ui-etat ui-etat-ambre" : "ui-etat"}><Icone nom="lieu" taille={12} /> {c.attend ? c.lieu : (ouPrendre(c.prises) ?? c.lieu)}</span> : null}
                    {/* Le livreur n'encaisse rien pour elle : la liste le dit, la barre du point ne la compte pas. */}
                    {c.payee_en_ligne ? <span className="ui-etat ui-etat-vert"><Icone nom="coche" taille={12} /> Payée en ligne</span> : null}
                    {c.payee_avance ? (c.reste_millimes ? <span className="ui-etat ui-etat-ambre"><Icone nom="billet" taille={12} /> Reste {formatePrix(c.reste_millimes)} à payer</span> : <span className="ui-etat ui-etat-vert"><Icone nom="coche" taille={12} /> Payée d&apos;avance</span>)
                      : c.a_echeance ? <span className="ui-etat"><Icone nom="billet" taille={12} /> Se règle à échéance</span> : null}
                    {c.statut === "expediee" && c.transporteur ? <span className="ui-etat"><Icone nom="camion" taille={12} /> {c.transporteur}</span> : null}
                    {c.a_moi ? <span className="ui-etat ui-etat-violet"><Icone nom="personne" taille={12} /> À moi</span>
                      : c.pris_par ? <span className="ui-etat"><Icone nom="personne" taille={12} /> {nomDe(c.pris_par).split("@")[0]}</span> : null}
                    {(signes[c.numero] ?? []).map((x) => SIGNES[x] ? <span key={x} className={SIGNES[x].classe}><Icone nom={SIGNES[x].icone} taille={12} /> {SIGNES[x].texte}</span> : null)}
                    {signes[c.numero]?.includes("echange") ? null
                      : c.origine === "manuelle" ? <span className="ui-etat"><Icone nom="crayon" taille={12} /> Saisie par l&apos;équipe</span> : null}
                    {c.client?.compte ? (
                      numeroVerifie.has(c.numero)
                        ? <span className="ui-etat ui-etat-vert"><Icone nom="bouclier" taille={12} /> Numéro vérifié</span>
                        : <span className="ui-etat">Numéro non vérifié</span>
                    ) : null}
                    {c.client && c.client.nb_commandes <= 1 ? <span className="ui-etat ui-etat-bleu">Nouveau client</span> : null}
                    {c.client && c.client.nb_commandes > 1 ? <span className="ui-etat">{c.client.nb_commandes} commandes</span> : null}
                    {c.client && c.client.nb_refus > 0 ? <span className="ui-etat ui-etat-rouge">{c.client.nb_refus} refus</span> : null}
                    {c.client && c.client.niveau_risque !== "normal" ? (
                      // Comme sur sa fiche : surveillé en ambre (prudence), bloqué en rouge.
                      c.client.niveau_risque === "bloque"
                        ? <span className="ui-etat ui-etat-rouge">Bloqué</span>
                        : <span className="ui-etat ui-etat-ambre"><Icone nom="alerte" taille={12} /> Surveillé</span>
                    ) : null}
                    {aConfirmer && c.appels > 0 ? (
                      <span className="ui-etat ui-etat-ambre">
                        Appelé {c.appels}×{c.dernier_appel ? ` · ${(LIBELLES_RESULTAT[c.dernier_appel] ?? c.dernier_appel).toLowerCase()}` : ""}
                      </span>
                    ) : null}
                  </span>
                  <span className="bo-ligne-fin">
                    <span className={`bo-statut bo-statut-${c.statut}`}>{libelleStatut(c.statut, c.mode_livraison)}</span>
                    <span className="bo-ligne-total"><Prix millimes={c.total_millimes} /></span>
                  </span>
                </Link>
                {aConfirmer && appelle ? (
                  <a className="bo-appel" href={lienAppel(c.contact_telephone)} aria-label={`Appeler ${c.contact_nom} au ${telephoneLisible(c.contact_telephone)}`}>
                    <Icone nom="telephone" taille={18} />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {geste && liste.commandes.length ? <BarreLot formulaire={FORMULAIRE_LOT} geste={geste} transporteur={transporteurHabituel} connus={transporteursConnus} avant={avantDePartir} /> : null}

      <Pagination page={page} pages={pages} total={liste.total} parPage={PAR_PAGE} lien={(n) => lien(etape.cle, n)} unite={["commande", "commandes"]} />
    </>
  );
}
