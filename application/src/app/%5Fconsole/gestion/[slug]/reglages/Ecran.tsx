import { Fragment } from "react";
import Link from "next/link";
import { lienModule, phraseModule, type ModuleAFinir } from "@/lib/gestion/modules";
import { headers } from "next/headers";
import { EnTetePage } from "@/components/console/Coquille";
import { Confirmation } from "@/components/console/Confirmation";
import { ChampsAnnonce } from "@/components/console/ChampsAnnonce";
import { ExportEntier } from "@/components/console/ExportEntier";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { formateMontant } from "@/lib/prix";
import { quand, telephoneLisible } from "@/lib/gestion/libelles";
import { compteSms, type SmsDuMois } from "@/lib/gestion/sms";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { lieuxDe } from "@/lib/gestion/stock";
import { DIRECTION } from "@/lib/gestion/tableau";
import { SMS_BRANCHES } from "@/lib/connexion";
import { TRANSPORTEURS, type CodeTransporteur } from "@/lib/transporteurs";
import { kilos, kilosChamp, libelleTranche, montantChamp, sansDelai, type EtatReglages, type Reglage } from "@/lib/gestion/reglages";
import { GROUPES, groupeDe, type Groupe } from "@/lib/gestion/reglages-ecrans";
import { journalDuGroupe, phrasesDuJournal, signatureDuJournal, vueJournal, VUES_JOURNAL, type LigneDuJournal, type PageDuJournal } from "@/lib/gestion/journal";
import { CHAMPS_LEGAUX } from "@/lib/legal";
import { lisDelai } from "@/lib/delais";
import { jourLisible, jourTunis, lisFermetures, periodeClaire, prochainesFetes, type Fermeture } from "@/lib/jours";
import { autresHoraires, etatDe, fermeturesSansHoraires, horairesDuJour, ouSontLesHoraires, periodeDe, prochainRamadan, type AutreHoraire, type PeriodeHoraires } from "@/lib/horaires";
import { EXPORTS } from "@/lib/gestion/export";
import { typographie } from "@/lib/typographie";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { fermeesDites } from "@/lib/console/formules";
import { adresseVitrine } from "@/lib/console/libelles";
import { descriptionBoutique, titreBoutique } from "@/lib/seo";
import { etatCompte } from "@/lib/search-console";
import { Liste } from "@/components/console/Liste";
import { nomsEquipe } from "@/lib/gestion/noms";
import { t } from "@/lib/i18n";
import { TAUX_TVA, TVA_A_DIRE, etatTva, libelleTva } from "@/lib/tva";

/* ============================================================================
   LES RÉGLAGES DE LA BOUTIQUE — « quand t'as un doute, fais les deux et
   mets-le en réglage ». Chaque alternative est posée côte à côte, avec ce
   qu'elle change pour la boutique ; une section s'enregistre d'un coup.

   L'accueil des réglages : une tuile par thème, ce qui est réglé aujourd'hui
   en une ligne, et ce qui manque avant d'ouvrir. Chaque thème a sa page, la
   liste des thèmes à gauche sur ordinateur (lib/gestion/reglages-ecrans.ts).

   Toute l'équipe lit ; propriétaire et administrateur changent. Chaque
   changement passe au journal.
   ========================================================================== */

type Retour = { ok?: string; erreur?: string } | null;

export type MessagesReglages = {
  ok?: string; erreur?: string; dans?: string;
  /** Le journal : ce qu'on y lit (tout, les réglages, SkanEcom), et la suite, à partir de cette ligne. */
  vue?: string; avant?: string;
};

/** Le message de l'enregistrement d'une carte, sous son titre. */
function MessageRetour({ retour }: { retour?: Retour }) {
  if (retour?.ok) return <p className="message message-succes rg-retour" role="status">{retour.ok}</p>;
  if (retour?.erreur) return <p className="message message-erreur rg-retour" role="alert">{retour.erreur}</p>;
  return null;
}

function Section({ id, titre, description, etat, retour, children }: {
  id: string; titre: string; description: React.ReactNode;
  /** Une pastille après le titre (« Appliquées », « Non appliqué »). */
  etat?: React.ReactNode;
  /** Le message de l'enregistrement de cette section, sous son titre. */
  retour?: Retour;
  children: React.ReactNode;
}) {
  return (
    <section className="carte rg-section" aria-labelledby={`t-${id}`}>
      <div className="carte-tete">
        <div>
          <h2 id={`t-${id}`} className="rg-section-titre">{titre}{etat}</h2>
          <p>{typeof description === "string" ? typographie(description) : description}</p>
        </div>
      </div>
      <MessageRetour retour={retour} />
      {children}
    </section>
  );
}

/** Deux (ou plus) possibilités côte à côte, en cartes. */
function Alternative({ nom, valeur, options, legende, obligatoire }: {
  nom: string; valeur: string; legende: string;
  /** Rien de coché au départ : il faut choisir pour enregistrer. */
  obligatoire?: boolean;
  options: { valeur: string; titre: string; aide: string; conseil?: string }[];
}) {
  // Deux options côte à côte ; au-delà, l'une sous l'autre (lisibles sur téléphone comme dans une demi-colonne).
  return (
    <fieldset className={options.length > 2 ? "choix rg-alternative" : "choix choix-2 rg-alternative"}>
      <legend>{legende}</legend>
      {options.map((o) => (
        <label key={o.valeur} className="choix-carte">
          <input type="radio" name={nom} value={o.valeur} defaultChecked={valeur === o.valeur} required={obligatoire} />
          <span>
            <b>{o.titre}{o.conseil ? <span className="rg-conseil">{o.conseil}</span> : null}</b>
            <span className="aide">{typographie(o.aide)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Un réglage qui s'allume ou se coupe : son nom, ce qu'il fait, l'interrupteur
 *  à droite. `champ.<cle>` dit au serveur que la case était là (décochée = non). */
function Interrupteur({ cle, valeur, titre, aide, ferme, children }: {
  cle: string; valeur: boolean; titre: string; aide: string;
  /** Hors formule : le nom de la formule qui l'ouvre (« » si aucune). */
  ferme?: string;
  children?: React.ReactNode;
}) {
  if (ferme !== undefined) return <Verrou titre={titre} aide={aide} formule={ferme} />;
  return (
    <li className="rg-inter">
      <label className="rg-inter-rang">
        <input type="hidden" name={`champ.${cle}`} value="1" />
        <span className="rg-inter-texte"><b>{titre}</b><span className="aide">{typographie(aide)}</span></span>
        <span className="rg-bascule">
          <input type="checkbox" name={cle} value="1" defaultChecked={valeur} />
          <span className="rg-piste" aria-hidden="true" />
        </span>
      </label>
      {children}
    </li>
  );
}

/** Des réglages rares, repliés : leur nom, et où ils en sont aujourd'hui. Fermé, ils partent avec le formulaire. */
function Pli({ titre, etat, children }: { titre: React.ReactNode; etat: string; children: React.ReactNode }) {
  return (
    <details className="rg-rare">
      <summary><span><b>{titre}</b> <span className="aide">{etat}</span></span><Icone nom="bas" taille={16} /></summary>
      <div className="pile rg-corps">{children}</div>
    </details>
  );
}

/** Une fonction que la formule de la boutique n'ouvre pas : rien à poster,
 *  la formule qui l'ouvre, et à qui la demander. */
function Verrou({ titre, aide, formule, element = "li" }: { titre: string; aide: string; formule: string; element?: "li" | "div" }) {
  const Balise = element;
  return (
    <Balise className="rg-inter rg-verrou">
      <div className="rg-inter-rang">
        <span className="rg-inter-texte">
          <b>{titre} <span className="ui-etat rg-verrou-etat"><Icone nom="cle" taille={12} /> {formule ? `Formule ${formule}` : "Fermé"}</span></b>
          <span className="aide">{typographie(aide)}</span>
          <span className="aide rg-verrou-aide">
            {formule ? `Vient avec la formule ${formule} : demandez-la à SkanEcom.` : "SkanEcom ne l'a pas ouvert à votre boutique : demandez-le dans Assistance."}
          </span>
        </span>
        <span className="rg-bascule" aria-hidden="true">
          <input type="checkbox" disabled tabIndex={-1} />
          <span className="rg-piste" />
        </span>
      </div>
    </Balise>
  );
}

/** Le pied d'une carte : son bouton, et ce que l'enregistrement a donné juste
 *  à côté — là où l'on vient de cliquer, pas en haut de la carte. */
function Pied({ modifie, retour, texte = "Enregistrer", repos = "La vitrine en tient compte aussitôt." }: { modifie: boolean; retour?: Retour; texte?: string; repos?: string }) {
  if (!modifie) return retour?.erreur ? <MessageRetour retour={retour} /> : null;
  return (
    <div className="carte-pied" data-retour={retour?.ok ? "ok" : retour?.erreur ? "erreur" : undefined}>
      {retour?.ok ? <span className="rg-pied-retour rg-pied-ok" role="status"><Icone nom="succes" taille={15} /> {retour.ok}</span>
        : retour?.erreur ? <span className="rg-pied-retour rg-pied-erreur" role="alert"><Icone nom="alerte" taille={15} /> {retour.erreur}</span>
        : <span className="aide rg-pied-repos">{repos}</span>}
      {/* Une modification attend (le formulaire porte data-modifie) : le pied le dit, collé en bas de l'écran — à la
          place du « Réglages enregistrés » d'avant, qui ne parle plus de ce qu'on voit (alpha, 23/12). */}
      <span className="rg-pied-attente"><Icone nom="alerte" taille={15} /> Pas encore enregistré</span>
      <button className="btn btn-primaire">{texte}</button>
    </div>
  );
}

/** Le journal d'une page (ses seuls changements), ou tout entier. */
function Journal({ nomDe, lignes, titre, entete, pied, lienTout, vide, max, noms, maintenant }: {
  /** Le nom que chacun s'est donné (Mon compte), à la place de son adresse. */
  nomDe: (qui: string | null) => string | null;
  lignes: LigneDuJournal[]; titre: string; entete?: React.ReactNode; pied?: React.ReactNode; lienTout?: string; vide: string; max?: number;
  noms: Parameters<typeof phrasesDuJournal>[1]; maintenant: Date;
}) {
  const vues = max ? lignes.slice(0, max) : lignes;
  return (
    <section className="carte rg-journal" aria-labelledby="t-journal">
      <div className="rg-journal-tete">
        <h2 id="t-journal" className="carte-titre-icone"><Icone nom="journal" /> {titre}</h2>
        {lienTout && max && lignes.length > max ? <Link href={lienTout} className="lien-discret">Tout le journal <Icone nom="droite" taille={14} /></Link> : null}
      </div>
      {entete}
      {vues.length === 0 ? (
        <p className="discret mt-3 text-petit">{vide}</p>
      ) : (
        <ol className="bo-journal mt-3">
          {vues.map((j) => (
            <li key={j.id}>
              <span className="bo-journal-point" aria-hidden="true" />
              <span className="bo-journal-texte rg-lignes">
                {phrasesDuJournal(j, noms).map((l, k) => <span key={k}>{l}</span>)}
              </span>
              <span className="bo-journal-meta">{j.qui === "skanecom" ? <b>SkanEcom</b> : signatureDuJournal(j, nomDe)} · {quand(j.le, maintenant)}</span>
            </li>
          ))}
        </ol>
      )}
      {pied}
    </section>
  );
}

/** L'écran : l'accueil des réglages (`groupe` nul) ou la page d'un thème. */
export async function EcranReglages({ slug, groupe, messages }: { slug: string; groupe: Groupe | null; messages: MessagesReglages }) {
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [{ data, error }, { data: df }] = await Promise.all([
    sb.rpc("gestion_reglages", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_formule", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`Réglages illisibles : ${error.message}`);
  const e = data as EtatReglages;
  // La formule : une fonction qu'elle n'ouvre pas est éteinte sur la vitrine (la base rend son défaut).
  const formule = (df ?? { formule: null, fermes: {} }) as { formule: { code: string; nom: string } | null; fermes: Record<string, { nom: string } | null> };
  const ferme = (cle: string): string | undefined => (cle in formule.fermes ? (formule.fermes[cle]?.nom ?? "") : undefined);

  const modifie = PEUT_MODIFIER.includes(boutique.role);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const base = `/gestion/${slug}/reglages`;
  const action = `${base}/enregistrer`;
  const r = new Map<string, Reglage>(e.reglages.map((x) => [x.cle, x]));
  const v = (cle: string) => (ferme(cle) !== undefined ? r.get(cle)?.defaut : r.get(cle)?.valeur);
  const texteDe = (cle: string) => String(v(cle) ?? "").trim();
  const parZone = v("livraison.mode_frais") === "zone";
  const zonesParId = new Map(e.zones.map((z) => [z.id, z.nom]));
  const gouvParCode = new Map(e.gouvernorats.map((g) => [g.code, g.nom]));
  const sansZone = e.gouvernorats.filter((g) => !g.zone_id).length;
  // Les délais : celui de « partout ailleurs », et les gouvernorats qui n'en ont encore aucun.
  const ailleurs = lisDelai(v("livraison.delai_ailleurs"));
  // Les jours où l'on ne livre pas (lib/jours.ts) ; les fêtes lunaires pas encore ajoutées se proposent.
  const fermetures = lisFermetures(v("livraison.jours_fermes"));
  const fetesProposees = prochainesFetes(new Date()).filter((f) => !fermetures.some((x) => x.nom === f.nom && Math.abs(Date.parse(x.du) - Date.parse(f.du)) < 10 * 86_400_000));
  const tarifFixe = Number(v("livraison.frais_fixes_millimes") ?? 0);
  const sansSonDelai = sansDelai(e, v("livraison.delai_ailleurs"));
  // Ce que la boutique dit accepter : son texte, ou la phrase de son apparence tant qu'il n'est pas écrit (lib/boutique.ts).
  const echangesEcrits = typeof v("legal.echanges") === "string";
  const echanges = groupe !== "legal" ? "" : echangesEcrits ? texteDe("legal.echanges") : (await cadreDeGestion(sb, boutique.boutique_id))?.echanges ?? "";
  const konnect = r.get("paiement.konnect_actif");
  const echeance = r.get("paiement.echeance");
  const rappelEcheance = r.get("paiement.rappel_echeance_jours");
  // Le compte Konnect de la boutique (migration …_konnect) : lu par qui peut le brancher.
  const k = groupe === "paiement" && konnect?.module_actif
    ? ((await sb.rpc("gestion_konnect", { p_boutique_id: boutique.boutique_id })).data as EtatKonnect | null)
    : null;
  // Les SMS partis ce mois-ci, ceux qui sont compris, et leur prix : avant d'allumer les messages au client.
  const sms = groupe === "commandes" && ["proprietaire", "admin"].includes(boutique.role)
    ? ((await sb.rpc("gestion_abonnement", { p_boutique_id: boutique.boutique_id })).data as { envois?: { sms?: SmsDuMois } } | null)?.envois?.sms ?? null
    : null;
  // Le transporteur connecté (migration 125700) : lu par qui peut le brancher.
  const tr = groupe === "livraison" && ["proprietaire", "admin"].includes(boutique.role)
    ? ((await sb.rpc("gestion_transporteur", { p_boutique_id: boutique.boutique_id })).data as EtatTransporteur | null)
    : undefined;
  // La simulation (des colis fictifs) : pour une boutique de démonstration seulement (migration 126100).
  const simulation = tr !== undefined && (await sb.rpc("gestion_simulation_permise", { p_boutique_id: boutique.boutique_id })).data === true;
  // La fidélité donne des codes promo : sans le module Promotions, la vitrine ne les prendrait pas.
  const promotionsOuvert = groupe === "commandes" || groupe === "livraison"
    ? Boolean(((await sb.rpc("gestion_promotions_etat", { p_boutique_id: boutique.boutique_id })).data as { actif?: boolean } | null)?.actif)
    : true;
  // Le référencement : l'adresse publique de la vitrine, et l'état de ses fiches (migration …_referencement).
  const [[vitrineSeo, presentationSeo], etatSeo] = groupe === "referencement"
    ? await Promise.all([
        Promise.all([cadreDeGestion(sb, boutique.boutique_id), headers().then((h) => h.get("host"))])
          // L'adresse publique, et ce que la vitrine dit d'elle aujourd'hui (la marque posée par SkanEcom, ou la phrase composée).
          .then(([c, hote]) => [c?.boutique.hote_principal ? adresseVitrine(c.boutique.hote_principal, hote) : null,
            c ? { titre: titreBoutique(c), description: descriptionBoutique(c) } : null] as const),
        sb.rpc("gestion_referencement", { p_boutique_id: boutique.boutique_id, p_limite: 1 })
          .then(({ data }) => data as { total: number; pretes: number } | null),
      ])
    : [[null, null] as const, null];
  // Le compte de service de SkanEcom chez Google (lib/search-console.ts) : son adresse, à ajouter à la propriété.
  const compteGoogle = etatCompte();
  const retraitActif = Boolean(r.get("retrait.adresse")?.module_actif);
  const savActif = Boolean(r.get("sav.garantie_mois")?.module_actif);
  const avisActif = Boolean(r.get("avis.moderation")?.module_actif);
  // Des lieux de stock ouverts au retrait (…_magasins_retrait) : leurs adresses remplacent celle d'ici.
  const magasins = retraitActif && Boolean(v("stock.lieux")) ? (await lieuxDe(sb, boutique.boutique_id)).filter((l) => l.retrait) : [];
  const horairesEcrits = Object.fromEntries(["contact.periode_du", "contact.periode_au", "contact.periode_horaires", "retrait.adresse", "retrait.horaires"].map((c) => [c, v(c)]));
  const retraitIncomplet = retraitActif && magasins.length === 0 && (!texteDe("retrait.adresse") || !texteDe("retrait.ville"));
  const maintenant = new Date();
  const prefixe = texteDe("commande.prefixe_numero");
  const manquants = CHAMPS_LEGAUX.filter((c) => !texteDe(c.cle)).map((c) => c.libelle);
  const auPoids = Boolean(v("livraison.supplement_poids"));
  const dernier = e.tranches.at(-1);
  const exports = Object.entries(EXPORTS).filter(([, x]) => !x.periode && (!x.module || (x.module === "sav" && savActif)) && (!x.reglage || Boolean(v(x.reglage))));
  // Combien de photos emporter (l'export entier les range en archives de deux cents).
  const nbPhotos = groupe === "donnees" && modifie
    ? ((await sb.rpc("gestion_export_photos", { p_boutique_id: boutique.boutique_id, p_partie: 1, p_par_partie: 0 })).data as { total: number } | null)?.total ?? 0
    : 0;
  // Les déclinaisons en vente sans poids : elles pèsent 0 kg dans le supplément.
  const { count: sansPoids } = await sb.from("variantes").select("id", { count: "exact", head: true })
    .eq("boutique_id", boutique.boutique_id).eq("actif", true).is("poids_grammes", null);

  // Combien d'articles ont leur propre taux de TVA (le réglage vaut pour les autres).
  const tva = groupe === "legal" || !groupe
    ? ((await sb.rpc("gestion_tva_etat", { p_boutique_id: boutique.boutique_id })).data as { articles: number; avec_taux: number } | null)
    : null;
  // Une réponse, même « non » (une ligne à ""), ou des articles qui portent déjà leur taux (private.tva_dite).
  const reponseTva = r.get("catalogue.tva_defaut")?.personnalise ? texteDe("catalogue.tva_defaut") : null;
  const tvaConnue = reponseTva !== null || Boolean(tva?.avec_taux);
  const tvaDite = etatTva(reponseTva, tva?.avec_taux ?? 0, tva?.articles);
  // Pas de taux d'office, et des articles sans le leur à côté d'autres qui l'ont : à regarder (une facture sans TVA).
  const tvaEnPartie = !reponseTva && Boolean(tva?.avec_taux) && tva!.avec_taux < tva!.articles;

  // « Puis-je ouvrir le colis ? » : une ligne, même « ne pas en parler », est une réponse ; sans paiement au livreur, la question ne se pose pas.
  const auLivreur = v("paiement.cod_actif") !== false && !v("vitrine.site_vitrine");
  const reponseColis = r.get("livraison.ouvrir_colis")?.personnalise ? texteDe("livraison.ouvrir_colis") : null;

  // Les thèmes de cette boutique : le service client n'existe qu'avec l'un de ses modules.
  const groupes = GROUPES.filter((g) => (g.cle !== "service" || savActif || avisActif) && (g.cle !== "donnees" || modifie));
  const lien = (g: Groupe, ancre?: string) => `${base}/${g}${ancre ? `#t-${ancre}` : ""}`;

  // Ce qui manque avant d'ouvrir : en tête de l'accueil, et sur sa tuile.
  const fonctions = [
    "catalogue.afficher_prix_barres", "catalogue.prevenir_retour", "catalogue.precommandes", "catalogue.favoris", "vitrine.partage",
    "vitrine.lettre", "vitrine.statistiques", "vitrine.installable", "catalogue.achetes_ensemble", "catalogue.ajout_carte", "catalogue.marque_carte", "catalogue.filtres_rapides", "catalogue.guide_pointures", "catalogue.recherche_phrase",
  ];
  // Celles que la formule ouvre : on ne compte pas contre la boutique ce qu'elle ne peut pas allumer.
  const possibles = fonctions.filter((c) => ferme(c) === undefined);
  const allumees = fonctions.filter((c) => Boolean(v(c))).length;
  const reseaux = ["contact.instagram", "contact.facebook", "contact.tiktok"].filter((c) => texteDe(c)).length;
  const sansContact = !texteDe("contact.whatsapp") && !texteDe("contact.telephone");
  // Le premier jour d'une boutique : rien à vendre encore — la liste n'en disait rien (ce n'est pas un réglage).
  const { count: enVitrine } = await sb.from("produits").select("id", { count: "exact", head: true })
    .eq("boutique_id", boutique.boutique_id).eq("publie", true);
  // Les autres modules activés qui attendent la boutique (le retrait a déjà sa ligne, plus précise).
  const { data: maf } = await sb.rpc("gestion_modules_a_finir", { p_boutique_id: boutique.boutique_id });
  const modulesAFinir = ((maf ?? []) as ModuleAFinir[]).filter((m) => m.module !== "retrait_magasin");
  const attentions: { groupe: Groupe | null; ancre?: string; href?: string; texte: string }[] = [
    ...(!enVitrine ? [{ groupe: null, href: `/gestion/${slug}/produits`, texte: "Aucun produit en vitrine : ajoutez vos premiers produits au catalogue" }] : []),
    ...(manquants.length ? [{ groupe: "legal" as Groupe, texte: `Informations légales : ${manquants.join(", ")}` }] : []),
    ...(!tvaConnue ? [{ groupe: "legal" as Groupe, ancre: "tva", texte: "Facturez-vous la TVA ? Répondez avant votre prochaine facture" }] : []),
    ...(sansContact ? [{ groupe: "contact" as Groupe, texte: "Aucun numéro pour vous joindre : ni WhatsApp, ni téléphone" }] : []),
    // Une formule qui ouvre tout, et rien d'allumé : le dire ici (revue de Luna n° 2, P6) — les fonctions
    // restent coupées tant que la boutique ne les choisit pas (rien ne s'allume à sa place).
    ...(allumees === 0 ? [{ groupe: "vitrine" as Groupe, texte: `Aucune fonction de la vitrine allumée (0 sur ${possibles.length}) : choisissez celles qui servent votre métier` }] : []),
    ...(retraitIncomplet ? [{ groupe: "livraison" as Groupe, ancre: "retrait", texte: "Retrait en magasin : l'adresse ou la ville du magasin manque" }] : []),
    ...modulesAFinir.map((m) => ({ groupe: null, href: lienModule(slug, m.module), texte: phraseModule(m) })),
    // Des gouvernorats au tarif fixe, avec un délai « partout ailleurs » : c'est réglé, et voulu (alpha, nadia N057).
    // Sans ce délai, ou à un tarif de zéro, quelque chose manque sans doute.
    ...(parZone && sansZone && (!ailleurs || !tarifFixe) ? [{ groupe: "livraison" as Groupe, ancre: "gouvernorats",
      texte: `${sansZone} gouvernorat${sansZone > 1 ? "s" : ""} sans zone, ${tarifFixe ? "au tarif fixe, sans délai annoncé" : "livrés gratuitement : votre tarif fixe est à zéro"}` }] : []),
    ...(auPoids && sansPoids ? [{ groupe: "livraison" as Groupe, href: `/gestion/${slug}/produits/saisie?manque=poids`, texte: `${sansPoids} version${sansPoids > 1 ? "s" : ""} sans poids : 0 kg dans le supplément` }] : []),
  ];

  const resumes: Record<Groupe, string> = {
    commandes: v("vitrine.site_vitrine") ? `Site vitrine : sans commande en ligne${v("vitrine.prix_masques") ? ", prix masqués" : ""}`
      : [v("compte.obligatoire") ? "Compte obligatoire" : "Commande en invité",
        v("commande.mode_confirmation") === "automatique" ? "confirmées d'office" : "confirmées par téléphone",
        v("commande.achat_express") ? "achat express" : null,
        v("commande.facture_societe") ? "facture société" : null,
        v("commande.cadeau") ? "cadeaux" : null,
        v("commande.annulation_client") ? "annulation par le client" : null,
        v("commande.correction_client") === false ? "corrections au téléphone" : null,
        Number(v("commande.echange_client_jours") ?? 0) > 0 ? "échange demandé en ligne" : null,
        v("commande.courriels_client") ? "e-mails au client" : null].filter(Boolean).join(" · "),
    stock: [v("stock.lieux") ? "Plusieurs lieux de stock" : "Un seul stock",
      v("stock.retour_au_colis_revenu") ? "le stock revient avec le colis" : "le stock revient au refus",
      v("achats.suivi") ? "prix d'achat et marges suivis" : null].filter(Boolean).join(" · "),
    equipe: [v("equipe.preparation_restreinte") ? "Préparation : commandes, catalogue et stock" : "Préparation : tout le backoffice",
      v("equipe.caisse_du_magasin") ? "le magasin voit toute sa caisse" : null,
      v("equipe.comptable_achats") ? "la comptabilité lit les prix d'achat" : null,
      v("backoffice.accueil") === "aujourdhui" ? "on arrive sur Aujourd'hui" : "on arrive sur les commandes"].filter(Boolean).join(" · "),
    livraison: [
      parZone ? `${e.zones.filter((z) => z.actif).length} zone${e.zones.length > 1 ? "s" : ""} de tarif` : `${formateMontant(Number(v("livraison.frais_fixes_millimes") ?? 0))} TND partout`,
      Number(v("livraison.seuil_gratuite_millimes") ?? 0) ? `offerte dès ${formateMontant(Number(v("livraison.seuil_gratuite_millimes")))} TND` : null,
      texteDe("livraison.transporteur") || null,
      auPoids ? "supplément au poids" : null,
      retraitActif ? "retrait en magasin" : null,
    ].filter(Boolean).join(" · "),
    paiement: [v("paiement.cod_actif") ? "À la livraison" : null, konnect?.module_actif && konnect.valeur ? "en ligne (Konnect)" : null, echeance?.module_actif && echeance.valeur ? "à échéance (professionnels)" : null].filter(Boolean).join(" · ") || "Aucun moyen actif",
    vitrine: `${compteAllumees(allumees, possibles.length, possibles.length < fonctions.length)}${texteDe("vitrine.annonce") ? " · une annonce en tête" : ""}`,
    contact: sansContact && !v("vitrine.formulaire_contact") ? "Aucun numéro" : [texteDe("contact.whatsapp") ? "WhatsApp" : null, texteDe("contact.telephone") ? "téléphone" : null,
      v("vitrine.formulaire_contact") ? "formulaire" : null,
      reseaux ? `${reseaux} réseau${reseaux > 1 ? "x" : ""}` : null].filter(Boolean).join(" · "),
    service: [savActif ? (Number(v("sav.garantie_mois") ?? 0) ? `Garantie ${v("sav.garantie_mois")} mois` : "Garantie légale") : null,
      avisActif ? (v("avis.moderation") === "automatique" ? "avis publiés aussitôt" : "avis relus avant publication") : null].filter(Boolean).join(" · "),
    publicite: [texteDe("pub.pixel_meta") ? "Pixel Meta" : null, texteDe("pub.pixel_tiktok") ? "pixel TikTok" : null].filter(Boolean).join(" · ") || "Aucun pixel",
    referencement: [texteDe("seo.google_verification") ? "Google validé" : null, texteDe("seo.bing_verification") ? "Bing validé" : null,
      v("seo.flux_google") ? "flux produits" : null, v("seo.robots_ia") === "refuser" ? "assistants refusés" : null,
      v("seo.rapport_mensuel") ? "rapport mensuel" : null]
      .filter(Boolean).join(" · ") || "À déclarer à Google",
    legal: manquants.length ? `${manquants.length} information${manquants.length > 1 ? "s" : ""} à compléter` : `Complètes · ${tvaDite}`,
    donnees: `${exports.length} fichiers à télécharger`,
    journal: e.journal[0] ? `Dernier changement ${quand(e.journal[0].le, maintenant)}${e.journal[0].auteur ? `, par ${nomDe(e.journal[0].auteur)}` : ""}` : "Aucun changement",
  };
  const alerte = (g: Groupe) => attentions.some((a) => a.groupe === g);

  // Le journal d'une page : les changements de ses réglages, sans limite de date (alpha, nadia N055 : « rien n'a
  // changé ici » cinq jours après avoir tout rempli). Le journal entier, page après page, avec ce que SkanEcom a fait.
  const direction = ["proprietaire", "admin"].includes(boutique.role);
  const vue = vueJournal(messages.vue, direction);
  const avantLigne = /^\d{1,15}$/.test(messages.avant ?? "") ? Number(messages.avant) : null;
  const { data: lu } = groupe === "donnees" ? { data: null } : await sb.rpc("gestion_journal", {
    p_boutique_id: boutique.boutique_id,
    ...(groupe === "journal" ? { p_vue: vue, p_avant: avantLigne, p_limite: 30 }
      : { p_vue: "reglages", p_limite: 7, ...(groupe ? journalDuGroupe(groupe) : {}) }),
  });
  const journal = (lu ?? { lignes: [], suite: null }) as PageDuJournal;
  const nomsJournal = { zones: zonesParId, gouvernorats: gouvParCode, droits: new Map(e.reglages.map((x) => [x.cle, x.libelle])) };
  const lecture = !modifie ? (
    <p className="message">Lecture seule : le propriétaire ou l&apos;administrateur de la boutique change les réglages.</p>
  ) : null;
  // La formule, dite là où elle limite : l'accueil, les fonctions de la vitrine, la publicité.
  // Le même compte que l'écran « Abonnement » (alpha, 23/12 : trois écrans, trois chiffres).
  const fermees = Object.values(formule.fermes);
  const bandeauFormule = formule.formule && fermees.length ? (
    <p className="rg-formule">
      <Icone nom="cle" taille={15} />
      <span>Formule <b>{formule.formule.nom}</b> : {fermeesDites(fermees)}. Ici, une clé {fermees.length > 1 ? "les" : "la"} marque ; demandez-{fermees.length > 1 ? "les" : "la"} à SkanEcom.{DIRECTION.includes(boutique.role) ? <> <Link href={`/gestion/${slug}/abonnement`}>Voir votre abonnement</Link></> : null}</span>
    </p>
  ) : null;

  /* ---------------- L'accueil des réglages ---------------- */
  if (!groupe) {
    return (
      <>
        <EnTetePage titre="Réglages" description="Ce qui s'applique à la boutique et à ses commandes, thème par thème. Chaque changement est gardé au journal, avec son auteur : votre équipe, ou SkanEcom." />
        <div className="pile">
          {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
          {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
          {lecture}
          {bandeauFormule}
          {attentions.length ? (
            <section className="rg-attention" aria-labelledby="t-attention">
              <h2 id="t-attention"><Icone nom="alerte" /> {boutique.statut === "en_preparation" ? "À régler avant d'ouvrir" : "À régler"}</h2>
              <ul role="list">
                {attentions.map((a) => (
                  <li key={a.texte}><Link href={a.href ?? lien(a.groupe!, a.ancre)}>{a.texte}</Link></li>
                ))}
              </ul>
            </section>
          ) : null}
          <ul className="rg-tuiles" role="list">
            {groupes.filter((g) => g.cle !== "journal").map((g) => (
              <li key={g.cle}>
                <Link href={lien(g.cle)} className="rg-tuile" data-alerte={alerte(g.cle) ? "" : undefined}>
                  <span className="rg-tuile-icone" aria-hidden="true"><Icone nom={g.icone} taille={18} /></span>
                  <span className="rg-tuile-texte">
                    <b>{g.titre}</b>
                    <span className="rg-tuile-desc">{typographie(g.description)}</span>
                    <span className="rg-tuile-etat">{alerte(g.cle) ? <Icone nom="alerte" taille={13} /> : null}{resumes[g.cle]}</span>
                  </span>
                  <Icone nom="droite" taille={16} className="rg-tuile-fleche" />
                </Link>
              </li>
            ))}
            {/* L'abonnement SkanEcom : pas un réglage, mais sa place est ici, à côté (la direction). */}
            {DIRECTION.includes(boutique.role) ? (
              <li>
                <Link href={`/gestion/${slug}/abonnement`} className="rg-tuile">
                  <span className="rg-tuile-icone" aria-hidden="true"><Icone nom="cle" taille={18} /></span>
                  <span className="rg-tuile-texte">
                    <b>Abonnement</b>
                    <span className="rg-tuile-desc">Votre formule SkanEcom, ce qu&apos;elle ouvre, vos factures à payer.</span>
                    <span className="rg-tuile-etat">{formule.formule ? `Formule ${formule.formule.nom}` : "Sur mesure"}</span>
                  </span>
                  <Icone nom="droite" taille={16} className="rg-tuile-fleche" />
                </Link>
              </li>
            ) : null}
          </ul>
          <Journal nomDe={nomDe} lignes={journal.lignes} titre="Derniers changements" lienTout={lien("journal")} max={5}
            vide="Aucun changement : la boutique suit les réglages de départ de SkanEcom." noms={nomsJournal} maintenant={maintenant} />
        </div>
      </>
    );
  }

  /* ---------------- La page d'un thème ---------------- */
  const g = groupes.find((x) => x.cle === groupe) ?? GROUPES.find((x) => x.cle === groupe)!;
  // Un message d'une section paraît dans sa section ; un message d'ailleurs, en tête.
  const dansIci = Boolean(messages.dans && groupeDe(messages.dans) === groupe && messages.dans !== "journal");
  const retourDe = (id: string): Retour => (messages.dans === id ? messages : null);

  return (
    <>
      <EnTetePage
        avant={<Link href={base}><Icone nom="retour" taille={14} /> Réglages</Link>}
        titre={g.titre}
        description={g.description}
      />
      <div className="rg-cadre">
        <nav className="rg-nav" aria-label="Thèmes des réglages">
          <ol role="list">
            {groupes.map((x) => (
              <li key={x.cle}>
                <Link href={lien(x.cle)} aria-current={x.cle === groupe ? "page" : undefined}>
                  <Icone nom={x.icone} taille={15} /> {x.titre}
                  {alerte(x.cle) ? <span className="rg-nav-point" title="À compléter" aria-label="à compléter" /> : null}
                </Link>
              </li>
            ))}
          </ol>
        </nav>

        {/* Ici, chaque case et chaque choix est un réglage : changé sans « Enregistrer », il est gardé (GardeModifications). */}
        <div className="pile rg-contenu" data-garde-choix="">
          {messages.ok && !dansIci ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
          {messages.erreur && !dansIci ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
          {lecture}
          {groupe === "vitrine" || groupe === "publicite" || groupe === "commandes" ? bandeauFormule : null}

          {/* ---------------- Commandes ---------------- */}
          {groupe === "commandes" ? (
            <Section id="commandes" titre="Commander sur la boutique" description="Qui peut commander, et ce qui se passe une fois la commande passée.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="commandes" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <Alternative
                    nom="compte.obligatoire" legende="Pour commander" valeur={v("compte.obligatoire") ? "1" : "0"}
                    options={[
                      { valeur: "1", titre: "Compte obligatoire", conseil: "Conseillé", aide: "L'acheteur se connecte par un code, avant de commander. Moins de refus à la livraison." },
                      { valeur: "0", titre: "Commande en invité", aide: "Plus rapide pour l'acheteur, mais plus de commandes fantaisistes à appeler." },
                    ]}
                  />
                  {/* Tant que la plateforme n'envoie pas de SMS (lib/connexion.ts), le dire : le choix est gardé pour plus tard. */}
                  {!SMS_BRANCHES ? (
                    <p className="message message-attention" role="note">
                      Pour l&apos;instant, tous les codes de connexion partent <b>par e-mail</b> : les SMS ne sont pas encore branchés sur la plateforme.
                      Votre choix ci-dessous est gardé, et s&apos;appliquera dès qu&apos;ils le seront.
                    </p>
                  ) : null}
                  <Alternative
                    nom="compte.verification" legende="Le code de connexion" valeur={String(v("compte.verification") ?? "les_deux")}
                    options={[
                      { valeur: "les_deux", titre: "SMS ou e-mail, au choix", conseil: "Conseillé", aide: "Le SMS est proposé d'abord ; qui préfère l'e-mail le choisit. Moins de SMS à payer." },
                      { valeur: "sms", titre: "Par SMS seulement", aide: "Chaque compte a un numéro vérifié. Chaque code envoyé est un SMS payé." },
                      { valeur: "email", titre: "Par e-mail seulement", aide: "Presque gratuit. Le numéro, saisi à la commande, se vérifie à l'appel de confirmation." },
                    ]}
                  />
                  <Alternative
                    nom="commande.mode_confirmation" legende="Une fois la commande passée" valeur={String(v("commande.mode_confirmation"))}
                    options={[
                      { valeur: "telephonique", titre: "Confirmée par téléphone", conseil: "Conseillé", aide: "Chaque commande attend votre appel avant d'être préparée." },
                      { valeur: "automatique", titre: "Confirmée d'office", aide: "La commande passe seule en « à préparer ». Pour une clientèle connue." },
                    ]}
                  />
                  <Alternative
                    nom="commande.correction_client" legende="Une faute dans le nom ou l'adresse" valeur={v("commande.correction_client") === false ? "0" : "1"}
                    options={[
                      { valeur: "1", titre: "Le client la corrige lui-même", conseil: "Conseillé", aide: "Tant que vous n'avez pas confirmé, depuis « Mes commandes ». Sans compte, il vous le demande sur « Suivre ma commande », et vous l'appliquez après l'avoir rappelé. Une autre région : il accepte d'abord les nouveaux frais. L'historique de la commande garde l'avant et l'après." },
                      { valeur: "0", titre: "Il vous la dit au téléphone", aide: "Vous la corrigez vous-même, depuis la commande." },
                    ]}
                  />
                  <Alternative
                    nom="commande.annulation_client" legende="Une commande pas encore confirmée" valeur={v("commande.annulation_client") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Le client appelle pour l'annuler", aide: "« Mes commandes » l'invite à vous écrire ou à vous appeler : vous pouvez essayer de garder la vente." },
                      { valeur: "1", titre: "Le client l'annule lui-même", aide: "Tant que vous ne l'avez pas confirmée, « Mes commandes » propose « Annuler ma commande » : le stock revient, la liste le montre. Sans compte, il vous le demande sur « Suivre ma commande ». Confirmée, il faut vous appeler." },
                    ]}
                  />
                  <div className="champ rg-cible" id="echange-en-ligne">
                    <label htmlFor="echange_client_jours">Un échange demandé en ligne <span className="facultatif">jours après la livraison</span></label>
                    <input id="echange_client_jours" name="commande.echange_client_jours" type="number" min={0} max={60} data-unite="jours" inputMode="numeric" defaultValue={Number(v("commande.echange_client_jours") ?? 0)} />
                    <span className="aide">
                      0 = le client vous écrit ou vous appelle. Sinon, pendant ces jours-là, « Mes commandes » lui propose « Échanger une pièce » : il choisit l&apos;autre version, vous décidez. Sa demande ne réserve rien.
                      Accordez-le à votre phrase « Échanges et retours » (<a className="lien" href={lien("legal", "legal")}>Informations légales</a>).
                    </span>
                  </div>
                  <Alternative
                    nom="commande.courriel_equipe" legende="Prévenir l'équipe" valeur={v("commande.courriel_equipe") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Dans le backoffice", aide: "Les nouvelles commandes attendent dans « Aujourd'hui » et « Commandes »." },
                      { valeur: "1", titre: "Aussi par e-mail", aide: "Chaque commande passée sur la vitrine part au propriétaire et aux administrateurs, avec son contenu et le lien pour l'ouvrir. Une demande de service après-vente, de devis ou de compte professionnel aussi, et ce qu'un client dit de sa commande : pas reçue, en retard, un échange, une rétractation." },
                    ]}
                  />
                  {r.has("commande.rappel_equipe_jours") ? (
                    <div className="champ rg-cible" id="rappel-des-commandes">
                      <label htmlFor="rappel_equipe_jours">Rappeler les commandes qui attendent</label>
                      <Liste id="rappel_equipe_jours" name="commande.rappel_equipe_jours" className="entree" defaultValue={String(v("commande.rappel_equipe_jours") ?? "jamais")} aria-describedby="rappel_equipe_jours-aide">
                        <option value="jamais">Jamais</option>
                        <option value="1">Après 1 jour ouvré</option>
                        <option value="2">Après 2 jours ouvrés (conseillé)</option>
                        <option value="3">Après 3 jours ouvrés</option>
                      </Liste>
                      <span className="aide" id="rappel_equipe_jours-aide">
                        Des commandes à confirmer que personne n&apos;a touchées : un e-mail au propriétaire et aux administrateurs, et une notification sur les téléphones qui les ont allumées, avec leur nombre, la somme et le lien.
                        Une fois par jour au plus ; rien le week-end ni vos jours fermés (<a className="lien" href={lien("livraison", "livraison")}>Livraison</a>). Il s&apos;arrête dès que vous les avez appelées.
                      </span>
                    </div>
                  ) : null}
                  <p className="aide rg-prevenir"><Icone nom="cloche" taille={14} /> Et sur votre téléphone, l&apos;application fermée : chacun l&apos;allume pour soi dans <Link href={`/gestion/${slug}/compte#prevenir`} className="lien">Mon compte</Link>.</p>
                  <Alternative
                    nom="commande.courriels_client" legende="Les e-mails au client" valeur={v("commande.courriels_client") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Pas d'e-mail", aide: "Le client suit sa commande sur la vitrine (« Mes commandes », « Suivre ma commande ») ; l'équipe l'appelle." },
                      { valeur: "1", titre: "Un e-mail à chaque étape", aide: "Reçue, confirmée, expédiée (le transporteur, le numéro de suivi), livrée, annulée. Un appel resté sans réponse, une réponse à ce qu'il a dit, un remboursement et une demande de service après-vente qui avance aussi. Aux couleurs de la boutique, s'il a une adresse — celle de son compte, celle qu'il a donnée dans « Mes informations » (un client connecté par SMS), ou celle de la commande. Une vente au comptoir n'écrit pas ses étapes, seulement un avoir, un remboursement et une demande de service après-vente." },
                    ]}
                  />
                  <Alternative
                    nom="commande.messages_client" legende="Les messages au client (SMS, WhatsApp)" valeur={String(v("commande.messages_client") ?? "aucun")}
                    options={[
                      { valeur: "aucun", titre: "Aucun message", aide: "Le client suit sa commande sur la vitrine (et par e-mail, si les e-mails sont allumés)." },
                      { valeur: "sms", titre: "Un SMS à chaque étape", aide: "Reçue, confirmée, remise au livreur (avec le montant à préparer), livrée, annulée, et quand vous l'avez appelé sans le joindre. Un SMS court, au numéro de la commande ; jamais pour une vente au comptoir." },
                      { valeur: "whatsapp", titre: "Un message WhatsApp à chaque étape", aide: "Les mêmes étapes, sur WhatsApp. Il faut un compte WhatsApp Business relié (clé de la boutique) et des modèles de messages validés par Meta : écrivez-nous pour le mettre en place." },
                    ]}
                  />
                  {sms ? <p className="aide" id="compte-sms">{typographie(`${compteSms(sms)} Une commande livrée en envoie quatre.`)}</p> : null}
                  <ul className="rg-inters" role="list" id="messages-en-plus">
                    <Interrupteur cle="commande.prevenir_retard" ferme={ferme("commande.prevenir_retard")} valeur={Boolean(v("commande.prevenir_retard"))} titre="Prévenir d'un retard"
                      aide="Le lendemain du dernier jour annoncé, si le colis est encore « En route » : un message dit le retard et la date, une seule fois, entre 9 h et 18 h. Notez « Livrée » le jour même : un client déjà servi le recevrait aussi." />
                    <Interrupteur cle="commande.prevenir_echec" ferme={ferme("commande.prevenir_echec")} valeur={Boolean(v("commande.prevenir_echec"))} titre="Prévenir quand ça n'a pas marché"
                      aide="Le colis revient sans avoir été livré, ou le livreur l'a perdu : le client l'apprend, sauf s'il l'a refusé lui-même. Et, par e-mail, un remboursement annoncé que vous annulez ensuite." />
                    <Interrupteur cle="commande.messages_reponse" ferme={ferme("commande.messages_reponse")} valeur={Boolean(v("commande.messages_reponse"))} titre="Vos réponses sur son téléphone"
                      aide="Vous répondez à un client qui n'a pas donné d'adresse e-mail : votre réponse part aussi par SMS ou WhatsApp. Au-delà de 200 caractères, elle est coupée et l'invite à vous appeler." />
                    <Interrupteur cle="commande.prevenir_demande" ferme={ferme("commande.prevenir_demande")} valeur={Boolean(v("commande.prevenir_demande"))} titre="Prévenir d'une demande faite sans se connecter"
                      aide="Avec le numéro de la commande et le téléphone, quelqu'un d'autre peut écrire ou demander une annulation depuis « Suivre ma commande ». Le client reçoit aussitôt : « Une demande vient d'être faite sur votre commande. Ce n'est pas vous ? » Les mots écrits n'y sont pas. Un SMS par jour au plus." />
                  </ul>
                  <p className="aide">Ces quatre-là suivent les voies choisies au-dessus&nbsp;: sans e-mail, ni SMS, ni WhatsApp, rien ne part. La fiche de la commande vous prépare alors le message à envoyer vous-même.</p>
                  {/* Ce qu'on règle une fois, ou jamais : replié, chacun disant où il en est. L'écran faisait sept hauteurs de téléphone (alpha, 23/12). */}
                  <Pli titre={"Le site et l'achat"} etat={[v("vitrine.site_vitrine") ? "Site vitrine" : "Boutique en ligne", v("commande.achat_express") ? "achat express" : null, v("commande.relance_paniers") ? "paniers relancés" : null, v("commande.facture_societe") ? "facture société" : null].filter(Boolean).join(", ")}>
                      <Alternative
                        nom="vitrine.site_vitrine" legende="Le site" valeur={v("vitrine.site_vitrine") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Une boutique en ligne", conseil: "Conseillé", aide: "On commande sur le site : le panier, la commande, le paiement à la livraison." },
                          { valeur: "1", titre: "Un site vitrine", aide: "Le catalogue, ses prix et son stock, sans panier ni commande : chaque fiche propose WhatsApp, l'appel ou l'e-mail. Les réglages ci-dessous attendent votre retour à la boutique." },
                        ]}
                      />
                      <ul className="rg-inters" role="list">
                        <Interrupteur cle="vitrine.prix_masques" ferme={ferme("vitrine.prix_masques")} valeur={Boolean(v("vitrine.prix_masques"))} titre="Masquer les prix"
                          aide="Sur un site vitrine seulement : ni prix ni stock, ni sur les cartes ni sur les fiches. Pour des réalisations, du sur-mesure, des services : chaque fiche invite à vous écrire." />
                      </ul>
                      {ferme("commande.achat_express") !== undefined ? (
                        <Verrou element="div" titre="Achat express" formule={ferme("commande.achat_express")!}
                          aide="« Commander maintenant » à côté de « Ajouter au panier », depuis la fiche d'un produit." />
                      ) : <Alternative
                        nom="commande.achat_express" legende="Depuis la fiche d'un produit" valeur={v("commande.achat_express") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Par le panier", aide: "L'acheteur ajoute au panier, puis commande. Plusieurs articles, un seul colis." },
                          { valeur: "1", titre: "Achat express en plus", aide: "« Commander maintenant » à côté de « Ajouter au panier » : cet article seul, droit à la commande. Plus rapide sur téléphone." },
                        ]}
                      />}
                      {ferme("commande.facture_societe") !== undefined ? (
                        <Verrou element="div" titre="Facture au nom d'une société" formule={ferme("commande.facture_societe")!}
                          aide="L'acheteur demande, en commandant, une facture au nom de sa société." />
                      ) : <Alternative
                        nom="commande.facture_societe" legende="La facture" valeur={v("commande.facture_societe") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Au nom de la personne", aide: "La facture porte le nom de la personne qui commande. Une demande au téléphone se note quand même sur la fiche de la commande." },
                          { valeur: "1", titre: "Au nom d'une société, sur demande", aide: "En commandant, l'acheteur peut demander une facture au nom de sa société : raison sociale, matricule fiscal, adresse de facturation. La facture les porte tels quels, ici comme dans SkanFact." },
                        ]}
                      />}
                      <Alternative
                        nom="commande.cadeau" legende="Commander pour offrir" valeur={v("commande.cadeau") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Rien de proposé", aide: "L'acheteur l'écrit dans sa note. Vous pouvez marquer une commande « cadeau » vous-même, sur sa fiche." },
                          { valeur: "1", titre: "« C'est un cadeau », et un mot à joindre", aide: "À la commande, une case. L'étiquette ne dit alors ni le prix ni le contenu, le papier du colis porte son mot sans aucun prix, et la tournée dit au livreur ce qu'il encaisse sans en parler." },
                        ]}
                      />
                      {ferme("commande.relance_paniers") !== undefined ? (
                        <Verrou element="div" titre="Relance des paniers abandonnés" formule={ferme("commande.relance_paniers")!}
                          aide="Le panier d'un acheteur connecté, relancé une fois par l'équipe, message prêt." />
                      ) : <Alternative
                        nom="commande.relance_paniers" legende="Un panier laissé sans commande" valeur={v("commande.relance_paniers") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Rien n'est gardé", aide: "Un panier non commandé reste dans le navigateur de l'acheteur, et nulle part ailleurs. Couper efface les paniers gardés." },
                          { valeur: "1", titre: "Une relance possible", aide: "Le panier d'un acheteur connecté s'affiche une heure plus tard (Paniers) : l'équipe le relance une fois, message prêt. Il faut un compte pour commander ; la page de commande et la confidentialité le disent." },
                        ]}
                      />}
                  </Pli>
                  <Pli titre="La fidélité" etat={v("fidelite.actif") ? `Un bon tous les ${montantChamp(v("fidelite.palier_millimes") ?? 500000)} TND` : "Pas de programme"}>
                      <Alternative
                        nom="fidelite.actif" legende="La fidélité" valeur={v("fidelite.actif") ? "1" : "0"}
                        options={[
                          { valeur: "0", titre: "Pas de programme de fidélité", aide: "Les codes promo se donnent à la main (Promotions)." },
                          { valeur: "1", titre: "Un bon à chaque palier d'achats", aide: "Quand les commandes livrées d'un client franchissent le palier ci-dessous, il reçoit un code de réduction personnel, à usage unique, valable 90 jours. Il le voit dans « Mon compte » ; vous, sur sa fiche." },
                        ]}
                      />
                      {!promotionsOuvert ? (
                        <p className="aide rg-fixe"><Icone nom="cle" taille={14} /> La fidélité donne des codes promo : elle attend le module Promotions, que SkanEcom ouvre sur demande. Allumée sans lui, elle ne fait rien.</p>
                      ) : null}
                      <div className="deux-colonnes">
                        <div className="champ rg-court">
                          <label htmlFor="fidelite_palier">Palier de fidélité <span className="facultatif">TND d&apos;achats livrés</span></label>
                          <input id="fidelite_palier" name="fidelite.palier_millimes" inputMode="decimal" defaultValue={montantChamp(v("fidelite.palier_millimes") ?? 500000)} />
                        </div>
                        <div className="champ rg-court">
                          <label htmlFor="fidelite_remise">Remise du bon <span className="facultatif">%</span></label>
                          <input id="fidelite_remise" name="fidelite.remise_pourcentage" type="number" min={1} max={30} defaultValue={Number(v("fidelite.remise_pourcentage") ?? 5)} />
                        </div>
                      </div>
                  </Pli>
                  <Pli titre="Les limites" etat={Number(v("commande.expiration_heures") ?? 0) > 0 ? `Non confirmée : annulée après ${v("commande.expiration_heures")} h` : "Contre les robots et les commandes oubliées"}>
                      <div className="champ rg-court">
                        <label htmlFor="max_en_attente">Commandes en attente par numéro</label>
                        <input id="max_en_attente" name="commande.max_en_attente" type="number" min={0} max={50} defaultValue={Number(v("commande.max_en_attente") ?? 3)} />
                        <span className="aide">Au-delà, un même numéro ne commande plus tant que ses commandes ne sont pas confirmées ou annulées. 0 = sans limite.</span>
                      </div>
                      <div className="champ rg-court">
                        <label htmlFor="max_par_visiteur">Commandes par heure depuis une même connexion</label>
                        <input id="max_par_visiteur" name="commande.max_par_visiteur" type="number" min={0} max={1000} defaultValue={Number(v("commande.max_par_visiteur") ?? 10)} />
                        <span className="aide">Contre les robots qui réservent votre stock. Une box ou un réseau mobile se partagent entre plusieurs clients : restez large. 0 = sans limite.</span>
                      </div>
                      <div className="champ rg-court">
                        <label htmlFor="max_codes_par_visiteur">Codes de connexion par e-mail, par heure <span className="facultatif">depuis une même connexion</span></label>
                        <input id="max_codes_par_visiteur" name="compte.max_codes_par_visiteur" type="number" min={0} max={1000} defaultValue={Number(v("compte.max_codes_par_visiteur") ?? 10)} />
                        <span className="aide">Contre les robots qui font écrire à des boîtes au nom de votre boutique. Un client en demande un ou deux ; une box ou un réseau mobile se partagent : restez large. 0 = sans limite.</span>
                      </div>
                      <div className="deux-colonnes">
                        <div className="champ rg-court">
                          <label htmlFor="max_par_article">Pièces par article <span className="facultatif">dans une commande</span></label>
                          <input id="max_par_article" name="commande.max_par_article" type="number" min={0} max={999} defaultValue={Number(v("commande.max_par_article") ?? 999)} />
                        </div>
                        <div className="champ rg-court">
                          <label htmlFor="max_pieces">Pièces par commande</label>
                          <input id="max_pieces" name="commande.max_pieces" type="number" min={0} max={49950} defaultValue={Number(v("commande.max_pieces") ?? 2000)} />
                        </div>
                      </div>
                      <p className="aide">Au-delà, la commande en ligne est refusée et le client est invité à vous appeler. Le minimum de commande d&apos;un article passe toujours. 0 = sans plafond.</p>
                      <div className="champ rg-court">
                        <label htmlFor="expiration_heures">Annuler les commandes non confirmées après <span className="facultatif">heures</span></label>
                        <input id="expiration_heures" name="commande.expiration_heures" type="number" min={0} max={720} defaultValue={Number(v("commande.expiration_heures") ?? 0)} />
                        <span className="aide">Une commande reçue que personne ne confirme garde ses pièces de côté. Passé ce délai, elle est annulée d&apos;office : ses pièces reviennent en stock et le client est prévenu. Jamais pour une commande payée en ligne, une précommande qui attend son arrivage, une commande saisie par l&apos;équipe ou celle d&apos;un devis. 0 = jamais.</span>
                      </div>
                  </Pli>
                  <p className="aide rg-fixe">
                    <Icone nom="cle" taille={14} />
                    <span>{prefixe
                      ? <>Vos commandes se numérotent <b className="font-medium">{prefixe}-{maintenant.getFullYear()}-00001</b> ; SkanEcom change ces premières lettres sur demande.</>
                      : "Vos commandes se numérotent toutes seules. Pour les premières lettres de votre choix, demandez à SkanEcom."}</span>
                  </p>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("commandes")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Stock et achats (revue de Luna n° 2, G4) ---------------- */}
          {groupe === "stock" ? (
            <Section id="stock" titre="Le stock et les achats" description="Où sont rangées les pièces, quand un colis refusé revient en vente, et si le backoffice suit vos prix d'achat.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="stock" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <div className="champ rg-court">
                    <label htmlFor="stock-seuil">Me prévenir quand il reste <span className="facultatif">pièces, dans une taille ou une couleur</span></label>
                    <input id="stock-seuil" name="stock.seuil_alerte" type="number" inputMode="numeric" min={0} max={1000} required defaultValue={Number(v("stock.seuil_alerte") ?? 2)} data-unite="pièces" />
                    <span className="aide">« Stock bas » s&apos;affiche alors dans le catalogue et dans Aujourd&apos;hui. Vous n&apos;avez que deux ou trois pièces par taille ? Mettez 1. À 0, seulement quand il n&apos;y en a plus. Les articles que vous avez réglés vous-même gardent leur chiffre.</span>
                  </div>
                  <Alternative
                    nom="stock.retour_au_colis_revenu" legende="Un colis refusé à la livraison" valeur={v("stock.retour_au_colis_revenu") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Le stock revient au refus", aide: "Dès que le refus est enregistré, les pièces sont de nouveau en vente. Simple, si le livreur rapporte les colis le jour même." },
                      { valeur: "1", titre: "Le stock revient avec le colis", aide: "Le refus laisse les pièces de côté ; la page Stock liste les colis qui reviennent, et « Colis revenu » sur la commande les remet en vente. Rien ne se revend avant d'être sur l'étagère." },
                    ]}
                  />
                  <Alternative
                    nom="stock.lieux" legende="Où est rangé le stock" valeur={v("stock.lieux") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Un seul stock", aide: "Tout est au même endroit : une quantité par taille ou couleur, rien de plus à tenir." },
                      { valeur: "1", titre: "Plusieurs lieux (dépôt, magasin, réserve)", aide: "Vous nommez vos lieux dans Stock → Lieux. Chaque réception, inventaire ou casse se fait dans un lieu, et vous transférez des pièces de l'un à l'autre. La vitrine vend toujours le total." },
                    ]}
                  />
                  <Alternative
                    nom="achats.suivi" legende="Les achats" valeur={v("achats.suivi") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Seulement les prix de vente", aide: "Le backoffice ne parle ni de prix d'achat ni de marge. Un arrivage reçu en partie se clôt sur ce qui est venu." },
                      { valeur: "1", titre: "Prix d'achat, marges et fournisseurs", aide: "Un prix d'achat HT par version (moyen, recalculé à chaque arrivage), la marge de chaque commande et du mois, la valeur du stock, vos fournisseurs. Un arrivage reçu en partie laisse un reliquat attendu. Visible du propriétaire et de l'administrateur seulement." },
                    ]}
                  />
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("stock")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Équipe (G4) ---------------- */}
          {groupe === "equipe" ? (
            <Section id="equipe" titre="L'équipe dans le backoffice" description="Ce que voit chaque rôle, et l'écran sur lequel on arrive. Les membres eux-mêmes s'invitent dans Équipe.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="equipe" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <Alternative
                    nom="equipe.preparation_restreinte" legende="Ce que voit le rôle Préparation" valeur={v("equipe.preparation_restreinte") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Tout, comme le reste de l'équipe", aide: "La préparation ouvre aussi les clients, les devis, les paniers abandonnés, les demandes de contact, les avis, les promotions et les réglages. Pour une petite équipe où chacun fait un peu tout." },
                      { valeur: "1", titre: "Les commandes, le catalogue et le stock seulement", aide: "La préparation n'ouvre rien d'autre, sauf le SAV (les pièces qui reviennent, c'est elle qui les reçoit). Elle garde, sur chaque commande à préparer, le nom, le numéro et l'adresse du client." },
                    ]}
                  />
                  <Alternative
                    nom="equipe.caisse_du_magasin" legende="La caisse du soir, pour les rôles Magasin et Préparation" valeur={v("equipe.caisse_du_magasin") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Ce qu'ils ont encaissé eux-mêmes", aide: "Dans Aujourd'hui, chacun lit ce qu'il a encaissé et rendu dans la journée. Le total de la caisse reste à la direction et à la comptabilité, dans Encaissements." },
                      { valeur: "1", titre: "Toute la caisse de leur magasin", aide: "Ils lisent aussi ce que leurs collègues y ont encaissé : pour qui compte la caisse seul, le soir." },
                    ]}
                  />
                  <Alternative
                    nom="equipe.comptable_achats" legende="Les prix d'achat et les marges, pour le rôle Comptabilité" valeur={v("equipe.comptable_achats") ? "1" : "0"}
                    options={[
                      { valeur: "0", titre: "Réservés à la direction", aide: "La comptabilité a les pièces du stock et leur prix de vente, pas ce qu'elles vous ont coûté." },
                      { valeur: "1", titre: "La comptabilité les lit aussi", aide: `Le stock à une date au prix d'achat (l'inventaire de fin d'année) et son tableur, les achats du mois et les marges. Elle ne peut pas les changer.${v("achats.suivi") ? "" : " Le suivi des achats est coupé pour l'instant : il s'allume dans « Stock et achats »."}` },
                    ]}
                  />
                  <Alternative
                    nom="backoffice.accueil" legende="En ouvrant le backoffice" valeur={String(v("backoffice.accueil") ?? "commandes")}
                    options={[
                      { valeur: "commandes", titre: "Les commandes", aide: "On arrive sur la liste des commandes à confirmer." },
                      { valeur: "aujourdhui", titre: "Aujourd'hui", aide: "On arrive sur le travail du jour : commandes, colis, encaissements, stock à réassortir." },
                    ]}
                  />
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("equipe")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Livraison ---------------- */}
          {groupe === "livraison" ? (
            <>
              <nav className="rg-ancres" aria-label="Sur cette page">
                <a href="#t-livraison">Tarif</a>
                {auLivreur ? <a href="#t-colis">Ouvrir le colis</a> : null}
                <a href="#t-zones">Zones</a>
                <a href="#t-gouvernorats">Gouvernorats</a>
                <a href="#t-poids">Poids</a>
                {retraitActif ? <a href="#t-retrait">Retrait en magasin</a> : null}
                {tr !== undefined ? <a href="#t-transporteur">Transporteur</a> : null}
              </nav>
              {auLivreur && reponseColis === null && modifie ? (
                <p className="rg-formule">
                  <Icone nom="colis" taille={15} />
                  <span>« Puis-je ouvrir le colis avant de payer ? » Vos clients se le demandent avant leur première commande, et votre vitrine n&apos;y répond pas. <a className="btn-lien" href="#t-colis">Y répondre</a></span>
                </p>
              ) : null}
              <Section id="livraison" titre="Le tarif de livraison" description="Ce que paie l'acheteur pour être livré, et par qui.">
                <form action={action} method="post">
                  <input type="hidden" name="section" value="livraison" />
                  <fieldset className="pile rg-corps" disabled={!modifie}>
                    <Alternative
                      nom="livraison.mode_frais" legende="Frais de livraison" valeur={String(v("livraison.mode_frais"))}
                      options={[
                        { valeur: "fixe", titre: "Même tarif partout", aide: "Un seul montant, quel que soit le gouvernorat." },
                        { valeur: "zone", titre: "Tarif par zone", aide: "Grand Tunis, Sahel, Sud… chaque zone son tarif et son délai (ci-dessous)." },
                      ]}
                    />
                    <div className="grille-champs">
                      <div className="champ">
                        <label htmlFor="frais_fixes">Tarif de livraison <span className="discret">TND</span></label>
                        <input id="frais_fixes" name="livraison.frais_fixes_millimes" inputMode="decimal" defaultValue={montantChamp(v("livraison.frais_fixes_millimes"))} placeholder="7,000" />
                        <span className="aide">
                          <span className="rg-si-fixe">Partout en Tunisie.</span>
                          <span className="rg-si-zone">Pour un gouvernorat qui n&apos;est dans aucune zone.</span>
                        </span>
                      </div>
                      <div className="champ">
                        <label htmlFor="seuil">Livraison offerte dès <span className="discret">TND</span></label>
                        <input id="seuil" name="livraison.seuil_gratuite_millimes" inputMode="decimal" defaultValue={montantChamp(v("livraison.seuil_gratuite_millimes"))} placeholder="Jamais" />
                        <span className="aide">D&apos;achats. Vide = jamais offerte.</span>
                      </div>
                    </div>
                    <fieldset className="champ rg-delai-ailleurs">
                      <legend className="rg-etiquette">{e.zones.length ? "Délai partout ailleurs" : "Délai de livraison"} <span className="discret">jours ouvrés, facultatif</span></legend>
                      <input type="hidden" name="champ.livraison.delai_ailleurs" value="1" />
                      <span className="rg-delai-entrees">
                        <input aria-label="Au plus tôt, en jours ouvrés" name="livraison.delai_ailleurs.min" type="number" min={0} max={60} inputMode="numeric" placeholder="2" defaultValue={ailleurs?.min ?? ""} />
                        <span aria-hidden="true">à</span>
                        <input aria-label="Au plus tard, en jours ouvrés" name="livraison.delai_ailleurs.max" type="number" min={0} max={60} inputMode="numeric" placeholder="4" defaultValue={ailleurs?.max ?? ""} />
                      </span>
                      <span className="aide">
                        {e.zones.length ? "Pour les gouvernorats sans zone, ou dont la zone n'a pas de délai." : "Partout en Tunisie. Un délai par région : préparez des zones, plus bas."}
                      </span>
                      {sansSonDelai.length === 0 ? (
                        <span className="aide">Chaque gouvernorat a son délai : la vitrine l&apos;annonce pour toute la Tunisie.</span>
                      ) : sansSonDelai.length === e.gouvernorats.length ? (
                        <span className="aide">Aucun délai pour le moment : la vitrine n&apos;en annonce pas.</span>
                      ) : (
                        <span className="aide rg-sans-delai">
                          <Icone nom="alerte" taille={14} /> Il manque un délai pour {sansSonDelai.length} gouvernorat{sansSonDelai.length > 1 ? "s" : ""} ({sansSonDelai.slice(0, 3).join(", ")}
                          {sansSonDelai.length > 3 ? "…" : ""}). En attendant, la vitrine ne donne que les délais de vos zones, chacun pour ses gouvernorats.
                        </span>
                      )}
                    </fieldset>
                    <fieldset className="champ rg-jours">
                      <legend className="rg-etiquette">Vos jours sans livraison <span className="discret">facultatif</span></legend>
                      <input type="hidden" name="champ.livraison.jours_fermes" value="1" />
                      <span className="aide">Les dates annoncées à l&apos;acheteur les sautent, comme les samedis et les dimanches.</span>
                      {[...fermetures, null, ...(fermetures.length ? [] : [null])].map((f, i) => (
                        <span key={f ? `${f.du}-${f.nom}` : `vide-${i}`} className="rg-jour">
                          <input type="date" name="livraison.jours_fermes.du" aria-label="Premier jour sans livraison" defaultValue={f?.du ?? ""} />
                          <span aria-hidden="true">au</span>
                          <input type="date" name="livraison.jours_fermes.au" aria-label="Dernier jour sans livraison" defaultValue={f?.au ?? ""} />
                          <input type="text" name="livraison.jours_fermes.nom" aria-label="Pourquoi (facultatif)" maxLength={40} defaultValue={f?.nom ?? ""} placeholder="Inventaire" />
                        </span>
                      ))}
                      {fetesProposees.length ? (
                        <span className="rg-fetes">
                          <span className="aide">Les prochaines fêtes, à un jour près (la lune décide) : cochez celles où vous ne livrez pas, corrigez la date ensuite si besoin.</span>
                          {fetesProposees.map((f) => (
                            <label key={f.du} className="rg-actif">
                              <input type="checkbox" name="livraison.jours_fermes.fete" value={`${f.du}/${f.au} ${f.nom}`} /> {f.nom} <span className="discret">{periodeClaire(f)}</span>
                            </label>
                          ))}
                        </span>
                      ) : null}
                      <span className="aide">Pour en retirer un, videz ses dates. Vous fermez aussi ces jours-là ? Dites-le dans <Link href={lien("contact", "contact")}>Horaires d&apos;une période</Link> : la page Contact n&apos;en sait rien.</span>
                    </fieldset>
                    <div className="champ">
                      <label htmlFor="adresse_expediteur">Adresse sur vos bordereaux <span className="discret">(facultatif)</span></label>
                      <input id="adresse_expediteur" name="livraison.adresse_expediteur" defaultValue={texteDe("livraison.adresse_expediteur")} placeholder="Ex. Dépôt Aramex, route de Tunis, Sousse" maxLength={200} />
                      <span className="aide">
                        Où rapporter un colis refusé.{" "}
                        {texteDe("livraison.adresse_expediteur") ? "Vide, " : "Aujourd'hui, "}
                        {v("contact.adresse_visite") === false
                          ? "vos colis portent le nom de la boutique et son téléphone, sans adresse : « On peut venir me voir » est éteint."
                          : "vos colis portent l'adresse du siège. Vous travaillez de chez vous ? Écrivez-en une autre ici, ou éteignez « On peut venir me voir » (Contact et réseaux)."}
                      </span>
                    </div>
                    <div className="champ">
                      <label htmlFor="transporteur">Transporteur <span className="discret">(facultatif)</span></label>
                      <input id="transporteur" name="livraison.transporteur" defaultValue={texteDe("livraison.transporteur")} placeholder="Ex. Aramex, First Delivery…" maxLength={60} />
                      <span className="aide">Affiché à l&apos;acheteur et proposé à l&apos;expédition.</span>
                    </div>
                    <ul className="rg-inters" role="list">
                      <Interrupteur cle="livraison.jours_feries" valeur={v("livraison.jours_feries") !== false} titre="Pas de livraison les jours fériés"
                        aide="Les dates annoncées sautent le 1er janvier, le 20 mars, le 9 avril, le 1er mai, le 25 juillet, le 13 août, le 15 octobre et le 17 décembre. Éteint : votre livreur roule ces jours-là." />
                      <Interrupteur cle="livraison.supplement_poids" valeur={auPoids} titre="Supplément selon le poids du colis"
                        aide="Le supplément de sa tranche (plus bas) s'ajoute au tarif. La livraison offerte reste offerte, supplément compris." />
                      {/* Sans codes promo dans la formule, ce réglage ne parle de rien. */}
                      {promotionsOuvert ? <Interrupteur cle="livraison.seuil_apres_remise" valeur={Boolean(v("livraison.seuil_apres_remise"))}
                        titre="La livraison offerte se juge après le code promo"
                        aide="Éteint : le seuil compte les articles avant la remise d'un code (310 TND d'articles, 20 TND de remise : livraison offerte dès 300). Allumé : il compte ce que le client paie (290 TND : la livraison est payée)." /> : null}
                    </ul>
                  </fieldset>
                  <Pied modifie={modifie} retour={retourDe("livraison")} />
                </form>
              </Section>

              {/* La première question de qui n'a jamais acheté en ligne (alpha, clients N077) : la boutique seule sait y répondre.
                  Au bas du formulaire des tarifs, personne ne l'avait vue : sa carte à elle, annoncée en haut de la page tant qu'elle attend. */}
              {auLivreur ? (
                <Section id="colis" titre="« Puis-je ouvrir le colis avant de payer ? »" retour={retourDe("colis")}
                  etat={reponseColis === null ? <span className="ui-etat ui-etat-point ui-etat-ambre">À répondre</span> : undefined}
                  description="Votre réponse se lit sur la fiche de chaque article, au moment de commander, dans vos questions fréquentes, votre page Livraison et retours et vos conditions de vente.">
                  <form action={action} method="post">
                    <input type="hidden" name="section" value="colis" />
                    <fieldset className="pile rg-corps" disabled={!modifie}>
                      <Alternative
                        nom="livraison.ouvrir_colis" legende="Votre réponse" valeur={reponseColis ?? ""} obligatoire
                        options={[
                          { valeur: "oui", titre: "Oui, devant le livreur", aide: "Le client ouvre, vérifie, puis paie. Mettez-vous d'accord avec votre livreur d'abord." },
                          { valeur: "non", titre: "Non, une fois payé", aide: "Le client peut toujours refuser le colis sans l'ouvrir, et changer d'avis après l'avoir reçu." },
                          { valeur: "non_precise", titre: "Ne pas en parler", aide: "La vitrine n'en dit rien, et cet écran ne vous le demande plus." },
                        ]}
                      />
                    </fieldset>
                    <Pied modifie={modifie} retour={retourDe("colis")} />
                  </form>
                </Section>
              ) : null}

              {/* ---------------- Zones ---------------- */}
              <Section id="zones" retour={retourDe("zones")} titre="Zones de livraison"
                etat={parZone ? <span className="ui-etat ui-etat-point ui-etat-vert">Appliquées</span> : <span className="ui-etat">Non appliquées</span>}
                description={parZone
                  ? "Chaque zone a son tarif et son délai, annoncés à l'acheteur dès qu'il choisit son gouvernorat."
                  : "Préparées ici, leur tarif ne s'applique qu'avec « Tarif par zone » (ci-dessus). Leur délai, lui, est déjà annoncé à l'acheteur."}>
                <details className="rg-pli rg-eteignable" data-reste-ouvert data-eteinte={parZone ? undefined : ""} open={parZone || messages.dans === "zones" ? true : undefined}>
                  <summary className="btn btn-second btn-petit">{e.zones.length ? e.zones.length > 1 ? `Les ${e.zones.length} zones` : "Votre zone" : "Préparer des zones"}</summary>
                  <ul className="rg-zones" role="list">
                    {e.zones.map((z) => (
                      <li key={z.id} className="rg-zone">
                        <form id={`zone-${z.id}`} action={action} method="post">
                          <input type="hidden" name="section" value="zone" />
                          <input type="hidden" name="zone_id" value={z.id} />
                          <fieldset className="rg-zone-champs" disabled={!modifie}>
                            <div className="champ rg-zone-nom">
                              <label htmlFor={`zn-${z.id}`}>Zone</label>
                              <input id={`zn-${z.id}`} name="nom" defaultValue={z.nom} required maxLength={60} />
                            </div>
                            <div className="champ">
                              <label htmlFor={`zf-${z.id}`}>Tarif <span className="discret">TND</span></label>
                              <input id={`zf-${z.id}`} name="frais" inputMode="decimal" defaultValue={formateMontant(z.frais)} required />
                            </div>
                            <div className="champ rg-delai">
                              <span className="rg-etiquette" aria-hidden="true">Délai <span className="discret">jours</span></span>
                              <span className="rg-delai-entrees">
                                <input aria-label={`${z.nom} : délai au plus tôt, en jours`} name="delai_min" type="number" min={0} max={60} defaultValue={z.delai_min ?? ""} />
                                <span aria-hidden="true">à</span>
                                <input aria-label={`${z.nom} : délai au plus tard, en jours`} name="delai_max" type="number" min={0} max={60} defaultValue={z.delai_max ?? ""} />
                              </span>
                            </div>
                            <label className="rg-actif">
                              <input type="checkbox" name="actif" value="1" defaultChecked={z.actif} /> Active
                            </label>
                          </fieldset>
                        </form>
                        <div className="rg-zone-pied">
                          <span className="aide">{z.gouvernorats} gouvernorat{z.gouvernorats > 1 ? "s" : ""}{z.actif ? "" : " · inactive : tarif fixe"}</span>
                          {modifie ? (
                            <span className="rg-zone-gestes">
                              {/* Son rangement (vingt gouvernorats parfois) part avec elle : on demande d'abord (alpha, nadia N053). */}
                              <Confirmation
                                id={`zone-supprimer-${z.id}`}
                                declencheur={<><Icone nom="corbeille" taille={14} /> Supprimer</>}
                                classeDeclencheur="btn btn-fantome btn-petit ph-retirer"
                                etiquette={`Supprimer la zone ${z.nom}`}
                                titre={`Supprimer la zone « ${z.nom} » ?`}
                                texte={`${z.gouvernorats === 0 ? "Aucun gouvernorat n'y est rangé." : `${z.gouvernorats > 1 ? `Ses ${z.gouvernorats} gouvernorats reviennent` : "Son gouvernorat revient"} au tarif fixe, ${formateMontant(tarifFixe)} TND.`} Rien ne l'annule : il faudrait la recréer et tout y ranger de nouveau.${z.actif ? " Pour l'arrêter un moment, décochez plutôt « Active »." : ""}`}
                                action={action}
                                champs={{ section: "zone_supprimer", zone_id: z.id }}
                                bouton="Oui, supprimer la zone"
                              />
                              <button form={`zone-${z.id}`} className="btn btn-second btn-petit">Enregistrer</button>
                            </span>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {e.zones.length === 0 ? <p className="discret rg-vide">Aucune zone pour le moment.</p> : null}
                  {modifie ? (
                    <form action={action} method="post" className="rg-zone-ajout">
                      <input type="hidden" name="section" value="zone" />
                      <div className="champ rg-zone-nom">
                        <label htmlFor="zn-neuve">Nouvelle zone</label>
                        <input id="zn-neuve" name="nom" required maxLength={60} placeholder="Ex. Grand Tunis" />
                      </div>
                      <div className="champ">
                        <label htmlFor="zf-neuve">Tarif <span className="discret">TND</span></label>
                        <input id="zf-neuve" name="frais" inputMode="decimal" required placeholder="7,000" />
                      </div>
                      <div className="champ rg-delai">
                        <span className="rg-etiquette" aria-hidden="true">Délai <span className="discret">jours</span></span>
                        <span className="rg-delai-entrees">
                          <input aria-label="Nouvelle zone : délai au plus tôt, en jours" name="delai_min" type="number" min={0} max={60} placeholder="1" />
                          <span aria-hidden="true">à</span>
                          <input aria-label="Nouvelle zone : délai au plus tard, en jours" name="delai_max" type="number" min={0} max={60} placeholder="3" />
                        </span>
                      </div>
                      <button className="btn btn-second"><Icone nom="plus" taille={14} /> Ajouter la zone</button>
                    </form>
                  ) : null}
                </details>
              </Section>

              {/* ---------------- Gouvernorats ---------------- */}
              <Section id="gouvernorats" retour={retourDe("gouvernorats")} titre="Gouvernorats"
                etat={sansZone ? <span className={`ui-etat${ailleurs && tarifFixe ? "" : " ui-etat-ambre"}`}>{sansZone} au tarif fixe</span> : null}
                description="La zone de chacun des 24 gouvernorats. Sans zone, c'est le tarif de livraison ci-dessus : jamais la gratuité par oubli.">
                <details className="rg-pli" data-reste-ouvert open={parZone || messages.dans === "gouvernorats" ? true : undefined}>
                  <summary className="btn btn-second btn-petit">Les 24 gouvernorats et leur zone</summary>
                  <form action={action} method="post">
                    <input type="hidden" name="section" value="gouvernorats" />
                    <fieldset className="rg-gouvernorats" disabled={!modifie || e.zones.length === 0}>
                      <legend className="sr-only">Zone de chaque gouvernorat</legend>
                      {e.gouvernorats.map((gv) => (
                        <div key={gv.code} className="rg-gouv">
                          <label htmlFor={`g-${gv.code}`}>{gv.nom}</label>
                          <Liste id={`g-${gv.code}`} name={`g.${gv.code}`} className="entree" defaultValue={gv.zone_id ?? ""}>
                            <option value="">Tarif fixe</option>
                            {e.zones.map((z) => <option key={z.id} value={z.id}>{z.nom}</option>)}
                          </Liste>
                        </div>
                      ))}
                    </fieldset>
                    {modifie && e.zones.length ? (
                      <div className="carte-pied">
                        <span className="aide">Seuls les gouvernorats changés sont enregistrés.</span>
                        <button className="btn btn-primaire">Enregistrer les gouvernorats</button>
                      </div>
                    ) : null}
                  </form>
                </details>
              </Section>

              {/* ---------------- Supplément au poids ---------------- */}
              <Section id="poids" retour={retourDe("poids")} titre="Supplément au poids"
                etat={auPoids ? <span className="ui-etat ui-etat-point ui-etat-vert">Appliqué</span> : <span className="ui-etat">Non appliqué</span>}
                description={auPoids
                  ? "Le colis pèse la somme de ses articles ; le supplément de sa tranche s'ajoute au tarif de livraison, annoncé à l'acheteur avant qu'il commande."
                  : "Préparées ici, les tranches ne s'appliquent qu'avec « Supplément selon le poids du colis » (ci-dessus)."}>
                {sansPoids ? (
                  <p className={`message ${auPoids ? "rg-manque" : ""} rg-poids-manque`} role="note">
                    {sansPoids} version{sansPoids > 1 ? "s actives" : " active"} sans poids : {sansPoids > 1 ? "elles comptent" : "elle compte"} pour 0 kg.{" "}
                    <a href={`/gestion/${slug}/produits/saisie?manque=poids`}>{sansPoids > 1 ? `Peser les ${sansPoids} versions sans poids` : "Peser la version sans poids"}</a>
                  </p>
                ) : null}
                <fieldset className="rg-tranches rg-eteignable" data-eteinte={auPoids ? undefined : ""} disabled={!modifie}>
                  <legend className="sr-only">Les tranches de poids</legend>
                  <ul role="list">
                    {e.tranches.map((t, i) => {
                      const avant = i > 0 ? e.tranches[i - 1].jusqu_a_grammes : null;
                      const plage = t.jusqu_a_grammes === null
                        ? (avant ? `Plus de ${kilos(avant)}` : "Tous les colis")
                        : (avant ? `Plus de ${kilos(avant)}, jusqu'à ${kilos(t.jusqu_a_grammes)}` : `Jusqu'à ${kilos(t.jusqu_a_grammes)}`);
                      const nom = libelleTranche(t.jusqu_a_grammes);
                      const f = `tranche-${t.id}`;
                      return (
                        <li key={t.id} className="rg-tranche">
                          <form id={f} action={action} method="post">
                            <input type="hidden" name="section" value="tranche" />
                            <input type="hidden" name="tranche_id" value={t.id} />
                          </form>
                          <span className="rg-tranche-plage">
                            {plage}
                            <span className="aide">{t.supplement ? `+ ${formateMontant(t.supplement)} TND` : "Sans supplément"}</span>
                          </span>
                          <span className="rg-borne">
                            jusqu&apos;à
                            <input form={f} className="entree" name="jusqu_a" inputMode="decimal" defaultValue={kilosChamp(t.jusqu_a_grammes)}
                              placeholder="au-delà" aria-label={`Tranche ${nom} : poids maximal, en kg (vide : au-delà)`} />
                            kg
                          </span>
                          <span className="rg-borne rg-borne-tnd">
                            +
                            <input form={f} className="entree" name="supplement" inputMode="decimal" defaultValue={formateMontant(t.supplement)} required
                              aria-label={`Tranche ${nom} : supplément, en TND`} />
                            TND
                          </span>
                          {modifie ? (
                            <span className="rg-tranche-gestes">
                              <button form={f} className="btn btn-second btn-petit">Enregistrer</button>
                              <Confirmation
                                id={`tranche-supprimer-${t.id}`}
                                declencheur={<Icone nom="corbeille" taille={15} />}
                                classeDeclencheur="btn-icone ph-retirer"
                                etiquette={`Supprimer la tranche ${nom}`}
                                titre={`Supprimer la tranche « ${nom} » ?`}
                                texte="Un colis de ce poids suivra la tranche d'après, ou la dernière s'il n'y en a plus."
                                action={action}
                                champs={{ section: "tranche_supprimer", tranche_id: t.id }}
                                bouton="Oui, supprimer la tranche"
                              />
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                    {modifie && e.tranches.length < 12 ? (
                      <li className="rg-tranche rg-tranche-ajout">
                        <form id="tranche-neuve" action={action} method="post">
                          <input type="hidden" name="section" value="tranche" />
                        </form>
                        <span className="rg-tranche-plage">
                          Nouvelle tranche
                          <span className="aide">« jusqu&apos;à » vide : au-delà de toutes.</span>
                        </span>
                        <span className="rg-borne">
                          jusqu&apos;à
                          <input id="tj-neuve" form="tranche-neuve" className="entree" name="jusqu_a" inputMode="decimal" placeholder={dernier ? "au-delà" : "5"}
                            aria-label="Nouvelle tranche : poids maximal, en kg (vide : au-delà)" />
                          kg
                        </span>
                        <span className="rg-borne rg-borne-tnd">
                          +
                          <input id="ts-neuve" form="tranche-neuve" className="entree" name="supplement" inputMode="decimal" required placeholder="3,000"
                            aria-label="Nouvelle tranche : supplément, en TND" />
                          TND
                        </span>
                        <span className="rg-tranche-gestes">
                          <button form="tranche-neuve" className="btn btn-second btn-petit"><Icone nom="plus" taille={14} /> Ajouter la tranche</button>
                        </span>
                      </li>
                    ) : null}
                  </ul>
                </fieldset>
                {e.tranches.length === 0 ? (
                  <p className="aide rg-fixe mt-4">
                    <Icone nom="colis" taille={14} /> Par exemple : jusqu&apos;à 5 kg sans supplément, jusqu&apos;à 20 kg + 3,000 TND, au-delà + 8,000 TND.
                  </p>
                ) : dernier && dernier.jusqu_a_grammes !== null ? (
                  <p className="aide rg-fixe mt-4">
                    <Icone nom="alerte" taille={14} /> Plus lourd que {kilos(dernier.jusqu_a_grammes)} : le supplément de la dernière tranche s&apos;applique.
                  </p>
                ) : null}
              </Section>

              {/* ---------------- Retrait en magasin (module) ---------------- */}
              {retraitActif ? (
                <Section id="retrait" titre="Retrait en magasin"
                  description="L'acheteur commande en ligne et vient chercher sa commande au comptoir : gratuit, payé au retrait.">
                  {magasins.length ? (
                    <div className="rg-corps pile">
                      <p>Vos clients choisissent où retirer leur commande : {magasins.map((m) => `${m.nom} (${m.ville})`).join(", ")}. L&apos;adresse, les horaires et les délais de chaque magasin se règlent sur le lieu.</p>
                      <p><Link className="btn btn-second btn-petit" href={`/gestion/${slug}/stock/lieux`}>Régler les magasins</Link></p>
                    </div>
                  ) : (
                  <form action={action} method="post">
                    <input type="hidden" name="section" value="retrait" />
                    {/* Plusieurs magasins : c'est sur chaque lieu que ça se règle, et on le cherche ici (alpha, Mourad N044). */}
                    {v("stock.lieux") ? (
                      <p className="message rg-plusieurs" role="note">
                        <span><b>Plusieurs magasins ?</b> Chacun s&apos;ouvre au retrait sur son lieu, avec son adresse, ses horaires et ses délais : <Link href={`/gestion/${slug}/stock/lieux`}>ouvrir vos lieux</Link>. L&apos;adresse ci-dessous sert tant qu&apos;aucun lieu n&apos;est ouvert.</span>
                      </p>
                    ) : (
                      <p className="aide rg-plusieurs">Plusieurs magasins ? Rangez d&apos;abord votre stock par lieu (<Link href={`/gestion/${slug}/reglages/stock`}>Stock et achats</Link>) : vos clients choisiront où retirer leur commande.</p>
                    )}
                    <fieldset className="pile rg-corps" disabled={!modifie}>
                      {retraitIncomplet ? (
                        <p className="message rg-manque" role="note">
                          Sans l&apos;adresse et la ville du magasin, la vitrine ne propose pas encore le retrait.
                        </p>
                      ) : null}
                      <div className="grille-champs">
                        <div className="champ">
                          <label htmlFor="retrait_adresse">Adresse du magasin</label>
                          <input id="retrait_adresse" name="retrait.adresse" defaultValue={texteDe("retrait.adresse")} maxLength={200} placeholder="Ex. Route de Tunis, km 3" />
                        </div>
                        <div className="champ">
                          <label htmlFor="retrait_ville">Ville</label>
                          <input id="retrait_ville" name="retrait.ville" defaultValue={texteDe("retrait.ville")} maxLength={80} placeholder="Ex. Sfax" />
                        </div>
                      </div>
                      <div className="champ">
                        <label htmlFor="retrait_horaires">Horaires d&apos;ouverture</label>
                        <input id="retrait_horaires" name="retrait.horaires" defaultValue={texteDe("retrait.horaires")} maxLength={200} placeholder="Du lundi au samedi, de 8 h à 18 h" />
                        <span className="aide">Affichés à la commande et sur sa page de suivi. Ils changent pour le ramadan ou l&apos;été ? Une seule fois, pour tout : <Link href={lien("contact", "contact")}>Horaires d&apos;une période</Link>.</span>
                      </div>
                      <div className="champ rg-court">
                        <label htmlFor="retrait_delai">Prête en</label>
                        <span className="rg-unite">
                          <input id="retrait_delai" name="retrait.delai_heures" type="number" min={1} max={720} inputMode="numeric" defaultValue={Number(v("retrait.delai_heures") ?? 24)} />
                          <span>heures</span>
                        </span>
                        <span className="aide">Le temps de préparer une commande confirmée. L&apos;acheteur lit : « {t.commande.pretSous(Number(v("retrait.delai_heures") ?? 24))} ».</span>
                      </div>
                    </fieldset>
                    <Pied modifie={modifie} retour={retourDe("retrait")} />
                  </form>
                  )}
                </Section>
              ) : null}
            </>
          ) : null}

          {/* ---------------- Paiement ---------------- */}
          {groupe === "paiement" ? (
            <Section id="paiement" titre="Les moyens de paiement" description="Toujours au moins un moyen de paiement actif.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="paiement" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <legend className="sr-only">Moyens de paiement</legend>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="paiement.cod_actif" valeur={Boolean(v("paiement.cod_actif"))} titre="Paiement à la livraison"
                      aide="L'acheteur paie le livreur en espèces." />
                    {konnect?.module_actif && k?.compte ? (
                      <Interrupteur cle="paiement.konnect_actif" valeur={Boolean(konnect.valeur)} titre="Paiement en ligne (Konnect)"
                        aide={`Carte bancaire, e-dinar ou portefeuille, sur votre compte Konnect${k.compte.mode === "essai" ? " (mode essai : aucun argent réel)" : ""}.`} />
                    ) : konnect?.module_actif ? (
                      <li className="rg-inter rg-indispo">
                        <span className="rg-inter-rang">
                          <span className="rg-inter-texte">
                            <b>Paiement en ligne (Konnect)</b>
                            <span className="aide">{k ? "Branchez d'abord votre compte Konnect, ci-dessous." : "Le propriétaire ou un administrateur branche le compte Konnect de la boutique."}</span>
                          </span>
                          <span className="rg-bascule">
                            <input type="checkbox" disabled aria-label="Paiement en ligne (Konnect), compte à brancher" />
                            <span className="rg-piste" aria-hidden="true" />
                          </span>
                        </span>
                      </li>
                    ) : (
                      <li className="rg-inter rg-indispo">
                        <span className="rg-inter-rang">
                          <span className="rg-inter-texte">
                            <b>Paiement en ligne (Konnect) <span className="ui-etat">Sur demande</span></b>
                            <span className="aide">SkanEcom l&apos;allume pour votre boutique ; vous branchez ensuite ici votre propre compte Konnect.</span>
                          </span>
                          <span className="rg-bascule">
                            <input type="checkbox" disabled aria-label="Paiement en ligne (Konnect), non disponible" />
                            <span className="rg-piste" aria-hidden="true" />
                          </span>
                        </span>
                      </li>
                    )}
                    {/* Une affaire de comptes professionnels : sans ce module, le réglage n'a personne à servir. */}
                    {echeance?.module_actif ? (
                      <Interrupteur cle="paiement.echeance" valeur={Boolean(echeance.valeur)} titre="Chèque, virement ou traite, à échéance (professionnels)"
                        aide="Vous l'accordez client par client, sur sa fiche, un devis ou une commande : comptant, à 30 ou 60 jours, à une date. Le livreur n'encaisse rien ; vous notez le chèque ou le virement reçu dans « Encaissements ». Rien ne change pour vos autres clients." />
                    ) : null}
                  </ul>
                  {/* Le client lisait sa date dans l'e-mail de livraison, puis plus rien (alpha, clients N080) : éteint d'office. */}
                  {rappelEcheance?.module_actif ? (
                    <div className="champ rg-court rg-cible" id="rappel-echeance">
                      <label htmlFor="rappel_echeance_jours">Rappeler l&apos;échéance par e-mail <span className="facultatif">jours avant</span></label>
                      <span className="rg-unite">
                        <input id="rappel_echeance_jours" name="paiement.rappel_echeance_jours" type="number" min={0} max={30} inputMode="numeric" defaultValue={Number(v("paiement.rappel_echeance_jours") ?? 0)} aria-describedby="rappel_echeance_aide" />
                        <span>jours</span>
                      </span>
                      <span id="rappel_echeance_aide" className="aide">
                        0 = aucun rappel. Sinon, le client qui règle plus tard reçoit un e-mail ce nombre de jours avant sa date, et un autre le lendemain si rien n&apos;est réglé. Jamais deux fois pour la même date.
                        {v("commande.courriels_client") ? null : <> Les e-mails au client sont coupés pour l&apos;instant : rien ne partira avant de <a className="lien" href={lien("commandes")}>les allumer</a>.</>}
                      </span>
                    </div>
                  ) : null}
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("paiement")} />
              </form>
            </Section>
          ) : null}
          {groupe === "livraison" && tr !== undefined ? (
            <Section id="transporteur" titre="Transporteur connecté" retour={retourDe("transporteur")}
              etat={tr ? <span className={tr.mode === "reel" ? "ui-etat ui-etat-point ui-etat-vert" : "ui-etat ui-etat-point ui-etat-ambre"}>{tr.mode === "reel" ? "Réel" : "Essai"}</span> : null}
              description="Avec votre compte chez un transporteur, « Créer le colis » sur une commande à préparer le crée chez lui et relève le numéro de suivi. Sans transporteur branché, rien ne change : vous l'écrivez à la main.">
              <CompteTransporteur t={tr} simulation={simulation} action={`/gestion/${slug}/reglages/transporteur`} assistance={`/gestion/${slug}/assistance/nouveau`} />
            </Section>
          ) : null}
          {groupe === "paiement" && k ? (
            <Section id="konnect" titre="Votre compte Konnect" retour={retourDe("konnect")}
              etat={k.compte ? <span className={k.compte.mode === "reel" ? "ui-etat ui-etat-point ui-etat-vert" : "ui-etat ui-etat-point ui-etat-ambre"}>{k.compte.mode === "reel" ? "Réel" : "Essai"}</span> : null}
              description="Votre compte, votre argent : l'acheteur paie directement sur votre compte Konnect, SkanEcom ne voit jamais l'argent passer.">
              <CompteKonnect k={k} action={`/gestion/${slug}/reglages/konnect`} />
            </Section>
          ) : null}

          {/* ---------------- Fonctions de la vitrine ---------------- */}
          {groupe === "vitrine" ? (
            <Section id="vitrine" titre="Ce que la vitrine propose"
              description={`${compteAllumees(allumees, possibles.length, possibles.length < fonctions.length)}. Chacune s'allume ou se coupe ici, la vitrine suit aussitôt.`}>
              <form action={action} method="post">
                <input type="hidden" name="section" value="vitrine" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <h3 className="rg-sous-titre">Pour trouver une pièce</h3>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="catalogue.recherche_phrase" ferme={ferme("catalogue.recherche_phrase")} valeur={Boolean(v("catalogue.recherche_phrase"))} titre="Recherche en phrase"
                      aide="« Valise cabine noire à moins de 200 dinars » : la recherche en tire le rayon, la taille, la couleur et le prix, les montre au client et filtre d'après eux. Elle ne comprend que vos rayons et vos versions ; le client peut toujours chercher mot pour mot." />
                  </ul>
                  <h3 className="rg-sous-titre">Sur les fiches et les cartes</h3>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="catalogue.afficher_prix_barres" ferme={ferme("catalogue.afficher_prix_barres")} valeur={Boolean(v("catalogue.afficher_prix_barres"))} titre="Afficher les prix barrés"
                      aide="L'ancien prix, barré, à côté du prix payé, pour les versions qui en ont un." />
                    <Interrupteur cle="catalogue.ajout_carte" ferme={ferme("catalogue.ajout_carte")} valeur={Boolean(v("catalogue.ajout_carte"))} titre="Ajouter au panier depuis la carte"
                      aide="Un « + » sur la photo de chaque carte met la pièce au panier sans ouvrir sa fiche ; s'il y a un choix (taille, couleur, format : huit au plus), il se fait sur la photo." />
                    <Interrupteur cle="catalogue.marque_carte" ferme={ferme("catalogue.marque_carte")} valeur={Boolean(v("catalogue.marque_carte"))} titre="Marque sur les cartes"
                      aide="La marque de chaque pièce, en petit au-dessus de son nom, dans les rayons et sur l'accueil. Pour une boutique qui vend plusieurs marques." />
                    <Interrupteur cle="catalogue.filtres_rapides" ferme={ferme("catalogue.filtres_rapides")} valeur={Boolean(v("catalogue.filtres_rapides"))} titre="Filtre rapide au-dessus des listes"
                      aide="La pointure, la taille ou le format, en pastilles au-dessus de chaque rayon : un geste pour ne voir que sa pointure, sans ouvrir les filtres. (Les structures Éditoriale, Bento, Immersif.)" />
                    <Interrupteur cle="catalogue.guide_pointures" ferme={ferme("catalogue.guide_pointures")} valeur={Boolean(v("catalogue.guide_pointures"))} titre="Guide des pointures"
                      aide="Sur la fiche d'un soulier (une version « pointure »), sous le choix de la pointure : la longueur de pied de chaque pointure, et comment se mesurer." />
                    <Interrupteur cle="catalogue.achetes_ensemble" ferme={ferme("catalogue.achetes_ensemble")} valeur={Boolean(v("catalogue.achetes_ensemble"))} titre="Souvent achetés ensemble"
                      aide="Sous la fiche et dans le tiroir du panier, les pièces que vos clients prennent avec celle-ci, d'après les commandes des six derniers mois." />
                    <Interrupteur cle="catalogue.favoris" ferme={ferme("catalogue.favoris")} valeur={Boolean(v("catalogue.favoris"))} titre="Les favoris"
                      aide="Un cœur sur les cartes et les fiches, et « Mes favoris » ; un client connecté les retrouve partout. Le catalogue dit combien aiment chaque pièce, jamais qui." />
                    <Interrupteur cle="vitrine.partage" ferme={ferme("vitrine.partage")} valeur={Boolean(v("vitrine.partage"))} titre="Partager une fiche"
                      aide="Un bouton « Partager » : au téléphone, la feuille de partage (WhatsApp, Messenger…) ; sur ordinateur, WhatsApp, Facebook ou le lien à copier." />
                  </ul>
                  <h3 className="rg-sous-titre">Quand une pièce est épuisée</h3>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="catalogue.prevenir_retour" ferme={ferme("catalogue.prevenir_retour")} valeur={Boolean(v("catalogue.prevenir_retour"))} titre="Prévenir du retour d'une pièce épuisée"
                      aide="La fiche propose « Prévenez-moi de son retour » ; quand le stock revient, l'écran Réassort dit qui prévenir, message prêt." />
                    <Interrupteur cle="catalogue.precommandes" ferme={ferme("catalogue.precommandes")} valeur={Boolean(v("catalogue.precommandes"))} titre="Précommandes sur arrivage"
                      aide="Une pièce épuisée qu'un arrivage annoncé apporte (Catalogue → Arrivages) se commande déjà, avec sa date prévue. Rien n'est encaissé avant : la commande part à la réception." />
                  </ul>
                  <h3 className="rg-sous-titre">Faire revenir les visiteurs</h3>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="vitrine.lettre" ferme={ferme("vitrine.lettre")} valeur={Boolean(v("vitrine.lettre"))} titre="Lettre d'information"
                      aide="Au pied de chaque page, l'inscription : la personne coche son accord, puis le confirme par le lien reçu par e-mail. Il faut un expéditeur d'e-mails branché.">
                      <div className="champ rg-inter-suite">
                        <label htmlFor="lettre-accroche">Accroche de la lettre <span className="discret">(facultatif)</span></label>
                        <input id="lettre-accroche" name="vitrine.lettre_accroche" defaultValue={texteDe("vitrine.lettre_accroche")} maxLength={140}
                          placeholder="Les nouveautés et les arrivages, dans votre boîte." />
                      </div>
                    </Interrupteur>
                    <Interrupteur cle="vitrine.statistiques" ferme={ferme("vitrine.statistiques")} valeur={Boolean(v("vitrine.statistiques"))} titre="Mesure d'audience"
                      aide="Les visites dans l'écran Visites : combien, d'où, sur quel appareil, et combien commandent. Sans cookie ni donnée personnelle : rien à faire accepter." />
                    <Interrupteur cle="vitrine.installable" ferme={ferme("vitrine.installable")} valeur={Boolean(v("vitrine.installable"))} titre="Installable sur le téléphone"
                      aide="Vos clients ajoutent la boutique à l'écran d'accueil de leur téléphone, avec votre icône, comme une application. Il faut l'icône d'onglet (Éditeur de la vitrine → Marque)." />
                  </ul>
                  <h3 className="rg-sous-titre">En tête du site</h3>
                  <ChampsAnnonce annonce={texteDe("vitrine.annonce")} jusquau={texteDe("vitrine.annonce_jusquau")} />
                  <div className="champ">
                    <label htmlFor="revendeur">Revendeur officiel <span className="discret">(facultatif)</span></label>
                    <input id="revendeur" name="catalogue.revendeur_officiel" defaultValue={texteDe("catalogue.revendeur_officiel")} maxLength={80} placeholder="Ex. Revendeur officiel Atelier Pro" />
                    <span className="aide">En tête de la vitrine et sur les fiches produit, si la marque vous a agréé.</span>
                  </div>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("vitrine")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Contact et réseaux ---------------- */}
          {groupe === "contact" ? (
            <Section id="contact" titre="Vous joindre" description="Sur la page Contact, au pied de page, et sur chaque fiche d'un site vitrine.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="contact" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="whatsapp">WhatsApp</label>
                      <input id="whatsapp" name="contact.whatsapp" inputMode="tel" defaultValue={texteDe("contact.whatsapp")} placeholder="21612345678" />
                      <span className="aide">Indicatif compris ; un numéro à 8 chiffres reçoit le 216.</span>
                    </div>
                    <div className="champ">
                      <label htmlFor="telephone">Téléphone de la boutique</label>
                      <input id="telephone" name="contact.telephone" inputMode="tel" defaultValue={telephoneLisible(texteDe("contact.telephone"))} placeholder="71 234 567" />
                      <span className="aide">Affiché sur la vitrine.</span>
                    </div>
                  </div>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="vitrine.whatsapp_flottant" ferme={ferme("vitrine.whatsapp_flottant")} valeur={Boolean(v("vitrine.whatsapp_flottant"))} titre="Bouton WhatsApp sur toutes les pages"
                      aide="Un rond vert en bas de l'écran ouvre la conversation avec votre numéro WhatsApp (jamais pendant la commande)." />
                    <Interrupteur cle="vitrine.formulaire_contact" ferme={ferme("vitrine.formulaire_contact")} valeur={Boolean(v("vitrine.formulaire_contact"))} titre="Formulaire de contact"
                      aide="Sur la page Contact, dans la section « Contact » de l'accueil et sur chaque fiche d'un site vitrine : nom, téléphone ou e-mail, le message. Allumé, l'écran « Demandes » paraît au menu : chaque demande y arrive, et par e-mail au propriétaire et aux administrateurs.">
                      <div className="champ rg-inter-suite">
                        <label htmlFor="contact-sujets">Objets proposés <span className="discret">(facultatif)</span></label>
                        <textarea id="contact-sujets" name="vitrine.contact_sujets" rows={6} defaultValue={texteDe("vitrine.contact_sujets")}
                          placeholder={"Appartement\nVilla\nCafé ou restaurant"} aria-describedby="contact-sujets-aide" />
                        <span className="aide" id="contact-sujets-aide">Un par ligne, six au plus : le visiteur choisit l&apos;objet de sa demande. Vide : le message seul.</span>
                      </div>
                    </Interrupteur>
                  </ul>
                  <ul className="rg-inters" role="list">
                    <Interrupteur cle="contact.adresse_visite" valeur={v("contact.adresse_visite") !== false} titre="On peut venir me voir à cette adresse"
                      aide={`${texteDe("legal.adresse") ? `« ${texteDe("legal.adresse")} »` : "L'adresse du siège (Informations légales)"} paraît sur la page Contact, avec « Voir l'itinéraire ». Vous vendez de chez vous ? Éteignez : elle ne reste que là où la loi la demande (mentions légales, conditions de vente, confidentialité), et vos colis ne la portent plus.${retraitActif && texteDe("retrait.adresse") ? " Votre magasin de retrait, lui, reste sur la page Contact." : ""}`} />
                  </ul>
                  <div className="champ">
                    <label htmlFor="horaires">Horaires du service client <span className="discret">(facultatif)</span></label>
                    <input id="horaires" name="contact.horaires" defaultValue={texteDe("contact.horaires")} maxLength={160} placeholder="Ex. Du lundi au samedi, de 9 h à 19 h" />
                    <span className="aide">Vos horaires de tous les jours. {ouSontLesHoraires(v("vitrine.site_vitrine") === true).tousLesJours}</span>
                  </div>
                  <HorairesPeriode fermetures={fermetures} siteVitrine={v("vitrine.site_vitrine") === true} periode={periodeDe(horairesEcrits)} ecrits={horairesEcrits} autres={autresHoraires(`/gestion/${slug}`, horairesEcrits, retraitActif, magasins)} />
                  <h3 className="rg-sous-titre">Réseaux sociaux</h3>
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="instagram">Instagram <span className="discret">(facultatif)</span></label>
                      <input id="instagram" name="contact.instagram" defaultValue={texteDe("contact.instagram")} maxLength={500} placeholder="@votre.boutique" />
                    </div>
                    <div className="champ">
                      <label htmlFor="facebook">Facebook <span className="discret">(facultatif)</span></label>
                      <input id="facebook" name="contact.facebook" defaultValue={texteDe("contact.facebook")} maxLength={500} placeholder="votre.boutique" />
                    </div>
                    <div className="champ">
                      <label htmlFor="tiktok">TikTok <span className="discret">(facultatif)</span></label>
                      <input id="tiktok" name="contact.tiktok" defaultValue={texteDe("contact.tiktok")} maxLength={500} placeholder="@votre.boutique" />
                    </div>
                  </div>
                  <span className="aide rg-aide-reseaux">Votre compte (« @votre.boutique »), ou le lien que l&apos;application donne avec « Partager le profil » : collez-le tel quel. Au pied de page et sur la page Contact.</span>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("contact")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Service client (modules SAV, avis) ---------------- */}
          {groupe === "service" ? (
            <>
              {!savActif && !avisActif ? (
                <p className="message">Ni le service après-vente ni les avis clients ne sont ouverts pour la boutique : demandez-les à SkanEcom.</p>
              ) : null}
              {savActif ? (
                <Section id="sav" titre="Service après-vente"
                  description="Vos clients signalent un problème sur un article livré depuis « Mes commandes » ; vous traitez la demande dans SAV.">
                  <form action={action} method="post">
                    <input type="hidden" name="section" value="sav" />
                    <fieldset className="pile rg-corps" disabled={!modifie}>
                      <div className="champ rg-court">
                        <label htmlFor="garantie">Garantie annoncée</label>
                        <span className="rg-unite">
                          <input id="garantie" name="sav.garantie_mois" type="number" min={0} max={120} inputMode="numeric" defaultValue={Number(v("sav.garantie_mois") ?? 0)} />
                          <span>mois</span>
                        </span>
                        <span className="aide">{typographie(`Sur la vitrine (« Garantie ${Number(v("sav.garantie_mois") ?? 0) || 12} mois ») et sur chaque demande : encore couverte ou non. 0 = la garantie légale et celle du fabricant, sans durée annoncée.`)}</span>
                      </div>
                      <p className="aide rg-fixe">
                        <Icone nom="outil" taille={14} /> <span><a href={`/gestion/${slug}/sav`}>Les demandes des clients</a> : à rappeler, en cours, closes.</span>
                      </p>
                    </fieldset>
                    <Pied modifie={modifie} retour={retourDe("sav")} />
                  </form>
                </Section>
              ) : null}
              {avisActif ? (
                <Section id="avis" titre="Avis clients"
                  description="Seul un client livré note l'article reçu, depuis « Mes commandes » ; vous publiez, écartez ou répondez dans Avis.">
                  <form action={action} method="post">
                    <input type="hidden" name="section" value="avis" />
                    <fieldset className="pile rg-corps" disabled={!modifie}>
                      <Alternative
                        nom="avis.moderation" legende="Quand un client donne son avis" valeur={String(v("avis.moderation") ?? "a_priori")}
                        options={[
                          { valeur: "a_priori", titre: "Relu avant publication", conseil: "Conseillé", aide: "L'avis attend votre relecture dans Avis ; rien ne paraît sans vous." },
                          { valeur: "automatique", titre: "Publié aussitôt", aide: "L'avis paraît tout de suite sur la fiche ; vous pouvez l'écarter ensuite." },
                        ]}
                      />
                      <ul className="rg-inters" role="list">
                        <Interrupteur cle="avis.photos" valeur={Boolean(v("avis.photos"))} titre="Photos dans les avis"
                          aide="Avec son avis, le client joint jusqu'à trois photos de l'article reçu ; elles paraissent avec lui, et vous pouvez en retirer une." />
                        <Interrupteur cle="avis.invitation" valeur={Boolean(v("avis.invitation"))} titre="Inviter à donner son avis"
                          aide="Le message de livraison — l'e-mail, ou le SMS si vous les envoyez — invite le client à dire ce qu'il pense de sa commande, depuis son compte. Plus d'avis de vrais clients : des étoiles dans Google, et la confiance du prochain acheteur." />
                      </ul>
                      <p className="aide rg-fixe">
                        <Icone nom="etoile" taille={14} /> <span><a href={`/gestion/${slug}/avis`}>Les avis des clients</a> : à relire, publiés, écartés.</span>
                      </p>
                    </fieldset>
                    <Pied modifie={modifie} retour={retourDe("avis")} />
                  </form>
                </Section>
              ) : null}
            </>
          ) : null}

          {/* ---------------- Publicité ---------------- */}
          {groupe === "publicite" ? (
            <Section id="publicite" titre="Vos pixels"
              description="Pour savoir ce que rapportent vos publicités Facebook, Instagram et TikTok : la vitrine envoie à votre pixel les pages vues, les fiches regardées, les ajouts au panier et les commandes.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="publicite" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <div className="grille-champs">
                    {ferme("pub.pixel_meta") !== undefined ? (
                      <Verrou element="div" titre="Pixel Meta" formule={ferme("pub.pixel_meta")!} aide="Facebook et Instagram : ce que rapportent vos publicités." />
                    ) : <div className="champ">
                      <label htmlFor="pixel-meta">Pixel Meta <span className="discret">(facultatif)</span></label>
                      <input id="pixel-meta" name="pub.pixel_meta" inputMode="numeric" autoComplete="off" spellCheck={false}
                        defaultValue={texteDe("pub.pixel_meta")} maxLength={40} placeholder="Ex. 1234567890123456" aria-describedby="pixel-meta-aide" />
                      <span className="aide" id="pixel-meta-aide">Gestionnaire d&apos;événements de Meta → Sources de données : le numéro sous le nom du pixel. Pour Facebook et Instagram.</span>
                    </div>}
                    {ferme("pub.pixel_tiktok") !== undefined ? (
                      <Verrou element="div" titre="Pixel TikTok" formule={ferme("pub.pixel_tiktok")!} aide="Ce que rapportent vos publicités TikTok." />
                    ) : <div className="champ">
                      <label htmlFor="pixel-tiktok">Pixel TikTok <span className="discret">(facultatif)</span></label>
                      <input id="pixel-tiktok" name="pub.pixel_tiktok" autoComplete="off" spellCheck={false} autoCapitalize="characters"
                        defaultValue={texteDe("pub.pixel_tiktok")} maxLength={40} placeholder="Ex. C4ABCDEFGHIJ12345678" aria-describedby="pixel-tiktok-aide" />
                      <span className="aide" id="pixel-tiktok-aide">TikTok Ads Manager → Gestionnaire d&apos;événements : l&apos;identifiant du pixel (« ID »).</span>
                    </div>}
                  </div>
                  <p className="aide rg-pixels-accord">
                    Rien n&apos;est envoyé sans l&apos;accord du visiteur : un bandeau le lui demande, « Refuser » aussi visible qu&apos;« Accepter », et il change d&apos;avis depuis le pied de page. La politique de confidentialité le dit. Vide : aucun pixel, aucun bandeau.
                  </p>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("publicite")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Référencement ---------------- */}
          {groupe === "referencement" ? (
            <>
              <Section id="referencement" titre="Être trouvé"
                description="Votre vitrine est déjà lisible par Google : son plan, ses fiches avec prix et stock, ses avis. Reste à la lui déclarer — une fois — et à lui donner vos produits.">
                <form action={action} method="post">
                  <input type="hidden" name="section" value="referencement" />
                  <fieldset className="pile rg-corps" disabled={!modifie}>
                    {etatSeo && etatSeo.total > 0 ? (
                      <p className="rg-fixe rg-seo-etat">
                        <Icone nom={etatSeo.pretes === etatSeo.total ? "succes" : "jauge"} taille={15} />
                        <span><b>{etatSeo.pretes} fiche{etatSeo.pretes > 1 ? "s" : ""} sur {etatSeo.total}</b> {etatSeo.pretes > 1 ? "sont complètes" : "est complète"} pour Google (photo, description, marque).{" "}
                          <Link href={`/gestion/${slug}/produits/referencement`}>Voir ce qui manque</Link></span>
                      </p>
                    ) : null}
                    <h3 className="rg-sous-titre">Comment la boutique se présente</h3>
                    <div className="pf-google" aria-label="Aperçu de la boutique dans Google">
                      <span className="pf-google-adresse">{vitrineSeo?.replace(/^https?:\/\//, "") ?? "votre-boutique.tn"}</span>
                      <span className="pf-google-titre">{texteDe("seo.titre") || presentationSeo?.titre || boutique.nom}</span>
                      <span className="pf-google-texte">{texteDe("seo.description") || presentationSeo?.description || ""}</span>
                    </div>
                    <div className="champ">
                      <label htmlFor="seo-titre">Titre dans Google <span className="discret">(facultatif, 60 caractères conseillés)</span></label>
                      <input id="seo-titre" name="seo.titre" defaultValue={texteDe("seo.titre")} maxLength={70}
                        placeholder={presentationSeo?.titre || boutique.nom} aria-describedby="seo-titre-aide" />
                      <span className="aide" id="seo-titre-aide">Le nom de la boutique, et ce qu&apos;elle vend : « Maymar — valises et bagages en Tunisie ».</span>
                    </div>
                    <div className="champ">
                      <label htmlFor="seo-description">Description dans Google <span className="discret">(facultatif, 150 caractères conseillés)</span></label>
                      <textarea id="seo-description" name="seo.description" rows={2} maxLength={200} defaultValue={texteDe("seo.description")}
                        placeholder={presentationSeo?.description || ""} aria-describedby="seo-description-aide" />
                      <span className="aide" id="seo-description-aide">Une ou deux phrases à vous : ce que vous vendez, ce qui vous distingue, où vous livrez. C&apos;est aussi le texte d&apos;un lien partagé sur WhatsApp.</span>
                    </div>
                    <h3 className="rg-sous-titre">Prouver que la boutique est à vous</h3>
                    <div className="grille-champs">
                      <div className="champ">
                        <label htmlFor="seo-google">Code de validation Google <span className="discret">(facultatif)</span></label>
                        <input id="seo-google" name="seo.google_verification" autoComplete="off" spellCheck={false}
                          defaultValue={texteDe("seo.google_verification")} maxLength={400} placeholder="Collez la balise ou son code" aria-describedby="seo-google-aide" />
                        <span className="aide" id="seo-google-aide">Google Search Console → Ajouter une propriété → « Préfixe de l&apos;URL » → méthode « Balise HTML ». Collez la balise entière : seul son code est gardé.</span>
                      </div>
                      <div className="champ">
                        <label htmlFor="seo-bing">Code de validation Bing <span className="discret">(facultatif)</span></label>
                        <input id="seo-bing" name="seo.bing_verification" autoComplete="off" spellCheck={false}
                          defaultValue={texteDe("seo.bing_verification")} maxLength={400} placeholder="Collez la balise ou son code" aria-describedby="seo-bing-aide" />
                        <span className="aide" id="seo-bing-aide">Bing Webmaster Tools → méthode « Balise meta ». Bing nourrit aussi ChatGPT et Copilot. Plus simple : « Importer depuis Google Search Console », sans code.</span>
                      </div>
                    </div>
                    {/* Google Search Console, relevée chaque jour par SkanEcom (migration …_search_console). */}
                    <h3 className="rg-sous-titre">Ce que Google voit de la boutique</h3>
                    <p className="rg-fixe rg-seo-etat">
                      <Icone nom="graphique" taille={15} />
                      <span>Apparitions, clics, position, recherches, pages indexées : relevés chaque jour dans Google Search Console.{" "}
                        <Link href={`/gestion/${slug}/google`}>Votre boutique dans Google</Link></span>
                    </p>
                    <ul className="rg-inters" role="list">
                      <Interrupteur cle="seo.rapport_mensuel" ferme={ferme("seo.rapport_mensuel")} valeur={Boolean(v("seo.rapport_mensuel"))} titre="Le rapport mensuel par e-mail"
                        aide="Au début de chaque mois, le propriétaire reçoit les chiffres de Google du mois écoulé, comparés au mois d'avant. Seulement s'ils ont été relevés : sans relevé, aucun e-mail." />
                    </ul>
                    <div className="champ">
                      <label htmlFor="seo-propriete">Propriété Search Console <span className="discret">(facultatif)</span></label>
                      <input id="seo-propriete" name="seo.search_console_propriete" autoComplete="off" spellCheck={false}
                        defaultValue={texteDe("seo.search_console_propriete")} maxLength={300} placeholder={vitrineSeo ? `sc-domain:${vitrineSeo.replace(/^https?:\/\/(www\.)?/, "").replace(/[:/].*$/, "")}` : "sc-domain:votre-domaine.tn"}
                        aria-describedby="seo-propriete-aide" />
                      <span className="aide" id="seo-propriete-aide">
                        Vide : SkanEcom la trouve seul (le domaine, puis l&apos;adresse de la boutique). À remplir seulement si votre propriété est autre, telle que Search Console l&apos;écrit.
                        {compteGoogle.email ? <> Pour qu&apos;elle soit lue, ajoutez <code>{compteGoogle.email}</code> comme utilisateur (accès restreint) dans ses paramètres.</> : null}
                      </span>
                    </div>
                    <h3 className="rg-sous-titre">Donner vos produits à Google</h3>
                    <ul className="rg-inters" role="list">
                      <Interrupteur cle="seo.flux_google" ferme={ferme("seo.flux_google")} valeur={Boolean(v("seo.flux_google"))} titre="Le flux produits pour Google"
                        aide="La vitrine publie la liste de ses produits en vente (prix, stock, photos, marque, code-barres), mise à jour chaque heure. Donnée à Google Merchant Center, elle fait paraître vos produits dans Google Shopping, gratuitement — et c'est là que le mode IA de Google et Gemini vont chercher les produits qu'ils proposent." />
                    </ul>
                    <div className="champ">
                      <label htmlFor="seo-marque">Votre marque <span className="discret">(facultatif)</span></label>
                      <input id="seo-marque" name="seo.marque_boutique" defaultValue={texteDe("seo.marque_boutique")} maxLength={70}
                        placeholder={boutique.nom} aria-describedby="seo-marque-aide" />
                      <span className="aide" id="seo-marque-aide">Si vous vendez votre propre marque : elle est donnée à Google pour les produits dont la fiche ne dit pas la marque. Laissez vide si vous revendez des marques : écrivez-les sur chaque fiche.</span>
                    </div>
                    <Alternative
                      nom="seo.pages_filtres" legende="Les pages par marque et par critère" valeur={String(v("seo.pages_filtres") ?? "auto")}
                      options={[
                        { valeur: "auto", titre: "Quand elles sont assez fournies", aide: "Une liste filtrée par un seul critère — une marque, une couleur, une puissance — qui réunit au moins quatre produits devient une page pour Google, avec son titre (« Perceuses STANLEY »). Une boutique d'une seule marque, ou un petit catalogue, n'en ouvre aucune : rien de vide n'est proposé.", conseil: "Conseillé" },
                        { valeur: "non", titre: "Jamais", aide: "Google ne référence que l'accueil, les rayons et les fiches. Les listes filtrées restent pour vos clients." },
                      ]}
                    />
                    <Alternative
                      nom="seo.robots_ia" legende="Les assistants (ChatGPT, Gemini, Claude, Perplexity)" valeur={String(v("seo.robots_ia") ?? "autoriser")}
                      options={[
                        { valeur: "autoriser", titre: "Ils peuvent lire la vitrine", aide: "Comme tout moteur de recherche : ils peuvent citer la boutique et ses produits dans leurs réponses. La vitrine leur donne aussi un résumé (llms.txt).", conseil: "Conseillé" },
                        { valeur: "refuser", titre: "Leur interdire la vitrine", aide: "Le fichier robots.txt le leur dit. La boutique ne sera plus citée par ces assistants ; Google et Bing continuent de la référencer." },
                      ]}
                    />
                  </fieldset>
                  <Pied modifie={modifie} retour={retourDe("referencement")} />
                </form>
              </Section>

              <Section id="referencement-gestes" titre="Les quatre gestes, dans l'ordre"
                description="À faire une fois, avec un compte Google. Comptez une demi-heure ; Google met ensuite de quelques jours à trois semaines à tout lire.">
                <div className="pile rg-corps">
                  {!vitrineSeo ? (
                    <p className="message rg-manque">La boutique n&apos;a pas encore de domaine : ces adresses existeront quand il sera branché.</p>
                  ) : null}
                  <ol className="rg-seo-gestes">
                    <li>
                      <b>Google Search Console</b>
                      <span>Ajoutez la boutique{vitrineSeo ? <> (<code>{vitrineSeo}</code>)</> : null}, collez son code ci-dessus, enregistrez, puis cliquez « Valider » chez Google. Ensuite, menu « Sitemaps » : donnez-lui{" "}
                        {vitrineSeo ? <a href={`${vitrineSeo}/sitemap.xml`} target="_blank" rel="noopener noreferrer"><code>{vitrineSeo}/sitemap.xml</code></a> : <code>/sitemap.xml</code>}.</span>
                      <a className="rg-seo-lien" href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer">Ouvrir Search Console <Icone nom="externe" taille={13} /></a>
                    </li>
                    <li>
                      <b>Google Merchant Center</b>
                      <span>Créez le compte de la boutique (pays : Tunisie, devise : TND), allumez le flux ci-dessus, puis « Produits → Sources de données → Ajouter un fichier » avec l&apos;adresse{" "}
                        {vitrineSeo && v("seo.flux_google") ? <a href={`${vitrineSeo}/flux/google.xml`} target="_blank" rel="noopener noreferrer"><code>{vitrineSeo}/flux/google.xml</code></a> : <code>{vitrineSeo ?? ""}/flux/google.xml</code>}. Google demande aussi vos conditions de retour et de livraison : elles sont dans vos pages légales.</span>
                      <a className="rg-seo-lien" href="https://merchants.google.com" target="_blank" rel="noopener noreferrer">Ouvrir Merchant Center <Icone nom="externe" taille={13} /></a>
                    </li>
                    <li>
                      <b>Fiche d&apos;établissement Google</b>
                      <span>Si vous avez un magasin ou un point de retrait : c&apos;est elle qui vous montre sur Google Maps et dans les recherches « près de moi ». Mettez-y le lien de la boutique, vos horaires, des photos — et demandez un avis à chaque client content.</span>
                      <a className="rg-seo-lien" href="https://business.google.com" target="_blank" rel="noopener noreferrer">Ouvrir la fiche d&apos;établissement <Icone nom="externe" taille={13} /></a>
                    </li>
                    <li>
                      <b>Bing Webmaster Tools</b>
                      <span>« Importer depuis Google Search Console » : deux clics, et Bing — donc ChatGPT et Copilot — connaît la boutique.</span>
                      <a className="rg-seo-lien" href="https://www.bing.com/webmasters" target="_blank" rel="noopener noreferrer">Ouvrir Bing Webmaster <Icone nom="externe" taille={13} /></a>
                    </li>
                  </ol>
                  <p className="aide">
                    Ce qui fait monter ensuite, et qu&apos;aucun réglage ne remplace : des fiches complètes (photos nettes, vraie description, marque), des avis de vrais clients, le lien de la boutique sur vos pages Instagram et Facebook, et une ou deux pages de conseils (« Comment choisir… ») dans l&apos;éditeur de la vitrine. Sur votre nom, la première place vient en quelques semaines ; sur une recherche générale, c&apos;est un travail de plusieurs mois, que personne ne peut garantir.
                  </p>
                </div>
              </Section>
            </>
          ) : null}

          {/* ---------------- Informations légales ---------------- */}
          {groupe === "legal" ? (
            <Section id="legal" titre="L'identité de la boutique"
              description="Elle compose les mentions légales, les conditions de vente et la politique de confidentialité, que l'acheteur accepte en commandant.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="legal" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  {manquants.length ? (
                    <p className="message rg-manque">
                      À compléter avant d&apos;ouvrir : {manquants.join(", ")}. Tant qu&apos;elles manquent, ces lignes sont absentes des pages légales.
                    </p>
                  ) : (
                    <p className="message message-succes">L&apos;identité légale est complète.</p>
                  )}
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="raison_sociale">Raison sociale</label>
                      <input id="raison_sociale" name="legal.raison_sociale" defaultValue={texteDe("legal.raison_sociale")} maxLength={300} placeholder={`Ex. ${boutique.nom} SARL`} />
                    </div>
                    <div className="champ">
                      <label htmlFor="forme_juridique">Forme juridique <span className="discret">(facultatif)</span></label>
                      <input id="forme_juridique" name="legal.forme_juridique" defaultValue={texteDe("legal.forme_juridique")} maxLength={300} placeholder="SARL, SUARL, entreprise individuelle…" />
                    </div>
                  </div>
                  <div className="champ">
                    <label htmlFor="adresse_legale">Adresse du siège</label>
                    <input id="adresse_legale" name="legal.adresse" defaultValue={texteDe("legal.adresse")} maxLength={300} placeholder="Ex. 12 rue de Marseille, 1000 Tunis" aria-describedby="adresse-publique" />
                    <span className="aide" id="adresse-publique">
                      <b>Tout le monde peut la lire</b> : la loi la demande dans vos mentions légales, vos conditions de vente et votre politique de confidentialité, et vos reçus la portent.{" "}
                      {v("contact.adresse_visite") !== false
                        ? <>Elle est aussi sur la page Contact, avec « Voir l&apos;itinéraire ». Vous vendez de chez vous ? <a className="lien" href={lien("contact", "contact")}>L&apos;enlever de la page Contact</a>.</>
                        : <>Elle n&apos;est pas sur la page Contact (<a className="lien" href={lien("contact", "contact")}>réglage « On peut venir me voir »</a>).</>}
                    </span>
                  </div>
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="rne">Identifiant unique (RNE)</label>
                      <input id="rne" name="legal.identifiant_rne" defaultValue={texteDe("legal.identifiant_rne")} maxLength={300} placeholder="Ex. 1234567A" autoComplete="off" />
                    </div>
                    <div className="champ">
                      <label htmlFor="matricule">Matricule fiscal</label>
                      <input id="matricule" name="legal.matricule_fiscal" defaultValue={texteDe("legal.matricule_fiscal")} maxLength={300} placeholder="Ex. 1234567A/M/000" autoComplete="off" />
                    </div>
                  </div>
                  <div className="champ">
                    <label htmlFor="email_legal">Courriel de la boutique</label>
                    <input id="email_legal" name="legal.email" type="email" defaultValue={texteDe("legal.email")} maxLength={300} placeholder="contact@maboutique.tn" />
                    <span className="aide">Pour les réclamations, la rétractation et les demandes sur les données personnelles.</span>
                  </div>
                  <div className="grille-champs">
                    <div className="champ">
                      <label htmlFor="retractation">Délai de rétractation <span className="discret">jours ouvrables</span></label>
                      <input id="retractation" name="legal.retractation_jours" type="number" min={10} max={60} data-unite="jours" defaultValue={Number(v("legal.retractation_jours") ?? 10)} />
                      <span className="aide">Dix au moins (loi n° 2000-83), à compter de la réception.</span>
                    </div>
                    <div className="champ">
                      <label htmlFor="retour_frais">Frais de retour</label>
                      <Liste id="retour_frais" name="legal.retour_frais" className="entree" defaultValue={String(v("legal.retour_frais") ?? "client")}>
                        <option value="client">À la charge du client (la règle)</option>
                        <option value="boutique">Offerts par la boutique</option>
                      </Liste>
                      <span className="aide">En cas de rétractation.</span>
                    </div>
                  </div>
                  <div className="champ">
                    <label htmlFor="echanges">Échanges et retours <span className="discret">(facultatif)</span></label>
                    <textarea id="echanges" name="legal.echanges" rows={3} maxLength={400} defaultValue={echanges} aria-describedby="echanges-aide"
                      placeholder={`Ex. ${e.exemple_echanges ?? "Échange possible sous 7 jours, article non utilisé."}`} />
                    <span className="aide" id="echanges-aide">
                      Ce que vous acceptez en plus de la rétractation, avec vos mots. Au pied de page, sur les fiches, dans les conditions de vente et dans les pages composées pour vous. Vide : la vitrine ne promet rien.
                      {echanges && !echangesEcrits ? " Cette phrase vient du modèle de départ : gardez-la si c'est votre règle, sinon changez-la ou effacez-la." : ""}
                      {/* Le réglage est dans une autre page : qui écrit sa règle ici ne savait pas qu'il existe (alpha, Nadia N085). */}
                      {Number(v("commande.echange_client_jours") ?? 0) ? null : <> Vos clients peuvent aussi demander l&apos;échange en ligne : <a className="lien" href={`${lien("commandes")}#echange-en-ligne`}>l&apos;allumer</a>.</>}
                    </span>
                  </div>
                  <div className="champ">
                    <label htmlFor="inpdp">Référence de la déclaration INPDP <span className="discret">(une fois faite)</span></label>
                    <input id="inpdp" name="legal.inpdp_reference" defaultValue={texteDe("legal.inpdp_reference")} maxLength={300} />
                  </div>
                  <p className="aide rg-fixe">
                    <Icone nom="alerte" taille={14} /> Modèle proposé par SkanEcom : faites relire vos pages légales par votre conseil avant d&apos;ouvrir la boutique.
                  </p>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("legal")} />
              </form>
            </Section>
          ) : null}

          {/* ---------------- « Facturez-vous la TVA ? » (…_facturez_vous_la_tva) : posée avec l'identité, avant de faire une facture ---------------- */}
          {groupe === "legal" ? (
            <Section id="tva" titre="Facturez-vous la TVA ?"
              etat={<span className={`ui-etat${!tvaConnue || tvaEnPartie ? " ui-etat-point ui-etat-ambre" : reponseTva || tva?.avec_taux ? " ui-etat-point ui-etat-vert" : ""}`}>{tvaDite}</span>}
              description="Répondez avant votre prochaine facture : une facture faite ne se corrige plus. Vous ne savez pas ? Votre comptable vous le dira.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="tva" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <div className="champ">
                    <label htmlFor="tva-defaut">Votre réponse</label>
                    <Liste id="tva-defaut" name="catalogue.tva_defaut" className="entree" defaultValue={reponseTva ?? TVA_A_DIRE} aria-describedby="tva-defaut-aide">
                      {reponseTva === null ? <option value={TVA_A_DIRE}>À choisir</option> : null}
                      <option value="">Non, ma boutique ne facture pas la TVA</option>
                      {TAUX_TVA.map((x) => <option key={x} value={x}>{x ? `Oui, à ${libelleTva(x)}` : "Oui, mais mes articles sont exonérés (0 %)"}</option>)}
                    </Liste>
                    <span className="aide" id="tva-defaut-aide">
                      Oui&nbsp;: choisissez le taux de la plupart de vos articles&nbsp;; la livraison le suit, tant que SkanFact n&apos;en dit pas un autre. Un article à un autre taux le porte sur sa fiche
                      (Prix et stock){tva && tva.avec_taux ? <> : {tva.avec_taux > 1 ? `${tva.avec_taux} articles sur ${tva.articles} ont le leur` : `un article sur ${tva.articles} a le sien`}</> : null}.
                      Vos prix de vente restent les mêmes&nbsp;: ils sont TTC, le taux en donne le hors taxe pour la facture, le devis et la marge.
                    </span>
                  </div>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("tva")} repos="Une facture déjà faite ne change plus." />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Les factures (…_facture_simple) ---------------- */}
          {groupe === "legal" ? (
            <Section id="facture" titre="Vos factures"
              description="Elles se font depuis chaque commande, avec l'identité ci-dessus : « Faire la facture ». Faites relire la première par votre comptable.">
              <form action={action} method="post">
                <input type="hidden" name="section" value="facture" />
                <fieldset className="pile rg-corps" disabled={!modifie}>
                  <div className="champ">
                    <label htmlFor="timbre">Timbre fiscal <span className="discret">TND</span></label>
                    <input id="timbre" name="facture.timbre_millimes" inputMode="decimal" defaultValue={montantChamp(v("facture.timbre_millimes") ?? 0)} aria-describedby="timbre-aide" />
                    <span className="aide" id="timbre-aide">Écrit en bas de chaque facture, à votre charge : le client paie le total de sa commande, rien de plus. 0,000 : pas de timbre.</span>
                  </div>
                  <div className="champ">
                    <label htmlFor="mention-facture">Une phrase au bas de vos factures <span className="discret">(facultatif)</span></label>
                    <textarea id="mention-facture" name="facture.mention" rows={2} maxLength={300} defaultValue={texteDe("facture.mention")}
                      placeholder="Ex. Votre régime fiscal, votre RIB, vos conditions de paiement." aria-describedby="mention-facture-aide" />
                    <span className="aide" id="mention-facture-aide">Elle s&apos;imprime sur chaque facture. Une facture déjà payée ne redit pas comment la payer : votre RIB n&apos;y est plus.</span>
                  </div>
                </fieldset>
                <Pied modifie={modifie} retour={retourDe("facture")} repos="Pour les prochaines : une facture déjà faite ne change plus." />
              </form>
            </Section>
          ) : null}

          {/* ---------------- Vos données (B8) ---------------- */}
          {groupe === "donnees" && modifie ? (
            <Section id="donnees" retour={retourDe("donnees")} titre="Télécharger vos données"
              description="Tout ce que la boutique a enregistré, dans un tableur : ses données sont à elle, elle les emporte quand elle veut.">
              <ExportEntier photos={nbPhotos} adresse={(quoi, partie) => `/gestion/${slug}/export/${quoi}${partie && partie > 1 ? `?partie=${partie}` : ""}`} />
              <h3 className="rg-exports-titre">Ou un tableau à la fois</h3>
              <ul className="rg-exports" role="list">
                {exports.map(([cle, x]) => (
                  <li key={cle} className="rg-export">
                    <span className="rg-export-texte">
                      <b>{x.titre}</b>
                      <span className="aide">{typographie(x.aide)}</span>
                    </span>
                    <a className="btn btn-second btn-petit" href={`/gestion/${slug}/export/${cle}`} download>
                      <Icone nom="fichier" taille={14} /> Télécharger (CSV)
                    </a>
                  </li>
                ))}
              </ul>
              <p className="aide rg-fixe mt-4">
                <Icone nom="bouclier" taille={14} /> Ces fichiers contiennent les coordonnées de vos clients : gardez-les pour vous. Chaque export est noté au journal.
              </p>
            </Section>
          ) : null}
          {groupe === "donnees" && !modifie ? (
            <p className="message">Le propriétaire ou l&apos;administrateur de la boutique télécharge ses données.</p>
          ) : null}

          {/* Le journal : celui de la page, ou tout entier (« Vos données » n'a pas de réglage : pas de journal). */}
          {groupe === "donnees" ? null : groupe === "journal" ? (
            <Journal nomDe={nomDe} lignes={journal.lignes} titre={avantLigne ? "Changements plus anciens" : "Tous les changements"}
              entete={direction ? (
                <nav className="rg-vues" aria-label="Ce que montre le journal">
                  {VUES_JOURNAL.map((x) => <Link key={x.cle} href={`${lien("journal")}${x.cle === "tout" ? "" : `?vue=${x.cle}`}`} aria-current={x.cle === vue ? "page" : undefined}>{x.titre}</Link>)}
                </nav>
              ) : null}
              pied={avantLigne || journal.suite ? (
                <p className="rg-suite">
                  {avantLigne ? <Link href={`${lien("journal")}${vue === "tout" ? "" : `?vue=${vue}`}`} className="btn btn-second btn-petit"><Icone nom="gauche" taille={14} /> Les plus récents</Link> : null}
                  {journal.suite ? <Link href={`${lien("journal")}?${new URLSearchParams({ ...(vue === "tout" ? {} : { vue }), avant: String(journal.suite) })}`} className="btn btn-second btn-petit">Les plus anciens <Icone nom="droite" taille={14} /></Link> : null}
                </p>
              ) : null}
              vide={VUES_JOURNAL.find((x) => x.cle === vue)!.vide} noms={nomsJournal} maintenant={maintenant} />
          ) : (
            <Journal nomDe={nomDe} lignes={journal.lignes} titre="Derniers changements ici" lienTout={lien("journal")} max={6}
              vide="Rien n'a changé ici depuis la création de la boutique." noms={nomsJournal} maintenant={maintenant} />
          )}
        </div>
      </div>
    </>
  );
}

/** « Aucune fonction allumée sur 9 », « 1 fonction allumée sur 9 », « 3 fonctions… ». */
function compteAllumees(n: number, total: number, limitees = false): string {
  const sur = limitees ? `sur les ${total} de votre formule` : `sur ${total}`;
  if (n === 0) return `Aucune fonction allumée ${sur}`;
  return `${n} fonction${n > 1 ? "s" : ""} allumée${n > 1 ? "s" : ""} ${sur}`;
}

/** Le compte Konnect de la boutique (public.gestion_konnect). */
type EtatKonnect = {
  module_actif: boolean; actif: boolean; cod_actif: boolean;
  compte: { wallet_id: string; cle_fin: string; mode: "essai" | "reel"; branche_le: string } | null;
  mois: { payes: number; encaisse_millimes: number; en_attente: number; echoues: number };
};

/** Brancher (ou remplacer) le compte : le portefeuille, la clé, le mode ; le retirer. */
function CompteKonnect({ k, action }: { k: EtatKonnect; action: string }) {
  const c = k.compte;
  const champs = (
    <div className="rg-corps rg-konnect">
      <div className="champ">
        <label htmlFor="kn-wallet">Identifiant du portefeuille</label>
        <input id="kn-wallet" name="wallet" className="entree" required autoComplete="off" spellCheck={false}
          defaultValue={c?.wallet_id ?? ""} placeholder="5f7a209aeb3f76490ac4a3d1" aria-describedby="kn-wallet-aide" />
        <span className="aide" id="kn-wallet-aide">Dans votre tableau de bord Konnect : le portefeuille qui reçoit les paiements.</span>
      </div>
      <div className="champ">
        <label htmlFor="kn-cle">Clé d&apos;API</label>
        <input id="kn-cle" name="cle" type="password" className="entree" required autoComplete="off" spellCheck={false}
          placeholder={c ? `…${c.cle_fin} (gardée ; pour la changer, collez la nouvelle)` : "Collez la clé d'API"} aria-describedby="kn-cle-aide" />
        <span className="aide" id="kn-cle-aide">Gardée chiffrée : elle ne s&apos;affiche plus jamais en entier.</span>
      </div>
      <fieldset className="choix choix-2 rg-alternative">
        <legend>Mode</legend>
        <label className="choix-carte"><input type="radio" name="mode" value="essai" defaultChecked={(c?.mode ?? "essai") === "essai"} />
          <span><b>Essai<span className="rg-conseil">Pour commencer</span></b><span className="aide">Le bac à sable de Konnect : des paiements pour de faux, pour vérifier que tout marche.</span></span></label>
        <label className="choix-carte"><input type="radio" name="mode" value="reel" defaultChecked={c?.mode === "reel"} />
          <span><b>Réel</b><span className="aide">Les vrais paiements de vos clients, sur votre compte.</span></span></label>
      </fieldset>
    </div>
  );
  return (
    <>
      {c ? (
        <dl className="rg-konnect-etat">
          <div><dt>Portefeuille</dt><dd><code>{c.wallet_id}</code></dd></div>
          <div><dt>Clé</dt><dd>…{c.cle_fin}</dd></div>
          <div><dt>Branché</dt><dd>{quand(c.branche_le)}</dd></div>
          <div>
            <dt>Ce mois-ci</dt>
            <dd>
              {k.mois.payes ? <>{k.mois.payes} paiement{k.mois.payes > 1 ? "s" : ""} reçu{k.mois.payes > 1 ? "s" : ""}, {formateMontant(k.mois.encaisse_millimes)} TND</> : "Aucun paiement en ligne encore"}
              {k.mois.en_attente ? <> · {k.mois.en_attente} en attente</> : null}
              {k.mois.echoues ? <> · {k.mois.echoues} commande{k.mois.echoues > 1 ? "s" : ""} sans paiement abouti</> : null}
            </dd>
          </div>
        </dl>
      ) : null}
      {c ? (
        <details className="rg-konnect-changer">
          <summary className="btn btn-second btn-petit">Changer la clé ou le mode</summary>
          <form action={action} method="post">
            <input type="hidden" name="geste" value="brancher" />
            {champs}
            <div className="carte-pied"><span className="aide">La clé est essayée chez Konnect avant d&apos;être gardée.</span><button type="submit" className="btn btn-primaire">Enregistrer le compte</button></div>
          </form>
        </details>
      ) : (
        <form action={action} method="post">
          <input type="hidden" name="geste" value="brancher" />
          {champs}
          <div className="carte-pied"><span className="aide">La clé est essayée chez Konnect avant d&apos;être gardée.</span><button type="submit" className="btn btn-primaire">Brancher mon compte Konnect</button></div>
        </form>
      )}
      {c ? (
        <div className="rg-konnect-retirer">
          <Confirmation
            id="konnect-retirer"
            declencheur={<><Icone nom="corbeille" taille={14} /> Retirer le compte</>}
            classeDeclencheur="btn btn-fantome btn-petit"
            titre="Retirer votre compte Konnect ?"
            texte="Vos clients ne pourront plus payer en ligne ; le paiement à la livraison se rallume. Pour rebrancher le compte, il faudra redonner sa clé."
            action={action}
            champs={{ geste: "retirer" }}
            bouton="Oui, retirer le compte"
          />
        </div>
      ) : null}
    </>
  );
}

/** Les horaires du ramadan, de l'été : une fois pour toute la vitrine, et qui s'en vont seuls (…_horaires_d_une_periode).
 *  L'écran dit où les autres horaires sont écrits : on les changeait ici, et le magasin disait le contraire (Mourad N095). */
function HorairesPeriode({ fermetures, siteVitrine, periode, ecrits, autres }: { fermetures: Fermeture[]; siteVitrine: boolean; periode: PeriodeHoraires | null; ecrits: Record<string, unknown>; autres: AutreHoraire[] }) {
  const jour = jourTunis();
  const etat = periode ? etatDe(periode, jour) : null;
  const ecrit = (cle: string) => (typeof ecrits[cle] === "string" ? (ecrits[cle] as string) : "");
  const oubliees = fermeturesSansHoraires(fermetures, periode, jour);
  const ramadan = etat === null || etat === "finie" ? prochainRamadan(jour) : null;
  return (
    <fieldset className="champ rg-jours rg-periode">
      <legend className="rg-etiquette">Horaires d&apos;une période <span className="facultatif">(facultatif)</span></legend>
      <span className="aide">Le ramadan, l&apos;été, un inventaire : entre ces deux jours, ces horaires remplacent les autres partout ({ouSontLesHoraires(siteVitrine).periode}). Le lendemain, vos horaires de tous les jours reviennent seuls.</span>
      <span className="rg-jour rg-jour-deux">
        <input type="date" name="contact.periode_du" aria-label="Premier jour de ces horaires" defaultValue={ecrit("contact.periode_du")} />
        <span aria-hidden="true">au</span>
        <input type="date" name="contact.periode_au" aria-label="Dernier jour de ces horaires" defaultValue={ecrit("contact.periode_au")} />
      </span>
      <input type="text" name="contact.periode_horaires" aria-label="Horaires pendant cette période" maxLength={160} defaultValue={ecrit("contact.periode_horaires")} placeholder="Ex. Ramadan : de 8 h à 15 h, puis de 20 h à 22 h" />
      {ramadan ? <span className="aide">Le ramadan : {periodeClaire(ramadan)}, à un jour près (la lune décide).</span> : null}
      {periode && etat ? (
        <span className="aide" role="note">
          {etat === "en-cours" ? <>En ce moment, vos clients lisent : « {horairesDuJour(ecrits, null, jour)} ».</>
            : etat === "a-venir" ? `Vos clients les liront à partir du ${jourLisible(periode.du)}.`
            : `Finie depuis le ${jourLisible(periode.au)} : vos clients lisent vos horaires de tous les jours.`}
        </span>
      ) : null}
      {oubliees.length ? (
        <span className="aide" role="note" id="horaires-fermetures">
          Vous ne livrez pas {oubliees.map((f) => `${periodeClaire(f)}${f.nom ? ` (${f.nom})` : ""}`).join(", ni ")}, mais ces horaires n&apos;en disent rien. Vous fermez aussi ? Écrivez-le ici : « Fermé pour l&apos;Aïd ».
        </span>
      ) : null}
      {autres.length ? (
        <span className="aide">
          {autres.length > 1 ? "Vos magasins ont leurs propres horaires de tous les jours" : "Le retrait a ses propres horaires de tous les jours"} :{" "}
          {autres.map((a, i) => (
            <Fragment key={a.nom}>{i ? " ; " : ""}<Link href={a.lien}>{a.nom}</Link>{a.horaires ? ` (${a.horaires})` : " (aucun horaire écrit)"}</Fragment>
          ))}. {etat === "en-cours" ? "La période les remplace aussi." : "Une période les remplace aussi."}
        </span>
      ) : null}
    </fieldset>
  );
}

/** Le transporteur connecté de la boutique (public.gestion_transporteur). */
type EtatTransporteur = { transporteur: string; cle_fin: string | null; mode: "essai" | "reel"; branche_le: string };

function CompteTransporteur({ t, simulation, action, assistance }: { t: EtatTransporteur | null; simulation: boolean; action: string; assistance: string }) {
  if (t) {
    const a = TRANSPORTEURS[t.transporteur as CodeTransporteur];
    return (
      <div className="rg-corps rg-konnect">
        <dl className="rg-konnect-etat">
          <div><dt>Transporteur</dt><dd>{a?.nom ?? t.transporteur}{a && !a.relie ? " · pas encore relié" : ""}</dd></div>
          {t.cle_fin ? <div><dt>Clé</dt><dd className="tabular-nums">…{t.cle_fin}</dd></div> : null}
          <div><dt>Mode</dt><dd>{t.mode === "reel" ? "Réel" : "Essai"}</dd></div>
        </dl>
        <div className="rg-konnect-retirer">
          <Confirmation
            id="transporteur-retirer"
            declencheur="Retirer le transporteur"
            classeDeclencheur="btn btn-second"
            titre={`Retirer ${a?.nom ?? t.transporteur} ?`}
            texte="Les prochains colis ne partiront plus chez lui d'eux-mêmes. Pour le rebrancher, il faudra redonner sa clé."
            action={action}
            champs={{ geste: "retirer" }}
            bouton="Oui, retirer"
          />
        </div>
      </div>
    );
  }
  // Aucun n'est encore relié : ni clé d'API, ni mode, ni « Brancher » (une commerçante de l'alpha en a eu peur, 23/12).
  if (!simulation && !Object.entries(TRANSPORTEURS).some(([code, a]) => code !== "simulation" && a.relie)) {
    return (
      <div className="rg-corps pile">
        <p className="m-0">
          Bientôt : {Object.entries(TRANSPORTEURS).filter(([code]) => code !== "simulation").map(([, a]) => a.nom).join(", ")}.
          D&apos;ici là, rien à faire : le transporteur et le numéro de suivi s&apos;écrivent sur chaque commande, au moment de l&apos;expédier.
        </p>
        <p className="m-0">
          <Link className="lien" href={`${assistance}?${new URLSearchParams({ categorie: "question", sujet: "Mon transporteur", texte: "Bonjour, je travaille avec ce transporteur : " })}`}>Dites-nous lequel est le vôtre</Link>, on commence par lui.
        </p>
      </div>
    );
  }
  return (
    <form action={action} method="post" className="rg-corps pile">
      <div className="champ">
        <label htmlFor="tr-transporteur">Transporteur</label>
        {/* La simulation crée des colis fictifs : jamais proposée à une vraie boutique (son faux suivi partirait chez le client). */}
        <select id="tr-transporteur" name="transporteur">
          {(Object.entries(TRANSPORTEURS) as [CodeTransporteur, (typeof TRANSPORTEURS)[CodeTransporteur]][]).filter(([code]) => code !== "simulation" || simulation).map(([code, a]) => (
            <option key={code} value={code}>{a.nom}{a.relie ? "" : " — bientôt"}</option>
          ))}
        </select>
        <span className="aide">
          {simulation
            ? "« Simulation » crée des colis fictifs (SIM-…) pour essayer le geste, sur cette boutique de démonstration ; les autres attendent la documentation de leur API."
            : "Aucun de ces transporteurs n'est encore relié : notez le vôtre pour être prévenu dès qu'il l'est. D'ici là, le transporteur et le numéro de suivi s'écrivent à la main sur chaque commande."}
        </span>
      </div>
      <div className="champ">
        <label htmlFor="tr-cle">Clé d&apos;API{simulation ? <> <span className="facultatif">(pas pour la simulation)</span></> : null}</label>
        <input id="tr-cle" name="cle" type="password" autoComplete="off" spellCheck={false} />
      </div>
      <fieldset className="choix">
        <legend>Mode</legend>
        <label className="opt"><input type="radio" name="mode" value="essai" defaultChecked /> Essai</label>
        <label className="opt"><input type="radio" name="mode" value="reel" /> Réel</label>
      </fieldset>
      <div><button type="submit" className="btn btn-primaire">Brancher</button></div>
    </form>
  );
}
