"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "@/components/ImageFichier";
import { Billets, Bouclier, Calendrier, Camion, Coche, Coeur, Etiquette, Maison } from "./Icones";
import { EspacePro } from "./EspacePro";
import { AttenduAuCompte } from "./AttenduAuCompte";
import { MesDevis } from "./MesDevis";
import { MesMessages } from "./MesMessages";
import { MaFidelite } from "./MaFidelite";
import { MesAvoirs } from "./MesAvoirs";
import { AvisCommande } from "./DonnerAvis";
import { Connexion } from "./Connexion";
import { MesAdresses, MesInformations, useProfil } from "./EspaceClient";
import { Accueil, ErreurChargement, MenuCompte, MesDonnees, RUBRIQUES, Securite, SqueletteCommandes, SqueletteCompte, SqueletteFormulaire, type Rubrique } from "./TableauCompte";
import { Prix } from "./Prix";
import { previensEquipe } from "@/lib/prevenir-equipe";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { lieu, oublieAcheteur, telephoneLisible, type Magasin } from "@/lib/commande";
import { canauxDe, sessionAcheteur, type SessionAcheteur, type Verification } from "@/lib/connexion";
import { magasinEnLigne } from "@/lib/magasins";
import { urlFichier } from "@/lib/photos";
import { jourPrevu } from "@/lib/catalogue";
import { t } from "@/lib/i18n";
import { ajouteAuPanier, ouvrePanier } from "@/lib/panier";
import { adresseDe, champsDe, type AdresseCommande, type ChampsCorrection } from "@/lib/correction";
import { formatePrix, valeurRendue } from "@/lib/prix";
import { ouEnEstSaCommande, type ReglementConvenu } from "@/lib/reglement";
import { CorrigerCommande } from "./CorrigerCommande";
import { DetailCommande, phraseRemboursement, type LigneDetail, type Rendu } from "./DetailCommande";
import type { MonAvis } from "@/lib/avis";
import { nomPublic } from "@/lib/avis-communs";
import type { EtatFermee } from "@/lib/boutique-fermee";
import { livraisonPrevue, retardDe, type LivraisonPrevue } from "@/lib/livraison";
import { attendSonColis, boutiqueTarde, jourDit, phraseConfirmation, phraseEtat, phraseRendu, quiRegle, rappelJePaie, statutDit, type AnnulationDite, type FaitsDits, type SuitesClient } from "@/lib/suites";
import { PHOTOS_MAX, PhotosJointes, envoyerPhotos, usePhotosJointes, type EnvoiPhotos } from "./PhotosJointes";
import { AnnulerMaCommande, DireALaBoutique, LireSuites, ReponseBoutique } from "./SuitesCommande";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   MES COMMANDES — le compte de l'acheteur dans cette boutique : son numéro
   ou son adresse e-mail, confirmé par un code (SMS ou e-mail, selon le
   réglage compte.verification ; le même compte que celui du tunnel), et ses
   commandes, la plus récente d'abord, avec ce qu'il doit savoir de chacune
   (où elle en est, où elle va, le suivi du transporteur).

   Tout se lit dans le navigateur, avec la session de l'acheteur :
   public.mes_commandes ne rend que ses commandes, et rien de ce que
   l'équipe en écrit. La page servie est la même pour tous (aucune donnée
   personnelle dans le cache).

   Avec le service après-vente (module sav), une commande livrée propose
   « Un problème avec un article ? » : l'article, le numéro de série, ce qui
   ne va pas (public.sav_demander) ; ses demandes et où elles en sont
   s'affichent en tête (public.mes_sav, sans les notes de l'équipe).

   Avec les comptes professionnels (module comptes_pro), l'espace pro vient
   sous l'identité : demander un compte, ou lire où en est le sien
   (EspacePro.tsx). Avec la demande de devis (module devis), « Mes devis »
   (MesDevis.tsx) : les prix, et « Accepter et commander ».
   ========================================================================== */

type LigneMienne = LigneDetail & { id: string; image: string | null };

type DemandeMienne = {
  numero: string;
  statut: string;
  issue: string | null;
  /** Ce qu'il souhaite, s'il l'a dit. */
  souhait?: string | null;
  commande: string;
  ligne_id: string;
  produit_nom: string;
  variante_libelle: string | null;
  quantite?: number;
  cree_le: string;
  /** Sa dernière étape, et ce que la boutique lui en a écrit (…_rendu_et_sav_dits). */
  change_le?: string | null;
  mots?: { le: string; mot: string }[];
};

export type CommandeMienne = {
  numero: string;
  statut: string;
  cree_le: string;
  mode_livraison: "domicile" | "retrait";
  ville: string | null;
  gouvernorat: string | null;
  magasin: Magasin | null;
  total_millimes: number;
  transporteur: string | null;
  numero_suivi: string | null;
  /** Livrée (ou retirée) le ; vendue au comptoir (pas une vente à distance). */
  livree_le?: string | null;
  /** Le dernier jour pour se rétracter, à minuit (private.fin_retractation). */
  retractation_jusqu_a?: string | null;
  /** Refusée en base, mais le livreur l'a perdue : elle ne revient pas. */
  colis_perdu?: boolean;
  /** … revenue à la boutique : l'équipe l'a noté. */
  colis_revenu?: boolean;
  sur_place?: boolean;
  /** Le détail du montant ; le code et l'argent rendu dans son compte seulement (migration …_commande_en_detail). */
  sous_total_millimes?: number;
  frais_livraison_millimes?: number;
  remise_millimes?: number;
  code_promo?: string | null;
  par_avoir_millimes?: number;
  /** Tout lui a été rendu : la boutique ne peut plus faire de facture. */
  tout_rendu?: boolean;
  remboursements?: Rendu[];
  /** Annulée : quand, par qui, et le motif de la boutique. */
  annulee_le?: string | null;
  prevue?: LivraisonPrevue | null;
  annulation?: AnnulationDite | null;
  /** Comment elle a été confirmée ; `par` null : partie sans appel, alors que la page en annonçait un (…_colis_en_retard). */
  confirmation?: { par: string | null; le: string } | null;
  /** Ce qu'il rend en se rétractant, le mot qu'il a écrit ; les pièces de chaque ligne déjà revenues (…_retractation_par_article). */
  retractation_articles?: { ligne_id: string; nom: string; libelle: string | null; quantite: number }[] | null;
  retractation_message?: string | null;
  revenues?: Record<string, number>;
  /** Livrée : ce qu'il a payé de chaque ligne, remise déduite (private.valeurs_des_lignes). */
  valeurs?: Record<string, number> | null;
  /** La rétractation demandée depuis le compte, puis traitée par la boutique (migration …_retractation_suivie). */
  retractation_demandee_le?: string | null;
  retractation_traitee_le?: string | null;
  /** Refusée : d'où vient le refus (client, livreur, injoignable, autre — migration …_refus_acheteur). */
  refus_origine?: string | null;
  /** Elle attend un arrivage (précommande, migration 88) : sa date prévue. */
  arrivage_prevu?: string | null;
  attend_pieces?: boolean;
  /** Pas encore confirmée : le client en corrige le nom et l'adresse (migration …_corriger_commande). */
  corrigeable?: boolean;
  /** Ce qu'elle porte — dans son compte seulement, jamais au suivi par numéro. */
  adresse?: Partial<Record<keyof ChampsCorrection, string | null>>;
  /** La précision qu'il a écrite à la commande : dans son compte seulement, elle peut dire un code de porte. */
  note_client?: string | null;
  /** Payée en ligne, montant reçu (Konnect ; migration …_mes_commandes_acheteur). */
  payee_en_ligne?: boolean;
  /** Convenu avec la boutique : par chèque ou virement, à échéance (…_paiement_a_echeance). */
  reglement?: ReglementConvenu | null;
  lignes: LigneMienne[];
} & SuitesClient & FaitsDits;

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

/** Elle a un reçu : livrée, ou payée en ligne et toujours en route. */
export const aUnRecu = (c: Pick<CommandeMienne, "statut" | "payee_en_ligne">): boolean =>
  c.statut === "livree" || (Boolean(c.payee_en_ligne) && !["annulee", "refusee"].includes(c.statut));

/** Les liens qui mènent à un bloc de « Mes commandes », par leur ancre. */
const BLOCS: Record<string, string | undefined> = { pro: "pro", devis: "mes-devis", "mes-devis": "mes-devis", "mes-messages": "mes-messages", "mes-sav": "mes-sav" };

export function Compte({ boutiqueId, verification, sav = false, pro = false, devis = false, avis = false, avisPhotos = false, joindre = null, retourOffert = false, motDePasse = false, favoris = false }: {
  boutiqueId: string;
  verification: Verification;
  /** Réglage compte.mot_de_passe : le client peut créer un mot de passe et s'en servir pour se connecter. */
  motDePasse?: boolean;
  /** Réglage catalogue.favoris : « Mes favoris » au menu du compte. */
  favoris?: boolean;
  /** Joindre la boutique (son WhatsApp, son téléphone) : sous une commande pas encore partie, pour la changer ou l'annuler. */
  joindre?: Joindre | null;
  sav?: boolean;
  pro?: boolean;
  devis?: boolean;
  /** Module avis : sous une commande livrée, chaque article à noter. */
  avis?: boolean;
  /** Réglage avis.photos : des photos jointes à l'avis. */
  avisPhotos?: boolean;
  /** Les frais de retour d'une rétractation sont pour la boutique (legal.retour_frais). */
  retourOffert?: boolean;
}) {
  // undefined : la session n'est pas encore lue.
  const [session, setSession] = useState<SessionAcheteur | null | undefined>(undefined);
  const [commandes, setCommandes] = useState<CommandeMienne[] | null>(null);
  const [erreurListe, setErreurListe] = useState(false);
  const [demandes, setDemandes] = useState<DemandeMienne[]>([]);
  const [relecture, setRelecture] = useState(0);
  const [mesAvis, setMesAvis] = useState<MonAvis[]>([]);
  const [relectureAvis, setRelectureAvis] = useState(0);
  const [supprime, setSupprime] = useState(false);
  const [relectureCommandes, setRelectureCommandes] = useState(0);
  // Le tableau de bord : la rubrique se garde dans l'adresse (/compte#adresses) ;
  // le retour du navigateur ramène à la précédente.
  const [rubrique, setRubrique] = useState<Rubrique>("tableau");
  const refPrincipal = useRef<HTMLDivElement>(null);
  const deplace = useRef(false);
  // Un bloc à rejoindre une fois la rubrique affichée (#pro, #devis) : il paraît après le chargement.
  const ancre = useRef<string | null>(null);
  // Venu de « Vous êtes un professionnel ? » : l'écran de connexion le dit d'abord.
  const [venuPro, setVenuPro] = useState(false);
  // Le même lien touché depuis « Mon compte » : la page ne se recharge pas, il faut y aller quand même.
  const [rejoindre, setRejoindre] = useState(0);
  useEffect(() => {
    if (!ancre.current) return;
    // Pas encore connecté : le bloc n'existe pas ; ce qu'il faut lire (se connecter d'abord) est en haut.
    if (rejoindre && !session) window.scrollTo({ top: 0 });
    const cible = ancre.current;
    let essais = 0;
    const minuterie = window.setInterval(() => {
      const el = document.getElementById(cible);
      if (el || ++essais > 40) {
        window.clearInterval(minuterie);
        if (el) { el.scrollIntoView({ block: "start" }); ancre.current = null; }
      }
    }, 100);
    return () => window.clearInterval(minuterie);
    // La session aussi : le bloc n'existe qu'une fois connecté (le code reçu peut prendre une minute).
  }, [rubrique, session, rejoindre]);
  useEffect(() => {
    const lire = (dit?: string) => {
      const h = dit ?? window.location.hash.slice(1);
      // « Vous êtes un professionnel ? » (pied de page), « Mes devis » et « Vos messages » mènent à leur bloc, dans « Mes commandes ».
      const bloc = BLOCS[h];
      if (bloc) {
        setRubrique("commandes");
        ancre.current = bloc;
        if (h === "pro") setVenuPro(true);
        return;
      }
      setRubrique(RUBRIQUES.includes(h as Rubrique) ? (h as Rubrique) : "tableau");
    };
    lire();
    const relire = () => lire();
    // « Vous êtes un professionnel ? » est au pied de toutes les pages. Déjà ici, le routeur change l'adresse
    // sans événement « hashchange » : l'écran ne bougeait pas (alpha, 28/12). On lit donc le lien touché.
    const touche = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href*='#']");
      if (!a || a.pathname !== window.location.pathname || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const h = a.hash.slice(1);
      if (h !== "pro" && h !== "devis") return;
      lire(h);
      setRejoindre((n) => n + 1);
    };
    window.addEventListener("hashchange", relire);
    window.addEventListener("popstate", relire);
    document.addEventListener("click", touche);
    return () => { window.removeEventListener("hashchange", relire); window.removeEventListener("popstate", relire); document.removeEventListener("click", touche); };
  }, []);
  const aller = (r: Rubrique) => {
    if (r === "commandes" || r === "tableau") setRelectureCommandes((n) => n + 1);
    if (r !== rubrique) history.pushState(null, "", r === "tableau" ? window.location.pathname : `#${r}`);
    deplace.current = true;
    setRubrique(r);
  };
  // Une rubrique choisie : le focus passe au contenu (le clavier y continue, le lecteur d'écran l'annonce),
  // et la page remonte jusqu'à lui s'il est hors de vue (au téléphone, sous le menu).
  useEffect(() => {
    if (!deplace.current) return;
    deplace.current = false;
    const el = refPrincipal.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    // L'en-tête collant de la vitrine masque le haut de la page : on se cale dessous. Au téléphone,
    // la rangée des rubriques reste en vue, au-dessus du contenu.
    const collant = [...document.querySelectorAll<HTMLElement>("body header, body [data-collant]")]
      .filter((h) => /sticky|fixed/.test(getComputedStyle(h).position) && h.getBoundingClientRect().top <= 1)
      .reduce((bas, h) => Math.max(bas, h.getBoundingClientRect().bottom), 0);
    const repere = window.matchMedia("(min-width: 900px)").matches ? el : el.parentElement?.querySelector<HTMLElement>(".compte-nav") ?? el;
    const haut = repere.getBoundingClientRect().top - collant;
    if (haut < 0 || haut > window.innerHeight * 0.5) window.scrollBy({ top: haut - 12, behavior: "smooth" });
  }, [rubrique]);

  useEffect(() => {
    const { data } = supabaseNavigateur().auth.onAuthStateChange((_evenement, s) => setSession(sessionAcheteur(s?.user)));
    return () => data.subscription.unsubscribe();
  }, []);

  // La session là, la fiche sans compte au même numéro (commandes saisies
  // par l'équipe, ou passées sans compte) est d'abord rattachée au compte
  // (migration …_rattacher_client) ; commandes, demandes et avis se lisent
  // ensuite — avant, la liste des demandes revenait vide.
  const [rattache, setRattache] = useState(false);
  useEffect(() => {
    if (!session) return;
    let actif = true;
    supabaseNavigateur()
      .rpc("rattacher_mon_client", { p_boutique_id: boutiqueId })
      .then(() => {
        if (actif) setRattache(true);
      });
    return () => {
      actif = false;
    };
  }, [session, boutiqueId]);
  const pret = Boolean(session) && rattache;
  // Le profil se lit une fois la fiche rattachée : avant, le nom et les adresses manquaient.
  const { profil, setProfil, erreur: erreurProfil, relire: relireProfil } = useProfil(boutiqueId, pret);
  const parDefaut = profil?.adresses.find((x) => x.par_defaut) ?? profil?.adresses[0];
  const chezLui = parDefaut ? adresseDe({ ...parDefaut, nom: parDefaut.nom_destinataire, gouvernorat: parDefaut.gouvernorat_code }) : null;

  // Les commandes.
  useEffect(() => {
    if (!pret) return;
    let actif = true;
    supabaseNavigateur()
      .rpc("mes_commandes", { p_boutique_id: boutiqueId })
      .then(({ data, error }) => {
        if (!actif) return;
        if (error) setErreurListe(true);
        else {
          setErreurListe(false);
          setCommandes((data as CommandeMienne[] | null) ?? []);
        }
      });
    return () => {
      actif = false;
    };
  }, [pret, boutiqueId, relectureCommandes]);

  // « Mes commandes » restait ouverte, et disait « en attente d'appel » une minute après l'e-mail « confirmée »
  // (N037) : relue quand on revient à l'onglet ou à la rubrique, et toutes les trente secondes tant qu'une
  // commande avance et que la page est à l'écran.
  const enRoute = (commandes ?? []).some((c) => ["recue", "a_arbitrer", "confirmee", "expediee"].includes(c.statut));
  useEffect(() => {
    if (!pret) return;
    let derniere = Date.now();
    const relit = () => {
      if (document.visibilityState !== "visible" || Date.now() - derniere < 3000) return;
      derniere = Date.now();
      setRelectureCommandes((n) => n + 1);
    };
    document.addEventListener("visibilitychange", relit);
    window.addEventListener("pageshow", relit);
    window.addEventListener("focus", relit);
    const minuterie = enRoute ? window.setInterval(relit, 30_000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", relit);
      window.removeEventListener("pageshow", relit);
      window.removeEventListener("focus", relit);
      window.clearInterval(minuterie);
    };
  }, [pret, enRoute]);

  // Connecté par SMS : une commande passée au même numéro, mais depuis un compte ouvert par e-mail (N019) ?
  const [ailleurs, setAilleurs] = useState(false);
  // … et l'inverse, connecté par e-mail : les deux derniers chiffres du numéro qui a ses commandes (bêta, Hajer H027).
  const [numeroAilleurs, setNumeroAilleurs] = useState<string | null>(null);
  const parSms = Boolean(session?.telephone);
  const smsProposes = canauxDe(verification).includes("sms");
  useEffect(() => {
    if (!pret || !parSms) return;
    let actif = true;
    supabaseNavigateur().rpc("commandes_autre_compte", { p_boutique_id: boutiqueId }).then(({ data }) => { if (actif) setAilleurs(data === true); });
    return () => { actif = false; };
  }, [pret, parSms, boutiqueId]);
  useEffect(() => {
    if (!pret || parSms || !smsProposes) return;
    let actif = true;
    supabaseNavigateur().rpc("commandes_autre_numero", { p_boutique_id: boutiqueId }).then(({ data }) => { if (actif) setNumeroAilleurs(typeof data === "string" ? data : null); });
    return () => { actif = false; };
  }, [pret, parSms, smsProposes, boutiqueId]);

  // Les demandes de SAV, avec le module ; relues après chaque demande.
  useEffect(() => {
    if (!pret || !sav) return;
    let actif = true;
    supabaseNavigateur()
      .rpc("mes_sav", { p_boutique_id: boutiqueId })
      .then(({ data, error }) => {
        if (actif && !error) setDemandes((data as DemandeMienne[] | null) ?? []);
      });
    return () => {
      actif = false;
    };
  }, [pret, sav, boutiqueId, relecture]);

  // Les avis déjà donnés, avec le module ; relus après chaque avis.
  useEffect(() => {
    if (!pret || !avis) return;
    let actif = true;
    supabaseNavigateur()
      .rpc("mes_avis", { p_boutique_id: boutiqueId })
      .then(({ data, error }) => {
        if (actif && !error) setMesAvis((data as MonAvis[] | null) ?? []);
      });
    return () => {
      actif = false;
    };
  }, [pret, avis, boutiqueId, relectureAvis]);

  // Où se connecter ensuite, quand les commandes sont dans l'autre compte : par e-mail, ou par SMS.
  const [vers, setVers] = useState<"email" | "sms" | null>(null);
  // La page va se recharger : la connexion attend ce moment. Montrée avant, elle s'effaçait sous les doigts,
  // le choix « E-mail » et l'adresse déjà tapée avec elle.
  const [depart, setDepart] = useState(false);
  async function deconnecter(partout = false, ensuite: "email" | "sms" | null = null) {
    // Avant de fermer la session : la connexion paraît dès qu'elle est fermée, et part de ce choix.
    setVers(ensuite);
    setDepart(!ensuite);
    await supabaseNavigateur().auth.signOut({ scope: partout ? "global" : "local" });
    // Sur un ordinateur partagé, rien ne reste : ni la page de fin de commande (son cookie), ni la saisie (N026).
    oublieAcheteur(document.documentElement.dataset.boutique ?? "boutique");
    await fetch("/commande/oublier", { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => null);
    setRattache(false);
    setCommandes(null);
    setAilleurs(false);
    setNumeroAilleurs(null);
    // Dans l'autre compte ensuite : la connexion s'ouvre ici, sur l'adresse ou le numéro. Sinon la page repart de zéro : le navigateur
    // garde en mémoire les pages déjà vues, la page « merci » comprise, et « Retour » les remontrait. Rechargée, et non
    // renvoyée à « /compte » : qui se reconnecte aussitôt retrouve la rubrique où il était (« Mes commandes »).
    if (!ensuite) window.location.reload();
  }

  if (supprime) {
    return (
      <div className="listing-vide compte-vide" role="status">
        {/* La page était en bas (le bouton au pied) : le message vient sous les yeux. */}
        <h2 tabIndex={-1} ref={(h) => { if (h) { h.scrollIntoView({ block: "center" }); h.focus({ preventScroll: true }); } }}>{t.compte.supprimer.fait}</h2>
        <p>{t.compte.supprimer.faitTexte(joindre?.boutique ?? "La boutique")}</p>
        {joindre?.fermee ? null : <a className="btn btn-primaire" href="/">{t.compte.commander}</a>}
      </div>
    );
  }

  if (session === undefined || depart) {
    return <SqueletteCompte />;
  }

  if (!session) {
    const av = t.compte.avantages;
    const avantages: [ReactNode, readonly [string, string]][] = [
      [<Camion key="c" taille={20} />, av.suivi],
      [<Maison key="m" taille={20} />, av.adresses],
      ...(favoris ? [[<Coeur key="f" taille={20} />, av.favoris] as [ReactNode, readonly [string, string]]] : []),
      [<Bouclier key="b" taille={20} />, av.code(verification)],
    ];
    // Les comptes pro (module) : venu de « Vous êtes un professionnel ? », il lit d'abord pourquoi il est là.
    if (pro) {
      const ligne: [ReactNode, readonly [string, string]] = [<Etiquette key="p" taille={20} />, [t.pro.invitationTitre, t.pro.connexionPro]];
      if (venuPro) avantages.unshift(ligne);
      else avantages.push(ligne);
    }
    return (
      <div className="compte-entree">
        <Connexion titre={joindre?.fermee ? t.fermee.connexion : t.compte.connexionTitre} texte={joindre?.fermee === "fermee" ? t.fermee.code : t.compte.connexionTexte(verification)} verification={verification} motDePasse={motDePasse && !vers} canalDabord={vers ?? undefined} />
        {/* Fermée, elle n'inscrit plus personne : rien à vanter. */}
        {joindre?.fermee ? null : (
        <aside className="compte-avantages" aria-labelledby="compte-avantages-titre">
          <h2 id="compte-avantages-titre">{av.titre(joindre?.boutique ?? "")}</h2>
          <ul role="list">
            {avantages.map(([icone, [titre, texte]]) => (
              <li key={titre}>
                <span className="compte-avantage-icone" aria-hidden="true">{icone}</span>
                <span><b>{titre}</b><span className="legende">{texte}</span></span>
              </li>
            ))}
          </ul>
          <p className="compte-avantages-nouveau">{av.nouveau}</p>
        </aside>
        )}
      </div>
    );
  }

  const identifiant = session.telephone ? telephoneLisible(session.telephone) : session.email ?? "";
  const nomBoutique = joindre?.boutique ?? "La boutique";
  const autreCompte = ailleurs ? (
    <div className="compte-ailleurs" role="status">
      <p><b>{t.compte.ailleursTitre}</b> {t.compte.ailleursTexte}</p>
      <div className="compte-supprimer-actions">
        {canauxDe(verification).includes("email") ? (
          <button type="button" className="btn btn-primaire" onClick={() => void deconnecter(false, "email")}>{t.compte.ailleursEmail}</button>
        ) : null}
        <a className="btn btn-second" href="/suivi">{t.compte.ailleursSuivi}</a>
      </div>
    </div>
  ) : numeroAilleurs ? (
    <div className="compte-ailleurs" role="status">
      <p><b>{t.compte.ailleursNumeroTitre}</b> {t.compte.ailleursNumeroTexte(numeroAilleurs)}</p>
      <div className="compte-supprimer-actions">
        <button type="button" className="btn btn-primaire" onClick={() => void deconnecter(false, "sms")}>{t.compte.ailleursNumero}</button>
        <a className="btn btn-second" href="/suivi">{t.compte.ailleursNumeroSuivi}</a>
      </div>
    </div>
  ) : null;
  const reessayerCommandes = () => { setRelectureCommandes((n) => n + 1); };
  // Une commande corrigée : le carnet et le nom du compte ont pu l'être avec elle (public.corriger_ma_commande).
  const apresCorrection = () => { reessayerCommandes(); relireProfil(); };
  // Les commandes que le client peut encore corriger : son compte propose d'y appliquer ce qu'il y change.
  const corrigeables = (commandes ?? []).filter((c) => c.corrigeable)
    .map((c) => ({ numero: c.numero, retrait: c.mode_livraison === "retrait", adresse: adresseDe(c.adresse) }));
  const charge = erreurProfil ? <ErreurChargement titre={t.compte.espace.erreurProfil} reessayer={relireProfil} /> : <SqueletteFormulaire />;
  return (
    <div className="compte compte-tableau">
      <MenuCompte rubrique={rubrique} aller={aller} nom={profil?.client?.nom ?? null} identifiant={identifiant}
        compteCommandes={commandes?.length ?? null} compteAdresses={profil?.adresses.length ?? null}
        favoris={favoris} deconnecter={() => void deconnecter()} charge={profil !== null || erreurProfil} />

      <div className="compte-principal" ref={refPrincipal} tabIndex={-1} aria-labelledby="rubrique-titre">
      {rubrique === "tableau" ? (
        <>
          {autreCompte}
          <Accueil profil={profil} commandes={commandes} erreur={erreurListe} reessayer={reessayerCommandes} aller={aller} motDePasse={motDePasse} fermee={joindre?.fermee}
            attendu={<AttenduAuCompte boutiqueId={boutiqueId} devis={devis} demandes={demandes} />} />
          <MesAvoirs boutiqueId={boutiqueId} />
          <MaFidelite boutiqueId={boutiqueId} />
        </>
      ) : rubrique === "informations" ? (
        profil ? <MesInformations boutiqueId={boutiqueId} profil={profil} surProfil={setProfil} enAttente={corrigeables} surCorrection={apresCorrection} /> : charge
      ) : rubrique === "adresses" ? (
        profil ? <MesAdresses boutiqueId={boutiqueId} profil={profil} surProfil={setProfil} enAttente={corrigeables} surCorrection={apresCorrection} /> : charge
      ) : rubrique === "securite" ? (
        <Securite profil={profil} motDePasse={motDePasse} deconnecter={(partout) => void deconnecter(partout)} />
      ) : rubrique === "donnees" ? (
        <MesDonnees profil={profil} commandes={commandes} boutique={nomBoutique} aller={aller}
          suppression={<SupprimerCompte boutiqueId={boutiqueId} boutique={nomBoutique} surSuppression={() => setSupprime(true)} />} />
      ) : (
      <div className="compte-rubrique">
      <header className="compte-rubrique-tete">
        <h2 id="rubrique-titre">{t.compte.espace.commandes}</h2>
        <p className="legende">{t.compte.espace.commandesTexte}</p>
      </header>
      {autreCompte}
      {pro ? <EspacePro boutiqueId={boutiqueId} /> : null}
      {devis ? <MesDevis boutiqueId={boutiqueId} /> : null}
      <MesMessages boutiqueId={boutiqueId} boutique={nomBoutique} />

      {erreurListe ? (
        <ErreurChargement titre={t.compte.erreur} reessayer={reessayerCommandes} />
      ) : commandes === null ? (
        <SqueletteCommandes />
      ) : commandes.length === 0 ? (
        <div className="listing-vide compte-vide">
          <h2>{t.compte.aucune}</h2>
          <p>{parSms ? t.compte.aucuneTexte : t.compte.aucuneTexteEmail}</p>
          {joindre?.fermee ? null : <a className="btn btn-primaire" href="/catalogue">{t.compte.commander}</a>}
        </div>
      ) : (
        <>
          {demandes.length > 0 ? (
            <section className="sav-mes" id="mes-sav" aria-labelledby="sav-mes-titre">
              <h2 id="sav-mes-titre">{t.sav.mesDemandes}</h2>
              <ul role="list">
                {demandes.map((d) => {
                  const issue = d.issue ? t.sav.issue[d.issue] : "";
                  return (
                    <li key={d.numero} className="sav-mes-ligne" data-statut={d.statut}>
                      <span className="sav-mes-texte">
                        <b>{d.quantite && d.quantite > 1 ? `${d.quantite} × ` : ""}{d.produit_nom}</b>
                        <span className="legende">{d.numero} · {t.sav.surCommande(d.commande)}{d.souhait && !d.issue ? ` · ${t.sav.souhaitDit(t.sav.souhaits[d.souhait])}` : ""}</span>
                      </span>
                      <span className="sav-mes-statut">{t.sav.statut[d.statut] ?? d.statut}{issue ? ` : ${issue}` : ""}{d.change_le && d.statut !== "nouvelle" ? `, ${t.sav.depuis(jourDit(d.change_le))}` : ""}</span>
                      {(d.mots ?? []).map((m) => <ReponseBoutique key={m.le} texte={m.mot} le={m.le} boutique={nomBoutique} titre={t.sav.mot} />)}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <ul className="compte-liste" role="list">
            {commandes.map((c) => (
              <Carte
                key={c.numero}
                c={c}
                boutiqueId={boutiqueId}
                sav={sav}
                demandes={demandes}
                surDemande={() => setRelecture((n) => n + 1)}
                avis={avis}
                avisPhotos={avisPhotos}
                mesAvis={mesAvis}
                surAvis={() => setRelectureAvis((n) => n + 1)}
                joindre={joindre}
                retourOffert={retourOffert}
                chezLui={chezLui}
                surAnnulation={() => setRelectureCommandes((n) => n + 1)}
                surCorrection={apresCorrection}
              />
            ))}
          </ul>
        </>
      )}
      </div>
      )}
      </div>
    </div>
  );
}

/** « Supprimer mon compte », au pied de la page : replié, puis une
 *  confirmation ; la base refuse tant qu'une commande, une demande de SAV
 *  ou un devis est en cours, et le dit (public.supprimer_mon_compte). */
function SupprimerCompte({ boutiqueId, boutique, surSuppression }: { boutiqueId: string; boutique: string; surSuppression: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  async function supprimer() {
    setEnvoi(true);
    setRefus(null);
    const { data, error } = await supabaseNavigateur().rpc("supprimer_mon_compte", { p_boutique_id: boutiqueId });
    const r = data as { ok?: boolean; raison?: string } | null;
    if (error || !r?.ok) {
      setEnvoi(false);
      setRefus(t.compte.supprimer.refus[r?.raison ?? "erreur"] ?? t.compte.supprimer.refus.erreur);
      return;
    }
    // La session ne vaut plus rien : on l'oublie ici aussi.
    await supabaseNavigateur().auth.signOut({ scope: "local" }).catch(() => {});
    surSuppression();
  }
  return (
    <section className="espace-panneau compte-supprimer-cadre" aria-labelledby="compte-supprimer-titre">
      <h3 id="compte-supprimer-titre">{t.compte.supprimer.ouvrir}</h3>
      <p className="legende">{t.compte.supprimer.texte(boutique)}</p>
      {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
      {ouvert ? (
        <div className="compte-supprimer-confirmer" role="group" aria-labelledby="compte-supprimer-question">
          <p id="compte-supprimer-question"><b>{t.compte.supprimer.question}</b></p>
          <div className="compte-supprimer-actions">
            <button type="button" className="btn btn-second compte-supprimer-oui" autoFocus disabled={envoi} aria-busy={envoi || undefined} onClick={() => void supprimer()}>
              {envoi ? t.compte.supprimer.enCours : t.compte.supprimer.confirmer}
            </button>
            <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setRefus(null); }}>{t.compte.supprimer.annuler}</button>
          </div>
        </div>
      ) : (
        <div className="espace-actions">
          <button type="button" className="btn btn-second compte-supprimer-oui" onClick={() => setOuvert(true)}>{t.compte.supprimer.ouvrir}…</button>
        </div>
      )}
    </section>
  );
}

/** Sous une commande livrée ou retirée (une vente à distance, pas au
 *  comptoir), tant que le délai court : le droit de se rétracter, dit, et de
 *  quoi l'exercer. La date vient de la base (private.fin_retractation : les
 *  jours ouvrables de la boutique, plus trois jours pour les fêtes mobiles) :
 *  celle qu'on lit est celle qu'elle accepte, jusqu'à minuit (alpha, clients
 *  N067 : le bouton partait à l'heure de la livraison). */
function Retractation({ c, joindre, retourOffert, boutiqueId, surDemande }: {
  c: CommandeMienne; joindre: Joindre | null; /** Les frais de retour sont pour la boutique (legal.retour_frais). */ retourOffert: boolean; boutiqueId: string; surDemande: () => void;
}) {
  // L'heure, lue une fois (le rendu reste pur).
  const [maintenant] = useState(() => Date.now());
  const [ouvert, setOuvert] = useState(false);
  const [mot, setMot] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  // Ce qu'il lui reste, moins ce qui est déjà revenu ; un seul article, une seule pièce : rien à choisir (bêta, Hajer H031).
  const rendables = c.lignes.map((l) => ({ ...l, reste: l.quantite - Number(c.revenues?.[l.id] ?? 0) })).filter((l) => l.reste > 0);
  const unique = rendables.length === 1 && rendables[0].reste === 1;
  const [choix, setChoix] = useState<Record<string, number>>({});
  const rendus = unique ? { [rendables[0].id]: 1 } : choix;
  const choisies = rendables.filter((l) => rendus[l.id]);
  if (c.statut !== "livree" || !c.livree_le || c.sur_place) return null;
  const jour = (iso: string) => dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" }).format(new Date(iso));
  // Déjà demandée : elle se dit, avec la suite (revue de Luna : la demande vivait dans WhatsApp, rien au backoffice).
  if (c.retractation_demandee_le) {
    return (
      <div className="compte-joindre legende compte-retractation" data-demandee="">
        <p>
          {c.retractation_traitee_le
            ? t.compte.retractationTraitee(jour(c.retractation_demandee_le), jour(c.retractation_traitee_le))
            : t.compte.retractationEnvoyee(jour(c.retractation_demandee_le))}
        </p>
        {c.retractation_articles?.length ? <p>{t.compte.retractationRendez(c.retractation_articles.map((a) => `${a.quantite} × ${a.nom}${a.libelle ? ` · ${a.libelle}` : ""}`).join(", "))}</p> : null}
        {c.retractation_message ? <p className="compte-mot">« {c.retractation_message} »</p> : null}
        {(c.retractation_reponses ?? []).map((r, i) => <ReponseBoutique key={i} texte={r.texte} le={r.le} boutique={joindre?.boutique ?? t.compte.laBoutique} />)}
      </div>
    );
  }
  // Tout est déjà revenu (retour, échange) : plus rien à rendre, et « Que rendez-vous ? » n'avait rien à cocher.
  if (attendSonColis(c) || rendables.length === 0) return null;
  if (!c.retractation_jusqu_a || maintenant > Date.parse(c.retractation_jusqu_a)) return null;
  const recue = jour(c.livree_le);
  // Ce qu'il a payé ces pièces : la base le dit, comme au formulaire de la boutique. Les deux lisent la même somme.
  const rendu = choisies.reduce((s, l) => s + valeurRendue({ valeur: c.valeurs?.[l.id] ?? 0, quantite: l.quantite, deja: l.quantite - l.reste }, rendus[l.id]), 0);
  const somme = rendu > 0 ? formatePrix(rendu) : null;
  async function demander() {
    if (choisies.length === 0) { setRefus(t.compte.retractationRien); return; }
    setEnvoi(true);
    setRefus(null);
    const { data, error } = await supabaseNavigateur().rpc("demander_retractation", { p_boutique_id: boutiqueId, p_numero: c.numero, p_message: mot || null, p_lignes: choisies.map((l) => ({ ligne_id: l.id, quantite: rendus[l.id] })) });
    const r = data as { ok?: boolean; raison?: string } | null;
    setEnvoi(false);
    if (error || !r?.ok) {
      setRefus(t.compte.retractationRefus[r?.raison ?? "erreur"] ?? t.compte.retractationRefus.erreur);
      return;
    }
    previensEquipe();
    surDemande();
  }
  const entre = ouvert ? "" : " · ";
  return (
    <div className="compte-joindre legende compte-retractation">
      <p>
        {t.compte.retractation(recue, jour(c.retractation_jusqu_a))}{" "}
        {!ouvert ? <button type="button" className="btn-lien" onClick={() => setOuvert(true)}>{t.compte.demanderRetractation}</button> : null}
        {joindre?.whatsapp ? (
          <>{entre}<a href={`https://wa.me/${joindre.whatsapp}?text=${encodeURIComponent(t.compte.messageRetractation(c.numero))}`} target="_blank" rel="noopener noreferrer">
            {t.compte.ecrireRetractation}
          </a></>
        ) : joindre?.telephone ? <>{entre}<a href={joindre.telephone}>{t.compte.appelerRetractation}</a></>
          : <>{entre}<a href="/conditions-de-vente#retractation">{t.compte.voirRetractation}</a></>}
      </p>
      {ouvert ? (
        <div className="compte-annuler compte-annuler-ouvert" role="group" aria-label={t.compte.demanderRetractation}>
          {(c.peut_dire ?? []).includes("echange") ? <p><b>{t.compte.retractationEchange}</b></p>
            : (c.peut_dire ?? []).includes("message") ? <p><b>{t.compte.retractationMessage}</b></p> : null}
          <p>{t.compte.retractationTexte}</p>
          {unique ? null : (
            <fieldset className="compte-retractation-choix">
              <legend>{t.compte.retractationQuoi}</legend>
              {rendables.map((l) => (
                <div key={l.id}>
                  <label>
                    <input type="checkbox" checked={Boolean(rendus[l.id])} onChange={(e) => { setRefus(null); setChoix((x) => ({ ...x, [l.id]: e.target.checked ? l.reste : 0 })); }} />
                    <span>{l.produit_nom}{l.variante_libelle ? <span className="legende compte-detail-combien">{l.variante_libelle}</span> : null}</span>
                  </label>
                  {l.reste > 1 && rendus[l.id] ? (
                    <span className="compte-retractation-combien">
                      <select aria-label={t.compte.retractationCombien(l.produit_nom)} value={rendus[l.id]} onChange={(e) => setChoix((x) => ({ ...x, [l.id]: Number(e.target.value) }))}>
                        {Array.from({ length: Math.min(l.reste, 100) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                      </select> <span className="legende">{t.compte.retractationSur(l.reste)}</span>
                    </span>
                  ) : null}
                </div>
              ))}
            </fieldset>
          )}
          <p role="status">{t.compte.retractationPrix(somme, retourOffert, choisies.reduce((n, l) => n + rendus[l.id], 0))}</p>
          <label className="compte-retractation-mot">
            <span>{t.compte.retractationMot}</span>
            <textarea rows={2} maxLength={500} value={mot} onChange={(e) => setMot(e.target.value)} />
          </label>
          {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
          <div className="compte-supprimer-actions">
            <button type="button" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined} onClick={() => void demander()}>
              {envoi ? t.compte.retractationEnCours : t.compte.retractationConfirmer}
            </button>
            <button type="button" className="btn btn-second" onClick={() => setOuvert(false)}>{t.compte.retractationFermer}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Le rang d'une commande sur sa frise ; refusée ou annulée : pas de frise. */
const RANG_FRISE: Record<string, number> = { a_arbitrer: 0, recue: 0, confirmee: 1, expediee: 2, livree: 3 };

/** Reçue → confirmée → expédiée (prête) → livrée (retirée) : l'étape du
 *  moment est marquée, celles d'avant sont faites. */
function Frise({ statut, retrait }: { statut: string; retrait: boolean }) {
  const rang = RANG_FRISE[statut];
  if (rang === undefined) return null;
  const etapes = retrait ? t.compte.friseRetrait : t.compte.frise;
  return (
    <ol className="compte-frise" aria-label={t.compte.friseAria}>
      {etapes.map((e, i) => (
        <li key={e} data-faite={i <= rang ? "" : undefined} aria-current={i === rang ? "step" : undefined} style={{ "--i": i } as React.CSSProperties}>
          <span className="compte-frise-point" aria-hidden="true">
            {i < rang || (i === rang && rang === etapes.length - 1) ? <Coche taille={11} /> : null}
          </span>
          <span className="compte-frise-nom">{e}</span>
        </li>
      ))}
    </ol>
  );
}

/** Ce qu'on lit d'une commande : son numéro, sa date, son état et sa frise,
 *  son contenu, où elle va et le suivi du transporteur. Partagé avec le
 *  suivi sans compte (SuiviCommande.tsx). */
export function ResumeCommande({ c, recu = null, facture = null, fermee = null }: { c: CommandeMienne; recu?: string | null; facture?: (() => void) | null; /** La vitrine est fermée. */ fermee?: EtatFermee | null }) {
  const retrait = c.mode_livraison === "retrait";
  const etat = phraseEtat(c, fermee);
  const prevue = livraisonPrevue(c.prevue);
  const retard = retardDe(c.prevue);
  // (boutique fermée, colis pas parti : on ne lui réclame rien)
  const vend = !fermee || fermee === "pause";
  const aPayer = vend ? rappelJePaie(c) : null;
  const aLaRemise = vend || c.statut === "expediee" ? quiRegle(c) : null;
  const confirmee = c.confirmation ? phraseConfirmation(c.confirmation, c.mode_livraison === "retrait") : null;
  const articles = c.lignes.reduce((n, l) => n + l.quantite, 0);
  const vignettes = c.lignes.slice(0, 3);
  const suivi = !retrait && (c.transporteur || c.numero_suivi) ? t.compte.suivi(c.transporteur, c.numero_suivi) : null;
  const magasin = c.magasin ? magasinEnLigne(c.magasin) : t.commande.modeRetrait.toLowerCase();
  const destination = retrait
    ? (c.statut === "livree" ? t.compte.retireeA(magasin) : t.compte.retraitA(magasin))
    : c.ville
      ? t.compte.livraisonA(lieu(c.ville, c.gouvernorat))
      : null;
  return (
    <>
      <div className="compte-carte-tete">
        <div>
          <p className="compte-numero">{c.numero}</p>
          {c.echange_de ? <p className="legende">{t.suites.echangeDe(c.echange_de)}</p> : null}
          <p className="legende">{t.compte.passeeLe(JOUR.format(new Date(c.cree_le)))}</p>
        </div>
        <span className="compte-statut">{statutDit(c)}</span>
      </div>
      <Frise statut={c.statut} retrait={retrait} />
      {etat ? <p className="compte-etat">{etat}</p> : null}
      {confirmee ? <p className="compte-confirmation legende">{confirmee}</p> : null}
      {/* Un cadeau qu'il paie lui-même : ce qu'il lui reste à faire, avant que le colis parte. */}
      {aPayer ? <p className="compte-precommande" data-a-payer=""><Billets taille={15} /> <span>{aPayer}</span></p> : null}
      {prevue ? <p className="compte-precommande"><Camion taille={15} /> {t.compte.prevue(prevue)}</p> : null}
      {retard && t.compte.enRetard[c.statut] ? <p className="compte-precommande" data-retard=""><Calendrier taille={15} /> <b>{t.compte.enRetard[c.statut](retard)}</b></p> : null}
      {c.attend_pieces && ["a_arbitrer", "recue", "confirmee"].includes(c.statut) ? (
        <p className="compte-precommande"><Calendrier taille={15} /> {t.precommande.suivi(c.arrivage_prevu ? jourPrevu(c.arrivage_prevu) : null)}</p>
      ) : null}
      <div className="compte-contenu">
        <span className="compte-vignettes" aria-hidden="true">
          {vignettes.map((l, i) => (
            <span key={`${l.produit_nom}-${i}`} className="tunnel-vignette">
              {l.image ? <Image src={urlFichier(l.image)} alt="" fill sizes="48px" /> : <span className="attente-photo"><span className="filigrane" /></span>}
            </span>
          ))}
          {c.lignes.length > 3 ? <span className="compte-plus">+{c.lignes.length - 3}</span> : null}
        </span>
        <span className="compte-resume">
          <span>{c.lignes.map((l) => l.produit_nom).join(", ")}</span>
          <span className="legende">{t.compte.articles(articles)} · {c.echange_de && c.total_millimes === 0 ? t.suites.rienAPayer : <Prix millimes={c.total_millimes} />}{c.payee_en_ligne ? ` · ${t.compte.payeeEnLigne}` : c.remboursee ? ` · ${t.compte.payeePuisRemboursee}` : c.reglement && c.total_millimes > 0 && !["annulee", "refusee"].includes(c.statut) ? ` · ${ouEnEstSaCommande(c.reglement, c.total_millimes, formatePrix)}` : aLaRemise ? ` · ${aLaRemise}` : null}</span>
        </span>
      </div>
      <DetailCommande c={c} recu={recu} facture={facture} />
      {(c.remboursements ?? []).map((r, i) => <p key={i} className="compte-suite" data-genre="changement">{phraseRemboursement(r)}</p>)}
      {destination || suivi ? (
        <p className="compte-destination legende">
          {destination}
          {destination && suivi ? " · " : ""}
          {suivi}
        </p>
      ) : null}
      {c.note_client ? <p className="compte-note legende">{t.commande.votrePrecision} : « {c.note_client} »</p> : null}
      {c.a_rendre?.length && ["confirmee", "expediee"].includes(c.statut) ? (
        <p className="compte-suite" data-genre="changement">{t.suites.aRendre(c.a_rendre.map((p) => `${p.quantite} × ${p.nom}${p.libelle ? ` · ${p.libelle}` : ""}`).join(", "), retrait)}</p>
      ) : null}
      {c.reprise && c.statut === "livree" ? (
        <p className="compte-suite" data-genre="changement">{t.suites.reprise(c.reprise.pieces.map((p) => `${p.quantite} × ${p.nom}${p.libelle ? ` · ${p.libelle}` : ""}`).join(", "), c.reprise.a_rendre_millimes ? formatePrix(c.reprise.a_rendre_millimes) : null, c.autre_recoit)}</p>
      ) : null}
      {c.gardee && ["confirmee", "expediee"].includes(c.statut) ? <p className="compte-suite" data-genre="changement">{t.suites.gardee(retrait)}</p> : null}
      {c.rendu && !["annulee", "refusee"].includes(c.statut) ? <p className="compte-suite" data-genre="changement">{phraseRendu(c.rendu, retrait, c.statut === "livree")}</p> : null}
    </>
  );
}

export type Joindre = {
  boutique: string;
  whatsapp: string | null;
  telephone: string | null;
  email?: string | null;
  /** La page Contact a un formulaire. */
  formulaire?: boolean;
  /** La boutique appelle pour confirmer chaque commande. */
  rappel?: boolean;
  /** Vitrine suspendue, fermée ou en pause : rien ne s'achète, et « elle vous appelle » n'est plus promis (lib/boutique-fermee.ts). */
  fermee?: EtatFermee | null;
};

/** Pas encore partie : une taille à changer, ou l'annuler — on le dit à la boutique, le numéro déjà écrit (« Mes
 *  commandes », et « Suivre ma commande » sans compte). Celle qu'il annule lui-même a son bouton au-dessus. Une boutique qui ne donne aucun moyen de la joindre laissait le client sans un mot (N014) : on lui dit
 *  alors l'issue qui reste — l'appel de confirmation, ou le refus du colis.
 *  Revenue sans que le client l'ait refusée (absent, un souci du livreur), ou pas retirée : la reprendre. */
export function JoindreBoutique({ c, joindre }: {
  c: Pick<CommandeMienne, "numero" | "statut" | "mode_livraison" | "refus_origine" | "colis_perdu" | "corrigeable" | "payee_en_ligne" | "annulable" | "peut_dire" | "demandes">;
  joindre: Joindre | null;
}) {
  const enCours = ["recue", "a_arbitrer", "confirmee"].includes(c.statut);
  // En route, ou prête au magasin : c'est là qu'on a le plus de questions (N047, la ligne disparaissait).
  const enRoute = c.statut === "expediee";
  const aReprendre = c.statut === "refusee" && c.refus_origine !== "client";
  if (!joindre || (!enCours && !enRoute && !aReprendre)) return null;
  const retrait = c.mode_livraison === "retrait";
  const message = enCours || enRoute ? t.compte.messageCommande(c.numero) : c.colis_perdu ? t.compte.messagePerdu(c.numero) : retrait ? t.compte.messageRetrait(c.numero) : t.compte.messageRenvoi(c.numero);
  const liens = [
    joindre.whatsapp ? <a key="w" href={`https://wa.me/${joindre.whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">{t.compte.ecrireBoutique}</a> : null,
    joindre.telephone ? <a key="t" href={joindre.telephone}>{joindre.whatsapp ? t.compte.ouAppeler : t.compte.appelerBoutique}</a> : null,
  ].filter(Boolean);
  if (liens.length === 0 && joindre.email) liens.push(<a key="e" href={`mailto:${joindre.email}?subject=${encodeURIComponent(c.numero)}&body=${encodeURIComponent(message)}`}>{t.compte.laContacter}</a>);
  if (liens.length === 0 && joindre.formulaire) liens.push(<a key="f" href="/contact">{t.compte.laContacter}</a>);
  // Elle n'appelle pas : « dites-le-lui quand elle vous appelle » n'est plus une issue, la relance (dessous) en est une.
  // Fermée : ni appel à attendre, ni colis à refuser ; « Laisser un message » est dessous.
  const issue = liens.length > 0 || !enCours || boutiqueTarde(c) || joindre.fermee ? null
    : joindre.rappel && c.statut !== "confirmee" ? t.compte.auMomentDeLAppel
    : c.payee_en_ligne ? null
    : retrait ? t.compte.neVenezPas : t.compte.refuserALaRemise;
  if (liens.length === 0 && !issue) return null;
  const question = enRoute ? (retrait ? t.compte.questionRetrait : t.compte.questionColis)
    : !enCours ? t.compte.laVeutToujours
    : c.annulable ? (c.corrigeable ? t.compte.changerArticlesSeuls : t.compte.changerCommande)
    : c.corrigeable ? t.compte.changerArticles : t.compte.changerCommande;
  return (
    <p className="compte-joindre legende">
      {question}{" "}
      {issue ?? liens.map((l, i) => <span key={i}>{i > 0 ? ` ${t.compte.ou} ` : null}{l}</span>)}
    </p>
  );
}

function Carte({ c, boutiqueId, sav, demandes, surDemande, avis, avisPhotos, mesAvis, surAvis, joindre, retourOffert, chezLui, surAnnulation, surCorrection }: {
  c: CommandeMienne;
  boutiqueId: string;
  sav: boolean;
  demandes: DemandeMienne[];
  surDemande: () => void;
  avis: boolean;
  avisPhotos: boolean;
  mesAvis: MonAvis[];
  surAvis: () => void;
  joindre: Joindre | null;
  retourOffert: boolean;
  /** Son adresse du carnet, écrite d'avance s'il fait livrer un retrait. */
  chezLui: AdresseCommande | null;
  surAnnulation: () => void;
  surCorrection: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [envoyee, setEnvoyee] = useState<{ numero: string; photos: EnvoiPhotos } | null>(null);
  // Le formulaire refermé : le focus revient au message « Demande envoyée »,
  // ou (« Annuler ») au bouton qui l'avait ouvert — au premier des deux rendu.
  const rendreFocus = useRef(false);
  const ouvertesIci = demandes.filter((d) => d.commande === c.numero && (d.statut === "nouvelle" || d.statut === "en_cours"));
  const toutesPrises = c.lignes.length > 0 && c.lignes.every((l) => ouvertesIci.some((d) => d.ligne_id === l.id));
  const cloturee = ["livree", "refusee", "annulee"].includes(c.statut);
  // « Demander une facture » : son message à la boutique s'ouvre, déjà commencé (bêta, Hajer H013).
  // « Ce n'est pas moi », sous ce qu'on a écrit au suivi : le même formulaire, commencé autrement (clients N079).
  const [amorce, setAmorce] = useState<{ texte: string; n: number } | null>(null);
  const commencer = (texte: string) => setAmorce((a) => ({ texte, n: (a?.n ?? 0) + 1 }));
  const peutDemander = c.statut === "livree" && !c.tout_rendu && (!c.facture || Boolean(c.facture.documents?.length && !c.facture.numero)) && !c.echange_de && (c.peut_dire ?? []).includes("message");

  return (
    <li className="compte-carte" data-statut={c.statut} data-cloturee={cloturee ? "" : undefined}>
      <ResumeCommande c={c} recu={aUnRecu(c) ? `/compte/recu?n=${encodeURIComponent(c.numero)}` : null} facture={peutDemander ? () => commencer(t.compte.detail.factureAmorce) : null} fermee={joindre?.fermee} />
      {c.corrigeable ? (
        <CorrigerCommande key={c.numero} numero={c.numero} adresse={champsDe(c.adresse)} carnet retrait={c.mode_livraison === "retrait"} livrable={!c.echange_de} convenu={Boolean(c.reglement)} luiPaie={c.je_paie} chezLui={chezLui} surCorrection={surCorrection} />
      ) : null}
      {c.annulable ? <AnnulerMaCommande boutiqueId={boutiqueId} numero={c.numero} surAnnulation={surAnnulation} /> : null}
      <JoindreBoutique c={c} joindre={joindre} />
      <LireSuites s={c} finie={cloturee} boutique={joindre?.boutique ?? t.compte.laBoutique} numero={c.numero} surDemande={surAnnulation} pasMoi={() => commencer(t.suites.demande.pasMoi.amorce)} />
      <DireALaBoutique key={amorce?.n ?? 0} numero={c.numero} lignes={c.lignes} s={c} surDemande={() => { setAmorce(null); surAnnulation(); }} amorce={amorce?.texte ?? null} />
      <Retractation c={c} joindre={joindre} retourOffert={retourOffert} boutiqueId={boutiqueId} surDemande={surAnnulation} />
      {c.statut === "livree" && !joindre?.fermee ? <Recommander boutiqueId={boutiqueId} numero={c.numero} /> : null}
      {sav && c.statut === "livree" ? (
        <div className="sav-carte">
          {envoyee ? <p className="sav-envoyee" role="status" tabIndex={-1} ref={(m) => { if (m && rendreFocus.current) { rendreFocus.current = false; m.focus({ preventScroll: true }); } }}><Coche taille={16} /> {t.sav.envoyee(envoyee.numero)}{envoyee.photos.photos ? ` ${t.sav.photosJointes(envoyee.photos.photos)}` : ""}{envoyee.photos.erreur ? ` ${t.avis.photoRatee(envoyee.photos.erreur)}` : ""}</p> : null}
          {toutesPrises ? (
            /* Chaque article a déjà sa demande ouverte : un formulaire qui ne
               peut rien envoyer s'ouvrait (« Envoyer » grisé, sans un mot).
               Juste envoyée, la confirmation au-dessus suffit. */
            envoyee ? null : (
              <p className="legende sav-deja">
                {ouvertesIci.map((d) => `${d.produit_nom} : ${t.sav.enCoursSurArticle(d.numero)}`).join(" · ")}. {t.sav.enCoursSuite}
              </p>
            )
          ) : ouvert ? (
            <Signaler
              boutiqueId={boutiqueId}
              commande={c}
              ouvertes={ouvertesIci}
              fermer={() => { rendreFocus.current = true; setOuvert(false); }}
              envoye={(numero, photos) => {
                rendreFocus.current = true;
                setOuvert(false);
                setEnvoyee({ numero, photos });
                surDemande();
              }}
            />
          ) : (
            <button type="button" className="btn-lien sav-signaler" ref={(b) => { if (b && rendreFocus.current) { rendreFocus.current = false; b.focus(); } }}
                    onClick={() => { setEnvoyee(null); setOuvert(true); }} aria-expanded={false}>
              {t.sav.signaler}
            </button>
          )}
        </div>
      ) : null}
      {avis && c.statut === "livree" && !attendSonColis(c) ? (
        <AvisCommande
          boutiqueId={boutiqueId}
          numero={c.numero}
          lignes={c.lignes}
          mesAvis={mesAvis}
          signature={c.adresse?.nom ? nomPublic(c.adresse.nom) : null}
          surAvis={surAvis}
          photos={avisPhotos}
        />
      ) : null}
    </li>
  );
}

type LigneRecommandee = {
  variante_id: string; produit_id: string; produit_slug: string; sku: string; libelle: string; quantite: number; quantite_min: number | null;
  prix_millimes: number; stock: number; image: string | null; disponible: boolean;
};

/** « Commander à nouveau » : les articles d'une commande livrée, remis au
 *  panier tels qu'ils sont vendus aujourd'hui (public.recommander — prix et
 *  stock du jour ; le panier et le tunnel revérifient), et le tiroir du
 *  panier s'ouvre. Une pièce manque : on le dit, ici, sous la commande. */
function Recommander({ boutiqueId, numero }: { boutiqueId: string; numero: string }) {
  const [etat, setEtat] = useState<"repos" | "envoi" | "erreur" | { ajoutes: number; absents: string[] }>("repos");
  async function remettre() {
    setEtat("envoi");
    const { data, error } = await supabaseNavigateur().rpc("recommander", { p_boutique_id: boutiqueId, p_numero: numero });
    if (error || !Array.isArray(data) || data.length === 0) { setEtat("erreur"); return; }
    const lignes = data as LigneRecommandee[];
    const absents = lignes.filter((l) => !l.disponible).map((l) => l.libelle);
    let ajoutes = 0;
    for (const l of lignes.filter((x) => x.disponible)) {
      const min = Math.max(1, l.quantite_min ?? 1);
      ajouteAuPanier({
        varianteId: l.variante_id, produitId: l.produit_id, produitSlug: l.produit_slug, sku: l.sku, libelle: l.libelle,
        quantite: Math.min(Math.max(l.quantite, min), l.stock), prixMillimesAjout: l.prix_millimes,
        // Il en reste moins qu'il n'en avait pris : sa ligne le dit, au panier (alpha, clients N073).
        ...(l.stock < l.quantite ? { dejaPris: l.quantite } : {}),
        ...(l.image ? { image: l.image } : {}), ...(min > 1 ? { quantiteMin: min } : {}),
      }, l.stock);
      ajoutes += 1;
    }
    setEtat(absents.length === 0 ? "repos" : { ajoutes, absents });
    // Le panier s'ouvre sur le côté, ici même : on y vérifie, puis « Commander ».
    if (ajoutes > 0) ouvrePanier();
  }
  return (
    <div className="compte-recommander">
      {typeof etat === "object" ? (
        <p className="legende" role="status">
          {t.compte.recommanderPartiel(etat.ajoutes, etat.absents)}{" "}
          {etat.ajoutes > 0 ? <button type="button" className="btn-lien" onClick={ouvrePanier}>{t.compte.recommanderVoirPanier}</button> : null}
        </p>
      ) : etat === "erreur" ? (
        <p className="legende" role="alert">{t.compte.recommanderErreur}</p>
      ) : null}
      {typeof etat === "object" ? null : (
        <button type="button" className="btn btn-second" onClick={remettre} disabled={etat === "envoi"} aria-busy={etat === "envoi" || undefined}>
          {etat === "envoi" ? t.compte.recommanderEnCours : t.compte.recommander}
        </button>
      )}
    </div>
  );
}

/** Le formulaire de la demande : l'article (s'il y en a plusieurs), le
 *  numéro de série, ce qui ne va pas. La base revérifie tout. */
function Signaler({ boutiqueId, commande, ouvertes, fermer, envoye }: {
  boutiqueId: string;
  commande: CommandeMienne;
  ouvertes: DemandeMienne[];
  fermer: () => void;
  envoye: (numero: string, photos: EnvoiPhotos) => void;
}) {
  const libres = commande.lignes.filter((l) => !ouvertes.some((d) => d.ligne_id === l.id));
  // Plusieurs articles : aucun n'est choisi d'office, on signalait le premier sans le voir (alpha, clients N050).
  const [article, setArticle] = useState(commande.lignes.length === 1 ? libres[0]?.id ?? "" : "");
  const [quantite, setQuantite] = useState(1);
  const recues = commande.lignes.find((l) => l.id === article)?.quantite ?? 1;
  const { choisies, setChoisies } = usePhotosJointes();
  const [serie, setSerie] = useState("");
  const [souhait, setSouhait] = useState("");
  const [probleme, setProbleme] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const refProbleme = useRef<HTMLTextAreaElement>(null);
  const refFormulaire = useRef<HTMLFormElement>(null);
  const id = `sav-${commande.numero}`;
  // Ouvert d'un geste : le curseur va au premier choix (l'article, s'il y en a
  // plusieurs ; sinon ce qui ne va pas) — il restait sur la page.
  useEffect(() => {
    const premier = commande.lignes.length > 1
      ? refFormulaire.current?.querySelector<HTMLInputElement>("input[type=radio]:not(:disabled)")
      : refProbleme.current;
    premier?.focus({ preventScroll: true });
    refFormulaire.current?.scrollIntoView({ block: "nearest" });
  }, [commande.lignes.length]);

  async function envoyer() {
    if (!article) {
      setErreur(t.sav.articleRequis);
      refFormulaire.current?.querySelector<HTMLInputElement>("input[type=radio]:not(:disabled)")?.focus();
      return;
    }
    if (probleme.trim().length < 10) {
      setErreur(t.sav.problemeInvalide);
      refProbleme.current?.focus();
      return;
    }
    setEnvoi(true);
    setErreur(null);
    const { data, error } = await supabaseNavigateur().rpc("sav_demander", {
      p_boutique_id: boutiqueId, p_numero_commande: commande.numero, p_ligne_id: article,
      p_numero_serie: serie.trim() || null, p_description: probleme.trim(), p_quantite: Math.min(quantite, recues), p_souhait: souhait || null,
    });
    if (error) {
      setEnvoi(false);
      setErreur(["deja", "quantite", "trop", "description", "serie", "statut", "module"].includes(error.hint ?? "") ? error.message : t.sav.erreur);
      return;
    }
    // La demande est partie ; ses photos la suivent, et si l'une n'arrive pas, le message le dit.
    const rendu = data as { numero: string; id: string };
    const suite = choisies.length ? await envoyerPhotos("/compte/sav/photos", "sav_id", rendu.id, choisies) : { photos: 0, erreur: null };
    setEnvoi(false);
    previensEquipe();
    envoye(rendu.numero, suite);
  }

  return (
    <form
      ref={refFormulaire}
      className="sav-formulaire"
      aria-labelledby={`${id}-titre`}
      onSubmit={(e) => {
        e.preventDefault();
        void envoyer();
      }}
    >
      <h3 id={`${id}-titre`}>{t.sav.formulaireTitre}</h3>
      {ouvertes.map((d) => (
        <p key={d.numero} className="legende sav-deja">{d.produit_nom} : {t.sav.enCoursSurArticle(d.numero)}</p>
      ))}
      {commande.lignes.length > 1 ? (
        <fieldset className="sav-articles">
          <legend>{t.sav.quelArticle}</legend>
          {commande.lignes.map((l) => {
            const prise = ouvertes.some((d) => d.ligne_id === l.id);
            return (
              <label key={l.id} className="sav-article-choix" data-pris={prise ? "" : undefined}>
                <input type="radio" name={`${id}-article`} value={l.id} checked={article === l.id} disabled={prise} onChange={() => { setArticle(l.id); setQuantite(1); if (erreur === t.sav.articleRequis) setErreur(null); }} />
                <span className="tunnel-vignette">
                  {l.image ? <Image src={urlFichier(l.image)} alt="" fill sizes="40px" /> : <span className="attente-photo"><span className="filigrane" /></span>}
                </span>
                <span>
                  {l.produit_nom}
                  {l.variante_libelle ? <span className="legende"> · {l.variante_libelle}</span> : null}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <p className="sav-article-seul">
          {commande.lignes[0]?.produit_nom}
          {commande.lignes[0]?.variante_libelle ? <span className="legende"> · {commande.lignes[0].variante_libelle}</span> : null}
        </p>
      )}
      {recues > 1 ? (
        <div className="champ sav-quantite">
          <label htmlFor={`${id}-quantite`}>{t.sav.combien}</label>
          <select id={`${id}-quantite`} value={Math.min(quantite, recues)} onChange={(e) => setQuantite(Number(e.target.value))}>
            {Array.from({ length: Math.min(recues, 200) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{t.sav.surRecues(n, recues)}</option>)}
          </select>
        </div>
      ) : null}
      <div className="champ">
        <label htmlFor={`${id}-probleme`}>{t.sav.probleme}</label>
        <textarea
          id={`${id}-probleme`}
          ref={refProbleme}
          rows={4}
          maxLength={1000}
          value={probleme}
          aria-invalid={erreur === t.sav.problemeInvalide ? true : undefined}
          aria-describedby={`${id}-probleme-aide`}
          onChange={(e) => {
            setProbleme(e.target.value);
            if (erreur === t.sav.problemeInvalide && e.target.value.trim().length >= 10) setErreur(null);
          }}
        />
        <span id={`${id}-probleme-aide`} className="legende">{t.sav.problemeAide}</span>
      </div>
      <fieldset className="sav-articles sav-souhait" aria-describedby={`${id}-souhait-aide`}>
        <legend>{t.sav.souhaitTitre} <span className="legende">({t.commande.facultatif})</span></legend>
        {Object.entries(t.sav.souhaits).map(([cle, libelle]) => (
          <label key={cle}>
            <input type="radio" name={`${id}-souhait`} value={cle} checked={souhait === cle} onChange={() => setSouhait(cle)} />
            <span>{libelle}</span>
          </label>
        ))}
        <span id={`${id}-souhait-aide`} className="legende">{t.sav.souhaitAide}</span>
      </fieldset>
      <div className="champ">
        <label htmlFor={`${id}-serie`}>{t.sav.serie} <span className="legende">({t.commande.facultatif})</span></label>
        <input id={`${id}-serie`} maxLength={60} value={serie} onChange={(e) => setSerie(e.target.value)} autoComplete="off" aria-describedby={`${id}-serie-aide`} />
        <span id={`${id}-serie-aide`} className="legende">{t.sav.serieAide}</span>
      </div>
      <PhotosJointes id={id} titre={t.sav.photosTitre} aide={t.sav.photosAide(PHOTOS_MAX)} choisies={choisies} setChoisies={setChoisies} />
      {erreur ? <p className="champ-erreur" role="alert">{erreur}</p> : null}
      <div className="sav-gestes">
        <button type="submit" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined}>{envoi ? t.sav.envoi : t.sav.envoyer}</button>
        <button type="button" className="btn-lien" onClick={fermer}>{t.sav.annuler}</button>
      </div>
    </form>
  );
}
