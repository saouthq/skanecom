"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { evenementPub, lignesPub } from "@/lib/pixels";
import { signaleEtape } from "@/lib/etapes-visite";
import { useRouter } from "next/navigation";
import Image from "@/components/ImageFichier";
import { Billets, Calendrier, Camion, CarteBancaire, Coche, Etiquette, Magasin as IconeMagasin } from "./Icones";
import { jourPrevu } from "@/lib/catalogue";
import { Prix } from "./Prix";
import { Connexion, Identification } from "./Connexion";
import { ouvrePanier, ramenePanier, retireDuPanier, usePanierLu } from "@/lib/panier";
import { LigneChangee, useManques } from "./ManquesPanier";
import { usePanierPro } from "@/lib/prix-pro";
import type { LignePanier } from "@/lib/panier-contrat";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import {
  chiffresTelephone,
  cleDeCommande,
  codeGarde,
  commandePasseeRecente,
  gouvernoratDeVille,
  gardeCode,
  noteEnvoi,
  normaliseCode,
  envoiSansReponse,
  oublieEnvoi,
  gardeSaisie,
  manqueGratuite,
  saisieGardee,
  telephoneLisible,
  type CodeDevis,
  type Devis,
  type LigneDevis,
  type Magasin,
  type ModeLivraison,
  type Raison,
  type RefusCommande,
  type ReponseDevis,
  type ReponsePasser,
} from "@/lib/commande";
import { rangeCommandePassee, retrouveAvantDeDire, retrouveCommande } from "@/lib/commande-retrouvee";
import { livraisonDe, remplirDuCarnet, retireDuCompte, telephoneCourt, type AdresseCarnet, type Moi } from "@/lib/carnet";
import { sessionAcheteur, type SessionAcheteur, type Verification } from "@/lib/connexion";
import { urlFichier } from "@/lib/photos";
import { formatePrix } from "@/lib/prix";
import { poidsLisible } from "@/lib/caracteristiques";
import { matriculeValide } from "@/lib/matricule";
import { pretDans, villesApresA } from "@/lib/magasins";
import { t } from "@/lib/i18n";
import VilleAilleurs, { useVilleAilleurs } from "@/components/VilleAilleurs";
import { aLaLivraison, direReglement, type Reglement } from "@/lib/reglement";
import type { CodeTheme } from "@/lib/theme";
import { adresseDouteuse, nomDouteux } from "@/lib/saisie-douteuse";
import { useControleRobot } from "@/lib/turnstile-navigateur";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE TUNNEL DE COMMANDE — une page, trois temps : vos coordonnées, la
   livraison, le paiement. À côté, le récapitulatif (replié sur téléphone).

   Ce que la page promet, et comment elle le tient :
   · le récapitulatif est celui de la BASE (public.devis_commande), relu à
     chaque changement du panier ou du gouvernorat : prix, stock et frais
     réels, jamais les copies d'affichage du panier ;
   · le total envoyé est celui affiché : si la base en calcule un autre, la
     commande est refusée et le récapitulatif se met à jour (on ne fait pas
     payer un montant que l'acheteur n'a pas lu) ;
   · compte obligatoire (réglage de la boutique) : le numéro se confirme par
     un code SMS, ou l'adresse e-mail par un code e-mail (réglage
     compte.verification), et devient le compte de l'acheteur dans cette
     boutique. Connecté par e-mail, il saisit ensuite le numéro du livreur
     (non vérifié : l'appel de confirmation le vérifie). Sinon, le numéro
     est un simple champ (commande en invité) ;
   · une commande envoyée deux fois (double clic, réseau coupé) n'est créée
     qu'une fois : la clé d'idempotence survit au rechargement de la page
     tant que le panier ne change pas ;
   · si la boutique propose le retrait en magasin (module), l'acheteur choisit
     entre la livraison à domicile et le retrait, gratuit : plus d'adresse à
     saisir, le magasin, ses horaires et son temps de préparation à la place ;
   · l'achat express (réglage commande.achat_express) : un article venu de sa
     fiche, commandé seul — le panier du navigateur n'est ni lu ni vidé ;
     sur la page de vente (structure Monoproduit), le même formulaire posé
     sous les offres, qui suit l'offre choisie (`integre`) ;
   · un code promo (module promotions), derrière « Vous avez un code
     promo ? » pour ne pas envoyer chercher un code ailleurs : la base dit
     s'il s'applique (la remise, le total) ou pourquoi pas ; il est gardé le
     temps de la visite. Refusé à la commande (sa limite atteinte entre-temps,
     déjà servi pour ce numéro), il tombe et le total se recalcule sans lui.
   ========================================================================== */

type Gouvernorat = { code: string; nom: string };

type Champs = {
  telephone: string;
  nom: string;
  ligne1: string;
  ligne2: string;
  ville: string;
  gouvernorat: string;
  codePostal: string;
  /** « oui » : quelqu'un d'autre reçoit le colis (…_a_qui_on_livre). */
  recoit: string;
  recoitNom: string;
  recoitTelephone: string;
  /** « oui » : un cadeau, et le mot à joindre (réglage commande.cadeau, …_cadeau). */
  cadeau: string;
  /** « oui » : et c'est lui qui le paie, avant l'envoi (…_c_est_moi_qui_paie). */
  jePaie: string;
  mot: string;
  note: string;
};

type Erreurs = Partial<Record<keyof Champs | "code", string>>;

type Facture = { raison: string; matricule: string; identique: boolean; ligne1: string; ville: string; codePostal: string };
const FACTURE_VIDE: Facture = { raison: "", matricule: "", identique: true, ligne1: "", ville: "", codePostal: "" };
const ORDRE_FACTURE: (keyof Facture)[] = ["raison", "matricule", "ligne1", "ville", "codePostal"];

const CHAMPS_VIDES: Champs = { telephone: "", nom: "", ligne1: "", ligne2: "", ville: "", gouvernorat: "", codePostal: "", recoit: "", recoitNom: "", recoitTelephone: "", cadeau: "", jePaie: "", mot: "", note: "" };
const ORDRE: (keyof Champs)[] = ["telephone", "nom", "ligne1", "ville", "gouvernorat", "codePostal", "recoitNom", "recoitTelephone"];
const JOUR_DEVIS = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** Le focus sur un champ, amené au milieu de l'écran : un champ déjà visible
 *  mais caché par l'en-tête collant, le navigateur ne le déplacerait pas.
 *  D'un coup, pas en glissant : le clavier du téléphone, qui s'ouvre au même
 *  moment, interromprait le glissement. */
function amene(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: "auto" });
}

/** Rien à écouter : la valeur gardée ne change que par ce composant. */
const rienAEcouter = () => () => {};

function valeurNumerique(saisie: string, max: number): string {
  return saisie.replace(/\D/g, "").slice(0, max);
}

export function Tunnel({
  gabarit,
  boutiqueId,
  tarifUnique = false,
  boutique,
  compteObligatoire: compteReglage,
  verification,
  rappel,
  fermeture,
  cod,
  colis = null,
  konnect = false,
  gouvernorats,
  retractationJours,
  retrait,
  magasins = [],
  devisNumero = null,
  express = null,
  codesPromo = false,
  avoirs = false,
  relancePaniers = false,
  contact = null,
  factureSociete = false,
  offrir = false,
  comptesPro = false,
  integre = false,
}: {
  /** Les frais de livraison sont les mêmes partout (livraison.mode_frais « fixe »). */
  tarifUnique?: boolean;
  gabarit: CodeTheme;
  boutiqueId: string;
  boutique: string;
  compteObligatoire: boolean;
  /** Le code de connexion : par SMS, par e-mail, ou au choix (compte.verification). */
  verification: Verification;
  rappel: boolean;
  /** Elle ferme dans la semaine, et le dit : la phrase, juste avant de confirmer (alpha, console N128). */
  fermeture: string | null;
  cod: boolean;
  /** Ce que la boutique répond à « puis-je ouvrir le colis avant de payer ? » ; `null` : elle n'a rien dit. */
  colis?: string | null;
  /** Le paiement en ligne Konnect, si la boutique l'a branché et allumé. */
  konnect?: boolean;
  gouvernorats: Gouvernorat[];
  retractationJours: number;
  /** Le magasin, si la boutique propose le retrait ; null sinon. */
  retrait: Magasin | null;
  /** Ses lieux de stock ouverts au retrait (…_magasins_retrait) : l'acheteur choisit le sien ; vide sinon. */
  magasins?: Magasin[];
  /** Accepter un devis (module devis) : ses lignes et ses prix, figés ; le
   *  compte est exigé, la commande passe par public.accepter_devis. */
  devisNumero?: string | null;
  /** L'achat express : la déclinaison et la quantité choisies sur la fiche. */
  express?: { varianteId: string; quantite: number } | null;
  /** Le module promotions : le champ du code promo (jamais sur un devis). */
  codesPromo?: boolean;
  /** Des clients ont un avoir à dépenser ici : le champ du code le dit. */
  avoirs?: boolean;
  /** Réglage `commande.relance_paniers` : le tunnel prévient qu'un panier laissé peut être rappelé, une fois. */
  relancePaniers?: boolean;
  /** Joindre la boutique (WhatsApp, sinon le téléphone) : un numéro refusé à la commande a de quoi le faire. */
  contact?: { whatsapp: string | null; telephone: string | null } | null;
  /** Réglage `commande.facture_societe` : la facture au nom d'une société (raison sociale, matricule, adresse). */
  factureSociete?: boolean;
  /** Réglage `commande.cadeau` : la case « C'est un cadeau », et le mot à joindre. */
  offrir?: boolean;
  /** Module comptes_pro : la facture reprend la société du compte professionnel. */
  comptesPro?: boolean;
  /** Posé sur la page de vente : « la commande ouverte » (le pixel, l'étape
   *  de l'entonnoir) part au premier geste dans le formulaire, pas à chaque
   *  visite de la page. */
  integre?: boolean;
}) {
  const compteObligatoire = compteReglage || Boolean(devisNumero);
  const id = useId();
  const router = useRouter();
  const panierLu = usePanierLu();
  const [champs, setChamps] = useState<Champs>(CHAMPS_VIDES);
  const [carnet, setCarnet] = useState<AdresseCarnet[]>([]);
  // Ce que le compte sait de lui : son nom et son numéro (mon_profil).
  const [moi, setMoi] = useState<Moi>({ nom: null, telephone: null });
  const derniereAdresse = useRef<AdresseCarnet | null>(null);
  const [tentee, setTentee] = useState(false);
  const [alerte, setAlerte] = useState<string | null>(null);
  // Refusée faute de stock : l'alerte nomme les articles et ce qu'il en reste, chacun corrigé d'un geste.
  const [alerteStock, setAlerteStock] = useState(false);
  const refConfirmer = useRef<HTMLButtonElement>(null);
  // Le numéro est refusé par la boutique : l'alerte propose de la joindre.
  const [bloque, setBloque] = useState(false);
  // Elle a fermé pendant qu'il commandait (alpha, console N126) : par où la joindre.
  const [joindre, setJoindre] = useState<{ href: string; texte: string }[]>([]);
  const ditFermee = useRef<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // L'anti-robots (Turnstile, avec les clés de la plateforme) : sa zone vit dans le formulaire
  // (ControleRobot, plus bas), qui dépose ici de quoi demander le jeton au moment d'envoyer.
  const jetonRobot = useRef<(() => Promise<string | null>) | null>(null);
  const [recapOuvert, setRecapOuvert] = useState(false);
  // La facture au nom d'une société : demandée d'une case, ses champs dessous.
  const [facture, setFacture] = useState(false);
  const [fact, setFact] = useState<Facture>(FACTURE_VIDE);
  // La société du compte pro : la facture la redemandait à chaque commande (N032). Reprise dans les champs
  // encore vides, jamais par-dessus ce qu'il a tapé.
  const [societe, setSociete] = useState<{ raison: string; matricule: string } | null>(null);
  const refsFacture = useRef<Partial<Record<keyof Facture, HTMLElement | null>>>({});
  const [accepte, setAccepte] = useState(false);
  const refConditions = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ModeLivraison>("domicile");
  const enRetrait = mode === "retrait" && retrait !== null;
  // Le magasin où il viendra (…_magasins_retrait) : un seul ouvert, rien à choisir ; plusieurs, aucun n'est coché
  // d'avance — un client de Gabès qui ne regarde pas ne doit pas commander à Sfax.
  const [magasinChoisi, setMagasinChoisi] = useState<string | null>(null);
  const magasinId = magasins.length === 1 ? (magasins[0].id ?? null) : magasins.some((m) => m.id === magasinChoisi) ? magasinChoisi : null;
  const aChoisir = enRetrait && magasins.length > 1 && !magasinId;
  const refMagasins = useRef<HTMLDivElement>(null);

  // Le code promo tapé (module promotions), gardé le temps de la visite :
  // celui du navigateur tant que l'acheteur n'y touche pas (lu après
  // l'hydratation, la page servie est la même pour tous).
  const avecCodes = (codesPromo || avoirs) && !devisNumero;
  // « Retour » depuis la page de fin : la commande qui vient de partir de cet onglet.
  const commandePassee = useSyncExternalStore(rienAEcouter, () => commandePasseeRecente(boutique), () => null);
  const codeDuNavigateur = useSyncExternalStore(rienAEcouter, () => (avecCodes ? codeGarde(boutique) : null), () => null);
  const [codeTouche, setCodeTouche] = useState<string | null | undefined>(undefined);
  const code = codeTouche === undefined ? codeDuNavigateur : codeTouche;
  const changeCode = (nouveau: string | null) => {
    setCodeTouche(nouveau);
    gardeCode(boutique, nouveau);
  };

  // Le devis de la base : plus haut, avec ce qu'il dit du règlement.
  const [devisEnPanne, setDevisEnPanne] = useState(false);
  const [messagePanne, setMessagePanne] = useState<{ raison: Raison; texte: string } | null>(null);
  const [rafraichir, setRafraichir] = useState(0);
  // Un envoi d'avant est resté sans réponse, et la boutique ne prend plus de commandes : s'il était passé, sa page de fin,
  // jamais « Rien n'a été commandé ». Rien d'arrivé : le panier reste ; la phrase, et par où la joindre (lib/boutique-non-servie.ts).
  const elleAFerme = useCallback(async ({ message, joindre: parOu }: RefusCommande) => {
    const dit = await retrouveAvantDeDire(boutique, message);
    if ("numero" in dit) return router.push("/commande/merci");
    ditFermee.current = dit.phrase;
    setMessagePanne({ raison: "fermee", texte: dit.phrase });
    setJoindre(parOu ?? []);
    setAlerte(dit.phrase);
  }, [boutique, router]);

  // Le compte de l'acheteur (connexion par un code SMS ou e-mail).
  const [session, setSession] = useState<SessionAcheteur | null>(null);
  // Un client professionnel qui règle par chèque ou virement, à échéance : ses conditions, ou celles du devis.
  const [conditions, setConditions] = useState<Reglement | null>(null);
  const [devis, setDevis] = useState<Devis | null>(null);
  const duDevis = devisNumero ? devis?.reglement ?? null : session ? conditions : null;
  const convenu = duDevis && !aLaLivraison(duDevis) ? duDevis : null;
  // Le moyen choisi ; sans choix : ce qui est convenu, ou à la livraison quand la boutique le prend.
  const [choixPaiement, setPaiement] = useState<"cod" | "konnect" | null>(null);
  const enLigne = konnect && !(devisNumero && convenu) && (choixPaiement === "konnect" || (!cod && !convenu));
  // Quelqu'un d'autre reçoit, et l'on paie à la remise : c'est elle que le livreur fait payer (clients N074).
  const offert = offrir && champs.cadeau === "oui";
  // À la livraison, qui ouvre la porte paie : l'acheteur d'un cadeau peut vouloir payer lui-même, avant l'envoi (clients N074).
  const peutPayerLui = offert && !enRetrait && !enLigne && !convenu && devis?.total_millimes !== 0;
  const jePaie = peutPayerLui && champs.jePaie === "oui";
  const montantDit = typeof devis?.total_millimes === "number" ? formatePrix(devis.total_millimes) : null;
  const autruiPaie = champs.recoit && !jePaie && !enRetrait && !enLigne && !convenu && devis?.total_millimes !== 0 ? t.recoit.paie(montantDit) : null;
  const leCadeau = offert ? { cadeau: true, cadeau_mot: champs.mot.trim() || null, ...(jePaie ? { je_paie: true } : {}) } : {};
  const peutPayer = cod || konnect || Boolean(convenu);
  const connecte = session !== null;

  const refs = useRef<Partial<Record<keyof Champs, HTMLElement | null>>>({});
  const refAlerte = useRef<HTMLDivElement>(null);
  // L'alerte ne prend le focus que pour un refus de la base (ou une coupure) :
  // un formulaire incomplet, lui, met le focus sur le premier champ à reprendre.
  const focusAlerte = useRef(false);
  // Les articles qui ne sont plus en vente retirés : le focus va au titre du panier vide.
  const vientDeVider = useRef(false);
  const focusApresConnexion = useRef(false);
  const refChoixMode = useRef<HTMLDivElement>(null);

  // Les lignes : celles du panier ; au tunnel d'un devis ou d'un achat
  // express, celles que la base a relues (avec leurs prix), jamais
  // modifiables ici.
  const fige = Boolean(devisNumero || express);
  const lignesLues = useMemo<LignePanier[]>(
    () =>
      (devis?.lignes ?? []).map((l) => ({
        varianteId: l.variante_id,
        produitSlug: l.produit_slug ?? "",
        sku: l.sku ?? "",
        libelle: l.produit_nom ?? "",
        quantite: l.quantite,
        prixMillimesAjout: l.prix_unitaire_millimes ?? 0,
        ajouteLe: "",
        ...(l.image ? { image: l.image } : {}),
      })),
    [devis],
  );
  // La commande passée, le panier se vide aussitôt : l'écran garde ce qu'on vient d'envoyer jusqu'à la page de fin.
  const [parties, setParties] = useState<LignePanier[] | null>(null);
  // « Retour » depuis la page de Konnect : le navigateur rend l'écran tel qu'il était, « Envoi… » compris. On le relit.
  useEffect(() => {
    const revenu = (e: PageTransitionEvent) => { if (e.persisted) { setParties(null); setEnvoi(false); } };
    window.addEventListener("pageshow", revenu);
    return () => window.removeEventListener("pageshow", revenu);
  }, []);
  const lignesPanier = useMemo(() => parties ?? (fige ? lignesLues : (panierLu?.lignes ?? [])), [parties, fige, lignesLues, panierLu]);
  // Le panier au prix du jour, aux prix de qui commande : une ligne dont le prix a changé depuis qu'il l'a mise le dit,
  // ici aussi (alpha, clients N076) ; replié au téléphone, le récapitulatif s'ouvre pour qu'on le voie.
  useManques(lignesPanier, !fige && !parties && lignesPanier.length > 0);
  const { panier: panierVu } = usePanierPro({ lignes: lignesPanier });
  const aChange = !fige && !parties && panierVu.lignes.some((l) => l.prixAvant || l.dejaPris);
  const [changeVu, setChangeVu] = useState(false);
  if (aChange && !changeVu) {
    setChangeVu(true);
    setRecapOuvert(true);
  }
  const lignes = useMemo(
    () =>
      express
        ? [{ variante_id: express.varianteId, quantite: express.quantite }]
        : lignesPanier.map((l) => ({ variante_id: l.varianteId, quantite: l.quantite })),
    [express, lignesPanier],
  );
  const cleLignes = JSON.stringify(lignes);
  const cleDevis = devisNumero ? `devis:${devisNumero}` : cleLignes;

  const debutSignale = useRef(false);

  // Un seul tarif partout : les frais, donc le total, se savent avant l'adresse (alpha, console N077).
  const gouvernoratParDefaut = tarifUnique ? gouvernorats[0]?.code ?? null : null;

  // Le devis suit le panier, le mode de livraison et le gouvernorat.
  useEffect(() => {
    if (cleDevis === "[]") return;
    const arret = new AbortController();
    const gouvernorat = JSON.stringify(enRetrait ? null : champs.gouvernorat || gouvernoratParDefaut);
    const mode = enRetrait ? "retrait" : "domicile";
    const avecCode = avecCodes && code ? `,"code":${JSON.stringify(code)}` : "";
    fetch("/commande/devis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: cleDevis.startsWith("devis:")
        ? `{"devis":${JSON.stringify(cleDevis.slice(6))},"gouvernorat":${gouvernorat},"mode":"${mode}"}`
        : `{"lignes":${cleDevis},"gouvernorat":${gouvernorat},"mode":"${mode}"${avecCode}}`,
      signal: arret.signal,
    })
      .then((r) => r.json() as Promise<ReponseDevis>)
      .then((rep) => {
        if (rep.ok) {
          setDevis(rep.devis);
          setDevisEnPanne(false);
          // Elle a rouvert.
          const dit = ditFermee.current;
          if (dit) {
            ditFermee.current = null;
            setJoindre([]);
            setAlerte((a) => (a === dit ? null : a));
          }
          // Le stock a baissé depuis l'ajout (« Il n'en reste que 1 ») : au téléphone, le
          // récapitulatif replié le cachait jusqu'à l'envoi — il s'ouvre de lui-même.
          if (rep.devis.lignes.some(ligneManque)) setRecapOuvert(true);
          // Les pixels publicitaires, s'ils sont chargés : la commande ouverte, une fois, au premier chiffrage.
          if (!debutSignale.current && !integre) {
            debutSignale.current = true;
            evenementPub("InitiateCheckout", lignesPub(rep.devis.lignes));
          }
        } else {
          setDevisEnPanne(true);
          // Le récapitulatif d'avant ne vaut plus (une quantité refusée…) : on ne le montre plus comme bon.
          setDevis(null);
          // Fermée entre-temps : dit au récapitulatif, et tout de suite au-dessus du formulaire, avec par où la joindre.
          if (rep.raison === "fermee") return elleAFerme(rep);
          setMessagePanne({ raison: rep.raison, texte: rep.message });
        }
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setDevisEnPanne(true);
      });
    return () => arret.abort();
    // Relu aussi à la connexion : le devis d'un client, le prix d'un pro ;
    // et au code promo tapé.
  }, [cleDevis, champs.gouvernorat, enRetrait, rafraichir, connecte, avecCodes, code, integre, gouvernoratParDefaut, elleAFerme]);

  // Sur la page de vente, la commande s'ouvre au premier champ touché.
  const commence = () => {
    if (!integre || debutSignale.current) return;
    debutSignale.current = true;
    if (devis) evenementPub("InitiateCheckout", lignesPub(devis.lignes));
    signaleEtape("commande");
  };

  // La session : lue au montage, puis suivie (connexion, déconnexion). Aussi quand le compte n'est pas demandé :
  // connecté, il retrouve son numéro et son adresse (bêta, Hajer H014 : elle les retapait à chaque commande).
  useEffect(() => {
    const { data } = supabaseNavigateur().auth.onAuthStateChange((_evenement, s) => setSession(sessionAcheteur(s?.user)));
    return () => data.subscription.unsubscribe();
  }, []);

  // Connecté par e-mail : le numéro que la boutique lui connaît (sa fiche),
  // sinon il le saisit.
  const sansNumero = Boolean(session && !session.telephone);
  useEffect(() => {
    if (!sansNumero) return;
    let actif = true;
    supabaseNavigateur()
      .rpc("mon_telephone", { p_boutique_id: boutiqueId })
      .then(({ data }) => {
        const huit = typeof data === "string" ? chiffresTelephone(data) : null;
        if (actif && huit) setChamps((c) => ({ ...c, telephone: c.telephone || `${huit.slice(0, 2)} ${huit.slice(2, 5)} ${huit.slice(5)}` }));
      });
    return () => {
      actif = false;
    };
  }, [sansNumero, boutiqueId]);

  // La saisie retrouvée après un rechargement de l'onglet (lib/commande.ts),
  // relue une fois le navigateur là (la page servie est la même pour tous),
  // puis gardée à chaque frappe — pas avant : les champs encore vides
  // effaceraient ce qu'on va relire.
  const navigateur = useSyncExternalStore(rienAEcouter, () => true, () => false);
  const [saisieRelue, setSaisieRelue] = useState(false);
  if (navigateur && !saisieRelue) {
    setSaisieRelue(true);
    const garde = saisieGardee(boutique);
    setChamps((c) => {
      const suite = { ...c };
      for (const k of Object.keys(CHAMPS_VIDES) as (keyof Champs)[]) if (!suite[k] && garde[k]) suite[k] = garde[k];
      return suite;
    });
  }
  useEffect(() => {
    if (saisieRelue) gardeSaisie(boutique, champs);
  }, [saisieRelue, boutique, champs]);

  // Un acheteur qui revient retrouve son numéro, son nom et son adresse
  // (public.mon_profil : les siens, dans cette boutique).
  useEffect(() => {
    if (!session) return;
    let actif = true;
    const sb = supabaseNavigateur();
    // Une fiche sans compte au même numéro (une commande saisie par l'équipe,
    // ou passée sans compte) : rattachée d'abord — sa commande n'ouvrira pas
    // une seconde fiche, et sa dernière adresse revient.
    sb.rpc("rattacher_mon_client", { p_boutique_id: boutiqueId }).then(() => sb.rpc("mon_profil", { p_boutique_id: boutiqueId }))
      .then(({ data }) => {
        const p = data as { connexion: string; identifiant: string | null; client: { nom: string | null; telephone: string } | null; adresses: AdresseCarnet[]; derniere_adresse?: AdresseCarnet | null } | null;
        if (!actif || !p) return;
        const lui: Moi = { nom: p.client?.nom ?? null, telephone: p.client?.telephone ?? (p.connexion === "sms" ? p.identifiant : null) };
        setMoi(lui);
        // Le carnet (Mon compte → Mes adresses) : plusieurs adresses, un choix au-dessus des champs.
        setCarnet(p.adresses);
        derniereAdresse.current = p.derniere_adresse ?? null;
        setChamps((c) => remplirDuCarnet(c, p.adresses[0] ?? p.derniere_adresse, lui));
      });
    return () => {
      actif = false;
    };
  }, [session, boutiqueId]);

  useEffect(() => {
    if (!session || !comptesPro) return;
    let actif = true;
    supabaseNavigateur().rpc("mon_compte_pro", { p_boutique_id: boutiqueId }).then(({ data }) => {
      const c = data as { statut?: string; raison_sociale?: string; matricule_fiscal?: string | null; reglement?: Reglement | null } | null;
      if (!actif) return;
      setConditions(c?.reglement ?? null);
      if (!factureSociete || !c?.raison_sociale || (c.statut !== "valide" && c.statut !== "demande")) return;
      const s = { raison: c.raison_sociale, matricule: c.matricule_fiscal ?? "" };
      setSociete(s);
      setFact((f) => ({ ...f, raison: f.raison || s.raison, matricule: f.matricule || s.matricule }));
    });
    return () => { actif = false; };
  }, [session, factureSociete, comptesPro, boutiqueId]);

  useEffect(() => {
    if (alerte && focusAlerte.current) {
      focusAlerte.current = false;
      refAlerte.current?.focus();
    }
  }, [alerte]);

  // Numéro confirmé : on passe à l'adresse ; adresse e-mail confirmée : au numéro.
  useEffect(() => {
    if (session && focusApresConnexion.current) {
      focusApresConnexion.current = false;
      // Une boutique qui propose le retrait : d'abord le choix « domicile ou
      // magasin » (au clavier, sauter au nom le faisait passer inaperçu).
      const mode = refChoixMode.current?.querySelector<HTMLInputElement>("input:checked");
      amene(session.telephone ? mode ?? refs.current.nom : refs.current.telephone);
    }
  }, [session]);

  const erreurs = useMemo<Erreurs>(() => {
    const e: Erreurs = {};
    if (compteObligatoire) {
      if (!session) e.telephone = t.connexion.aConfirmer(verification);
      else if (!session.telephone && !chiffresTelephone(champs.telephone)) e.telephone = t.commande.telephoneInvalide;
    } else if (!chiffresTelephone(champs.telephone)) e.telephone = t.commande.telephoneInvalide;
    const nom = champs.nom.trim();
    if (nom.length < 2 || nom.length > 80) e.nom = enRetrait ? t.commande.nomRetraitInvalide : t.commande.nomInvalide;
    if (enRetrait) return e;
    if (champs.recoit) {
      if (champs.recoitNom.trim().length < 2) e.recoitNom = t.recoit.nomManque;
      if (champs.recoitTelephone.trim() && !chiffresTelephone(champs.recoitTelephone)) e.recoitTelephone = t.recoit.telephoneManque;
    }
    if (champs.ligne1.trim().length < 3) e.ligne1 = t.commande.adresseInvalide;
    if (champs.ville.trim().length < 2) e.ville = t.commande.villeInvalide;
    // Un seul tarif partout : le gouvernorat ne « décide » d'aucun frais (bêta, Hajer H005).
    if (!champs.gouvernorat) e.gouvernorat = tarifUnique ? t.commande.gouvernoratInvalideUnique : t.commande.gouvernoratInvalide;
    if (champs.codePostal.trim() && !/^\d{4}$/.test(champs.codePostal.trim())) e.codePostal = t.commande.codePostalInvalide;
    return e;
  }, [champs, compteObligatoire, session, enRetrait, verification, tarifUnique]);

  // La facture : ce qui manque, seulement quand elle est demandée.
  const adresseFacture = facture && (enRetrait || !fact.identique);
  const erreursFacture = useMemo<Partial<Record<keyof Facture, string>>>(() => {
    const e: Partial<Record<keyof Facture, string>> = {};
    if (!factureSociete || !facture) return e;
    const raison = fact.raison.trim();
    if (raison.length < 2 || raison.length > 120) e.raison = t.facture.raisonInvalide;
    if (!matriculeValide(fact.matricule)) e.matricule = t.facture.matriculeInvalide;
    if (adresseFacture) {
      const rempli = fact.ligne1.trim() || fact.ville.trim() || fact.codePostal.trim();
      // Au retrait, l'adresse est facultative ; à domicile, « une autre adresse » la demande.
      if (rempli || !enRetrait) {
        if (fact.ligne1.trim().length < 3) e.ligne1 = t.commande.adresseInvalide;
        if (fact.ville.trim().length < 2) e.ville = t.commande.villeInvalide;
      }
      if (fact.codePostal.trim() && !/^\d{4}$/.test(fact.codePostal.trim())) e.codePostal = t.commande.codePostalInvalide;
    }
    return e;
  }, [factureSociete, facture, fact, adresseFacture, enRetrait]);
  const changeFacture = (cle: keyof Facture) => (valeur: string) => setFact((f) => ({ ...f, [cle]: valeur }));

  // Une étape remplie se coche (le numéro devient une coche) : on voit où l'on en est.
  // Un nom fait de chiffres, « Sfax » pour toute adresse (N006) : demandé une seconde fois, sans jamais
  // bloquer — « Oui » (ou « Confirmer » encore une fois) le garde. Ce qu'on a gardé n'est plus redemandé.
  const [gardes, setGardes] = useState<string[]>([]);
  const [question, setQuestion] = useState<"nom" | "ligne1" | null>(null);
  const refQuestion = useRef<HTMLButtonElement>(null);
  const villeDemandee = useVilleAilleurs(champs.ville, champs.gouvernorat, gouvernorats);
  const cleDoute = (quoi: "nom" | "ligne1") => (quoi === "nom" ? `nom:${champs.nom.trim()}` : `ligne1:${[champs.ligne1, champs.ligne2, champs.ville].map((x) => x.trim()).join("|")}`);
  const doute = (sauf: string[] = gardes): "nom" | "ligne1" | null => {
    if (nomDouteux(champs.nom) && !sauf.includes(cleDoute("nom"))) return "nom";
    if (!enRetrait && adresseDouteuse({ ...champs, gouvernorat: gouvernorats.find((g) => g.code === champs.gouvernorat)?.nom }, gouvernorats.map((g) => g.nom))
        && !sauf.includes(cleDoute("ligne1"))) return "ligne1";
    return null;
  };
  // La saisie corrigée répond à la question.
  const questionVisible = question && doute() === question ? question : null;
  const garder = (quoi: "nom" | "ligne1") => {
    const suite = [...gardes, cleDoute(quoi)];
    setGardes(suite);
    const autre = doute(suite);
    setQuestion(autre);
    if (autre) window.setTimeout(() => amene(refQuestion.current), 0);
    else amene(refConfirmer.current);
  };
  const etapeUneFaite = !erreurs.telephone;
  const etapeDeuxFaite = !aChoisir && !erreurs.nom && !erreurs.ligne1 && !erreurs.ville && !erreurs.gouvernorat && !erreurs.codePostal && !erreurs.recoitNom && !erreurs.recoitTelephone;

  const change = (cle: keyof Champs) => (valeur: string) => setChamps((c) => ({ ...c, [cle]: valeur }));
  // Le gouvernorat présélectionné d'après la ville (null : aucun, ou choisi à la main).
  const gouvernoratDevine = useRef<string | null>(null);

  async function changerCompte() {
    // Cet appareil seulement : par défaut, auth-js fermerait aussi les autres sessions du client.
    await supabaseNavigateur().auth.signOut({ scope: "local" });
    // Un autre client prend la main : le numéro, le nom et l'adresse du compte d'avant ne sont pas les siens.
    setChamps((c) => retireDuCompte(c, [...carnet, derniereAdresse.current], moi));
    setMoi({ nom: null, telephone: null });
    setCarnet([]);
    derniereAdresse.current = null;
    // La page de fin de la commande d'avant ne se rouvre plus (N026).
    await fetch("/commande/oublier", { method: "POST" }).catch(() => null);
    window.setTimeout(() => amene(refs.current.telephone), 0);
  }

  function refus(rep: RefusCommande) {
    const { raison, message } = rep;
    focusAlerte.current = true;
    setAlerteStock(raison === "stock");
    switch (raison) {
      case "total":
        setRafraichir((n) => n + 1);
        setRecapOuvert(true);
        return setAlerte(t.commande.totalChange);
      case "stock":
      case "panier":
        setRafraichir((n) => n + 1);
        setRecapOuvert(true);
        return setAlerte(t.commande.stockChange);
      case "compte":
        setSession(null);
        return setAlerte(t.connexion.reconnexion(verification));
      case "en_attente":
        return setAlerte(t.commande.enAttente);
      case "bloque":
        setBloque(true);
        return setAlerte(t.commande.bloque);
      case "contact":
      case "adresse":
        return setAlerte(message);
      case "conditions":
        setAccepte(false);
        return setAlerte(t.commande.conditionsRequises);
      case "retrait":
        // La boutique a cessé de proposer le retrait entre-temps.
        setMode("domicile");
        return setAlerte(t.commande.retraitIndisponible);
      case "magasin":
        // Ce magasin vient de fermer au retrait : un autre, ou la livraison.
        setMagasinChoisi(null);
        setRafraichir((n) => n + 1);
        return setAlerte(message);
      case "facturation":
        // La base a relu la facture autrement : son message, et le premier champ.
        focusAlerte.current = false;
        amene(refsFacture.current.raison);
        return setAlerte(message);
      case "code":
        // Vu appliqué, refusé à la commande : il tombe, le total se recalcule.
        changeCode(null);
        setRecapOuvert(true);
        return setAlerte(t.promo.refuseCommande(message));
      case "quantite":
        // Au-delà des plafonds de la boutique : sa phrase (combien, quel article), le récapitulatif ouvert.
        setRecapOuvert(true);
        return setAlerte(message);
      case "fermee":
        return elleAFerme(rep);
      case "essais":
      case "passage":
      case "robot":
        // Trop de commandes d'ici dans l'heure, ou l'anti-robots : la phrase de la base ou du serveur.
        return setAlerte(message);
      default:
        return setAlerte(t.commande.erreur);
    }
  }

  async function confirmer(evenement: FormEvent) {
    evenement.preventDefault();
    if (envoi) return;
    setTentee(true);
    setAlerteStock(false);
    if (aChoisir) {
      setAlerte(t.commande.choisirMagasin);
      amene(refMagasins.current?.querySelector<HTMLInputElement>("input"));
      return;
    }
    const premiere = ORDRE.find((c) => erreurs[c]);
    if (premiere) {
      setAlerte(t.commande.aCorriger);
      amene(refs.current[premiere]);
      return;
    }
    const premiereFacture = ORDRE_FACTURE.find((c) => erreursFacture[c]);
    if (premiereFacture) {
      setAlerte(t.commande.aCorriger);
      amene(refsFacture.current[premiereFacture]);
      return;
    }
    const aDemander = doute();
    if (aDemander && questionVisible !== aDemander) {
      setQuestion(aDemander);
      setAlerte(null);
      window.setTimeout(() => amene(refQuestion.current), 0);
      return;
    }
    // « Confirmer » une seconde fois vaut « oui, c'est bien ça ».
    if (aDemander) {
      const suite = [...gardes, cleDoute(aDemander)];
      setGardes(suite);
      const autre = doute(suite);
      setQuestion(autre);
      if (autre) {
        window.setTimeout(() => amene(refQuestion.current), 0);
        return;
      }
    }
    // « Kairouan, Tunis » : dit sous le gouvernorat, et demandé une fois avant de partir (clients N055, N082).
    if (!enRetrait && villeDemandee.arrete()) {
      setAlerte(null);
      return;
    }
    // L'accord explicite aux conditions de vente : la base le revérifie.
    if (!accepte) {
      setAlerte(t.commande.conditionsRequises);
      amene(refConditions.current);
      return;
    }
    if (!devis || !devis.complet || devis.total_millimes === null) {
      setRafraichir((n) => n + 1);
      setRecapOuvert(true);
      focusAlerte.current = true;
      setAlerteStock(true);
      const sousMinimum = devis?.lignes.some((l) => l.quantite_disponible > 0 && l.quantite < (l.quantite_min ?? 1));
      setAlerte(sousMinimum ? t.commande.minimumNonAtteint : t.commande.stockChange);
      return;
    }

    setEnvoi(true);
    setAlerte(null);
    setBloque(false);
    setJoindre([]);
    // Le compte n'est pas demandé : le numéro écrit compte, même s'il n'est pas celui du compte.
    const telephone = (compteObligatoire ? session?.telephone : null) ?? `+216${chiffresTelephone(champs.telephone)}`;
    // La clé ne change pas pour un renvoi à l'identique (réponse perdue) ; elle change si le client a corrigé son
    // adresse, son mode de livraison, son téléphone ou son paiement : sinon la base rendrait l'ancienne commande,
    // à l'ancienne adresse, sans rien dire.
    const cle = cleDeCommande(boutique, [cleDevis, telephone, enRetrait ? ["retrait", magasinId].filter(Boolean).join(":") : [champs.gouvernorat, champs.ville.trim(), champs.ligne1.trim(), champs.ligne2.trim(), champs.codePostal.trim(), ...(champs.recoit ? [champs.recoitNom.trim(), champs.recoitTelephone.trim()] : [])].join("|") + (offert ? `|cadeau|${champs.mot.trim()}` : ""), enLigne ? "konnect" : "cod", code ?? ""].join("§"));
    // Un envoi d'avant est resté sans réponse (page fermée, et le panier ou l'adresse ont changé depuis) : était-il
    // passé ? L'écran le dit alors, au lieu d'une seconde commande (alpha, clients N058).
    // Impossible à vérifier : on n'envoie pas la nouvelle, sa clé remplacerait celle qui retrouve l'ancienne.
    const avant = envoiSansReponse(boutique);
    if (!fige && avant && !avant.express && avant.cle !== cle) {
      const passee = await retrouveCommande(boutique);
      if (passee !== "rien") {
        if (passee === "injoignable") {
          focusAlerte.current = true;
          setAlerte(t.commande.horsLigne);
        }
        setEnvoi(false);
        return;
      }
    }
    try {
      // Le jeton de Turnstile (null sans les clés de la plateforme), demandé au moment d'envoyer.
      const turnstile = devisNumero || !jetonRobot.current ? null : await jetonRobot.current();
      // Notée avant de partir, oubliée à la réponse : la page fermée entre les deux, la commande se retrouve au retour.
      noteEnvoi(boutique, cle, fige);
      const r = await fetch("/commande/passer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cle,
          ...(devisNumero ? { devis: devisNumero } : {}),
          ...(express ? { origine: "express" } : {}),
          lignes,
          contact: { nom: champs.nom.trim(), telephone, ...(session?.email ? { email: session.email } : {}), accepte_conditions: accepte },
          livraison: enRetrait
            ? { mode: "retrait", ...(magasinId ? { magasin: magasinId } : {}), ...leCadeau }
            : {
                mode: "domicile",
                ligne1: champs.ligne1.trim(),
                ligne2: champs.ligne2.trim() || null,
                ville: champs.ville.trim(),
                gouvernorat: champs.gouvernorat,
                code_postal: champs.codePostal.trim() || null,
                ...(champs.recoit ? { recoit_nom: champs.recoitNom.trim(), recoit_telephone: champs.recoitTelephone.trim() || null } : {}),
                ...leCadeau,
              },
          total: devis.total_millimes,
          note: champs.note.trim() || null,
          // Le code, s'il s'applique : un code refusé ne part pas.
          ...(avecCodes && code && devis.code?.applique ? { code } : {}),
          ...(enLigne ? { paiement: "konnect" } : {}),
          ...(factureSociete && facture
            ? {
                facturation: {
                  raison_sociale: fact.raison.trim(),
                  matricule_fiscal: fact.matricule.trim(),
                  adresse: adresseFacture
                    ? { ligne1: fact.ligne1.trim(), ville: fact.ville.trim(), code_postal: fact.codePostal.trim() || null }
                    : null,
                },
              }
            : {}),
          ...(turnstile ? { turnstile } : {}),
        }),
      });
      const rep = (await r.json()) as ReponsePasser;
      // Fermée au premier envoi : rien n'est jamais parti, il n'y a rien à retrouver.
      if (r.status < 500 || (!rep.ok && rep.raison === "fermee" && !avant)) oublieEnvoi(boutique);
      if (rep.ok) {
        // Rangée tout de suite : la page peut se fermer avant d'ouvrir celle de fin.
        setParties(lignesPanier);
        rangeCommandePassee(boutique, rep.numero, fige);
        // Payer en ligne : la page de Konnect, puis le retour sur la page de fin.
        if (rep.payer) {
          window.location.assign(rep.payer);
          return;
        }
        router.push(rep.paiement === "indisponible" ? "/commande/merci?paiement=indisponible" : "/commande/merci");
        return; // le bouton reste en « envoi » jusqu'à la page suivante
      }
      await refus(rep);
    } catch {
      // La réponse s'est perdue ; la commande, peut-être pas.
      if (typeof (await retrouveCommande(boutique)) === "object") {
        router.push("/commande/merci");
        return;
      }
      focusAlerte.current = true;
      setAlerte(t.commande.horsLigne);
    }
    setEnvoi(false);
  }

  const parOuJoindre = joindre.length ? (
    <span className="tunnel-alerte-actions">{joindre.map((l) => <a key={l.href} className="lien-souligne" href={l.href} rel="noopener">{l.texte}</a>)}</span>
  ) : null;

  if (devisNumero && devis === null) {
    // Le lien du devis ouvert sans session : la connexion, sur place ; le
    // devis se relit dès qu'elle s'ouvre.
    if (devisEnPanne && messagePanne?.raison === "compte") {
      return connecte ? (
        <div className="tunnel-attente" aria-busy="true">{t.commun.chargement}</div>
      ) : (
        <div className="tunnel-vide">
          <Connexion titre={t.devis.connexionAccepterTitre} texte={t.devis.connexionAccepterTexte(verification)} verification={verification} />
        </div>
      );
    }
    return devisEnPanne ? (
      <div className="listing-vide tunnel-vide">
        <h2>{t.devis.indisponible}</h2>
        <p>{messagePanne?.texte ?? t.commande.erreur}</p>
        {parOuJoindre}
        <a className="btn btn-primaire" href="/compte#commandes">{t.devis.voirMesDevis}</a>
      </div>
    ) : (
      <div className="tunnel-attente" aria-busy="true">{t.commun.chargement}</div>
    );
  }
  if (express && devis === null) {
    return devisEnPanne ? (
      <div className="listing-vide tunnel-vide">
        <h2>{t.commande.expressIndisponible}</h2>
        <p>{messagePanne?.texte ?? t.commande.erreur}</p>
        {parOuJoindre}
        <a className="btn btn-primaire" href="/catalogue">{t.commande.expressRetour}</a>
      </div>
    ) : (
      <div className="tunnel-attente" aria-busy="true">{t.commun.chargement}</div>
    );
  }
  if (panierLu === null && !fige) {
    return <div className="tunnel-attente" aria-busy="true">{t.commun.chargement}</div>;
  }
  if (lignesPanier.length === 0 && commandePassee && !express) {
    return (
      <div className="listing-vide tunnel-vide tunnel-deja">
        <Coche taille={28} className="tunnel-deja-coche" />
        <h2>{t.commande.dejaPasseeAvant} <bdi className="tunnel-deja-numero">{commandePassee}</bdi> {t.commande.dejaPasseeApres}</h2>
        <p>{t.commande.dejaPasseeTexte}</p>
        <div className="tunnel-vide-actions">
          <a className="btn btn-primaire" href="/commande/merci">{t.commande.dejaPasseeRevoir}</a>
          <a className="btn btn-second" href="/catalogue">{t.commande.continuer}</a>
        </div>
      </div>
    );
  }
  if (lignesPanier.length === 0) {
    return (
      <div className="listing-vide tunnel-vide">
        <h2 tabIndex={-1} ref={(h) => { if (h && vientDeVider.current) { vientDeVider.current = false; h.focus(); } }}>{t.commande.panierVide}</h2>
        <p>{t.commande.panierVideTexte}</p>
        <a className="btn btn-primaire" href="/catalogue">{t.commun.voirLeCatalogue}</a>
      </div>
    );
  }

  // Plus rien du panier n'est en vente (épuisé, ou retiré de la boutique depuis
  // l'ajout) : rien à commander. Le tunnel le dit, au lieu d'un total qui ne
  // compterait que la livraison et d'un bouton que la base refuserait.
  const toutIndisponible = !fige && !express && devis !== null
    && lignesPanier.every((l) => devis.lignes.find((d) => d.variante_id === l.varianteId)?.quantite_disponible === 0);
  if (toutIndisponible) {
    const n = lignesPanier.length;
    return (
      <div className="listing-vide tunnel-vide tunnel-indisponible">
        <h2>{t.commande.toutIndisponible(n)}</h2>
        <p>{t.commande.toutIndisponibleTexte(n)}</p>
        <ul className="tunnel-indisponible-liste" role="list">
          {lignesPanier.map((l) => (
            <li key={l.varianteId}><a href={`/produit/${l.produitSlug}`}>{l.libelle}</a></li>
          ))}
        </ul>
        <div className="tunnel-vide-actions">
          <button type="button" className="btn btn-primaire" onClick={() => { vientDeVider.current = true; lignesPanier.forEach((l) => retireDuPanier(l.varianteId)); }}>
            {t.commande.retirerTout(n)}
          </button>
          <a className="btn btn-second" href="/catalogue">{t.commun.voirLeCatalogue}</a>
        </div>
      </div>
    );
  }

  // Ce que ce magasin a du panier, dit par la base avec le devis (rien tant qu'elle n'a pas répondu).
  const auPanier = (m: Magasin | undefined) => devis?.magasins?.find((x) => x.id === m?.id);

  // Les lignes qui dépassent encore ce qui reste : corrigées, l'alerte s'en va d'elle-même.
  const manquantes = alerteStock
    ? lignesPanier.flatMap((ligne) => {
        const d = devis?.lignes.find((x) => x.variante_id === ligne.varianteId);
        return d && ligneManque({ ...d, quantite: ligne.quantite }) && !(d.insuffisant && ligne.quantite < d.quantite) ? [{ ligne, d }] : [];
      })
    : [];
  const alerteVisible = alerte && !(alerteStock && devis?.complet) ? alerte : null;

  /** « C'est bien votre nom ? », sous le champ : oui, ou le corriger. */
  const demande = (quoi: "nom" | "ligne1") => questionVisible === quoi ? (
    <div className="tunnel-doute" data-large="" role="group" aria-label={quoi === "nom" ? t.commande.nomDoute : t.commande.adresseDoute}>
      <p>{quoi === "nom" ? t.commande.nomDoute : t.commande.adresseDoute} <span className="legende">{quoi === "nom" ? t.commande.nomDouteAide : t.commande.adresseDouteAide}</span></p>
      <button type="button" className="btn btn-second" ref={refQuestion} onClick={() => amene(refs.current[quoi])}>{t.commande.douteCorriger}</button>
      <button type="button" className="btn-lien" onClick={() => garder(quoi)}>{t.commande.douteGarder}</button>
    </div>
  ) : null;

  const montre = (cle: keyof Champs) => (tentee ? erreurs[cle] : undefined);
  // Le numéro du livreur : en invité, ou connecté par e-mail.
  const champTelephone = (aide: string) => (
    <div className="champ">
      <label htmlFor={`${id}-telephone`}>{t.commande.telephone}</label>
      <div className="tunnel-rangee">
        <div className="tunnel-tel" data-invalide={montre("telephone") ? "" : undefined}>
          <span aria-hidden="true">{t.commande.indicatif}</span>
          <input
            id={`${id}-telephone`}
            ref={(el) => {
              refs.current.telephone = el;
            }}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="20 123 456"
            value={champs.telephone}
            aria-invalid={montre("telephone") ? true : undefined}
            aria-describedby={`${id}-telephone-aide ${id}-telephone-erreur`}
            onChange={(e) => change("telephone")(e.target.value.slice(0, 20))}
          />
        </div>
      </div>
      <p id={`${id}-telephone-aide`} className="legende">{aide}</p>
      <p id={`${id}-telephone-erreur`} className="champ-erreur">{montre("telephone")}</p>
    </div>
  );
  // Le gouvernorat choisi, pas le nom que la boutique donne à sa zone (« Livraison Reste de la Tunisie », N049).
  const zone = champs.gouvernorat ? devis?.gouvernorat?.nom_fr ?? null : null;
  const delai =
    champs.gouvernorat && devis?.zone?.delai_jours_min != null && devis.zone.delai_jours_max != null
      ? t.commande.delai(devis.zone.delai_jours_min, devis.zone.delai_jours_max)
      : null;

  return (
    <div className="tunnel" data-gabarit-tunnel={gabarit}>
      {/* Le formulaire d'abord pour le clavier et le lecteur d'écran ; le
         récapitulatif s'affiche à droite (ordinateur) ou en tête (téléphone)
         par la grille, sans passer avant le premier champ. */}
      <form className="tunnel-formulaire" noValidate onSubmit={confirmer} onFocus={integre ? commence : undefined}>
        {alerteVisible ? (
          <div className="tunnel-alerte" role="alert" tabIndex={-1} ref={refAlerte}>
            {manquantes.length === 0 ? alerteVisible : (
              <ul className="tunnel-alerte-manques" role="list">
                {manquantes.map(({ ligne, d }) => {
                  const libelle = fige ? [d.produit_nom, d.variante_libelle].filter(Boolean).join(" · ") : ligne.libelle;
                  const reste = d.insuffisant ? null : d.quantite_disponible;
                  // La dernière corrigée : le focus, dont le bouton disparaît, va à « Confirmer ».
                  const corrige = (geste: () => void) => () => { geste(); if (manquantes.length === 1) amene(refConfirmer.current); };
                  return (
                    <li key={ligne.varianteId}>
                      <span>{phraseDuManque(d, libelle)}</span>
                      {fige || reste === null ? null : reste > 0 ? (
                        <button type="button" className="btn btn-second" aria-label={t.panier.ramenerDe(libelle, reste)} onClick={corrige(() => ramenePanier(ligne.varianteId, reste))}>
                          {t.commande.ramener(reste)}
                        </button>
                      ) : (
                        <button type="button" className="btn btn-second" aria-label={t.panier.retirer(libelle)} onClick={corrige(() => retireDuPanier(ligne.varianteId))}>{t.commande.retirer}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {bloque && (contact?.whatsapp || contact?.telephone) ? (
              <span className="tunnel-alerte-actions">
                {contact.whatsapp ? <a className="lien-souligne" href={contact.whatsapp} target="_blank" rel="noopener noreferrer">{t.contact.ecrireWhatsapp}</a> : null}
                {contact.telephone ? <a className="lien-souligne" href={contact.telephone}>{t.contact.appeler}</a> : null}
              </span>
            ) : null}
            {parOuJoindre}
          </div>
        ) : null}

        {!peutPayer ? <p className="tunnel-alerte">{t.commande.fermee}</p> : null}

        {/* 1 — Vos coordonnées */}
        <fieldset className="tunnel-etape" data-faite={etapeUneFaite ? "" : undefined}>
          <legend>
            <span className="tunnel-num" aria-hidden="true">1</span>
            {t.commande.etapeCoordonnees}
          </legend>

          {compteObligatoire && session ? (
            <>
              <div className="tunnel-identite">
                <p>
                  <Coche taille={18} />
                  <span>
                    {session.telephone ? t.commande.connecte(telephoneLisible(session.telephone)) : t.connexion.connecteEmail(session.email ?? "")}
                  </span>
                </p>
                <button type="button" className="btn-lien legende" onClick={changerCompte}>
                  {session.telephone ? t.commande.changerNumero : t.connexion.changerEmail}
                </button>
              </div>
              {session.telephone ? null : champTelephone(t.connexion.telephoneAideEmail)}
              {relancePaniers && !devisNumero ? <p className="legende tunnel-relance">{t.commande.relancePaniers}</p> : null}
            </>
          ) : compteObligatoire ? (
            <Identification
              verification={verification}
              bouton="second"
              aide
              erreurExterne={montre("telephone")}
              refSaisie={(el) => {
                refs.current.telephone = el;
              }}
              surConnexion={() => {
                focusApresConnexion.current = true;
              }}
            />
          ) : (
            <>
              {session ? <p className="legende tunnel-reconnu"><Coche taille={16} /> {t.commande.reconnu}</p> : null}
              {champTelephone(enRetrait ? t.commande.telephoneAideBoutique : t.commande.telephoneAide)}
              {/* Un chiffre de travers, et ni la boutique ni le livreur ne le joignent (bêta, Hajer H019). */}
              {moi.telephone && chiffresTelephone(champs.telephone) && telephoneCourt(moi.telephone) !== telephoneCourt(champs.telephone) ? (
                <p className="tunnel-autre-numero" role="status">
                  {t.commande.autreNumero(telephoneCourt(moi.telephone))}{" "}
                  <button type="button" className="btn-lien" onClick={() => change("telephone")(telephoneCourt(moi.telephone))}>{t.commande.reprendreNumero}</button>
                </p>
              ) : null}
            </>
          )}
        </fieldset>

        {/* 2 — Livraison */}
        <fieldset className="tunnel-etape" data-faite={etapeDeuxFaite ? "" : undefined}>
          <legend>
            <span className="tunnel-num" aria-hidden="true">2</span>
            {t.commande.etapeLivraison}
          </legend>
          {retrait ? (
            <div ref={refChoixMode} className="tunnel-choix" role="radiogroup" aria-label={t.commande.modeLivraison}>
              <label className="tunnel-mode">
                <input type="radio" name="mode-livraison" value="domicile" checked={!enRetrait} onChange={() => setMode("domicile")} />
                <span className="tunnel-mode-corps">
                  <strong>{t.commande.modeDomicile}</strong>
                  <span className="legende">
                    {/* Au tunnel d'un devis, les frais convenus (le récapitulatif disait
                        « Offerte » pendant que la carte parlait de gouvernorat). */}
                    {typeof devis?.devis?.frais_livraison_millimes === "number"
                      ? t.commande.modeDomicileDevis(devis.devis.frais_livraison_millimes === 0 ? null : formatePrix(devis.devis.frais_livraison_millimes))
                      : tarifUnique ? t.commande.modeDomicileUnique : t.commande.modeDomicileTexte}
                  </span>
                </span>
                <Camion taille={22} />
              </label>
              <label className="tunnel-mode">
                <input type="radio" name="mode-livraison" value="retrait" checked={enRetrait} onChange={() => setMode("retrait")} />
                <span className="tunnel-mode-corps">
                  <strong>{magasins.length > 1 ? t.commande.modeRetrait : t.commande.modeRetraitA(retrait.ville)}</strong>
                  <span className="legende">
                    {magasins.length > 1 ? t.commande.modeRetraitChoix(villesApresA(magasins))
                      : t.commande.modeRetraitTexte(t.commande.pretSous(auPanier(magasins[0])?.pret_heures ?? retrait.delai_heures))}{" "}
                    <span className="tunnel-gratuit">{t.commande.gratuit}</span>
                  </span>
                </span>
                <IconeMagasin taille={22} />
              </label>
            </div>
          ) : null}
          {!enRetrait && carnet.length > 1 ? (
            <fieldset className="tunnel-carnet">
              <legend>{t.commande.carnet}</legend>
              <div className="tunnel-carnet-liste">
                {carnet.map((a) => {
                  const pose = livraisonDe(a, moi);
                  const choisie = champs.ligne1 === pose.ligne1 && champs.ville === pose.ville && champs.recoitNom === pose.recoitNom;
                  return (
                    <button key={a.id} type="button" className="tunnel-carnet-adresse" aria-pressed={choisie}
                      onClick={() => setChamps((c) => ({ ...c, ...pose }))}>
                      <b>{a.nom_destinataire}</b>
                      <span>{a.ligne1}, {a.ville}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          <div className="tunnel-grille">
            <Champ
              id={`${id}-nom`}
              libelle={t.commande.nom}
              erreur={montre("nom")}
              refChamp={(el) => {
                refs.current.nom = el;
              }}
              valeur={champs.nom}
              onChange={change("nom")}
              autoComplete="name"
              longueur={80}
              large
            />
            {demande("nom")}
            {enRetrait && magasins.length > 1 ? (
              <div className="tunnel-magasins" data-large="">
                <div ref={refMagasins} className="tunnel-choix" role="radiogroup" aria-label={t.commande.retraitOu}
                  aria-describedby={`${id}-magasin-erreur`} data-invalide={tentee && aChoisir ? "" : undefined}>
                  <p className="tunnel-magasin-titre">{t.commande.retraitOu}</p>
                  {magasins.map((m) => {
                    const ici = auPanier(m);
                    return (
                      <label key={m.id} className="tunnel-mode">
                        <input type="radio" name="magasin" value={m.id} checked={magasinId === m.id} onChange={() => { setMagasinChoisi(m.id ?? null); setAlerte((a) => (a === t.commande.choisirMagasin ? null : a)); }} />
                        <span className="tunnel-mode-corps">
                          <strong>{m.nom}</strong>
                          <span>{m.adresse}, {m.ville}</span>
                          {m.horaires ? <span className="legende">{m.horaires}</span> : null}
                          {ici ? <span className="tunnel-magasin-dispo" data-venir={ici.a_faire_venir ? "" : undefined}>{pretDans(ici.a_faire_venir, ici.pret_heures)}</span> : null}
                        </span>
                        <IconeMagasin taille={22} />
                      </label>
                    );
                  })}
                </div>
                <p id={`${id}-magasin-erreur`} className="champ-erreur">{tentee && aChoisir ? t.commande.choisirMagasin : ""}</p>
                <p className="legende">{t.commande.retraitSuite}</p>
              </div>
            ) : enRetrait && retrait ? (
              <div className="tunnel-magasin" data-large="">
                <p className="tunnel-magasin-titre">{t.commande.retraitOu}</p>
                <address>
                  {retrait.adresse}
                  <br />
                  {retrait.ville}
                </address>
                {retrait.horaires ? <p>{retrait.horaires}</p> : null}
                <p className="tunnel-magasin-delai">{pretDans(auPanier(magasins[0])?.a_faire_venir, auPanier(magasins[0])?.pret_heures ?? retrait.delai_heures)}</p>
                <p className="legende">{t.commande.retraitSuite}</p>
              </div>
            ) : (
            <>
            <Champ
              id={`${id}-ligne1`}
              libelle={t.commande.adresse}
              aide={t.commande.adresseAide}
              erreur={montre("ligne1")}
              refChamp={(el) => {
                refs.current.ligne1 = el;
              }}
              valeur={champs.ligne1}
              onChange={change("ligne1")}
              autoComplete="address-line1"
              large
            />
            {demande("ligne1")}
            <Champ
              id={`${id}-ligne2`}
              libelle={t.commande.complement}
              facultatif
              valeur={champs.ligne2}
              onChange={change("ligne2")}
              autoComplete="address-line2"
              large
            />
            <Champ
              id={`${id}-ville`}
              libelle={t.commande.ville}
              erreur={montre("ville")}
              refChamp={(el) => {
                refs.current.ville = el;
              }}
              valeur={champs.ville}
              onChange={(v) => setChamps((c) => {
                // La ville dit son gouvernorat (« Djerba », « Sfax ») : présélectionné s'il n'est pas encore
                // choisi, ou s'il l'avait été par une ville d'avant — jamais par-dessus un choix à la main.
                const libre = !c.gouvernorat || c.gouvernorat === gouvernoratDevine.current;
                const g = libre ? gouvernoratDeVille(v, gouvernorats) : null;
                if (g) gouvernoratDevine.current = g;
                return { ...c, ville: v, ...(g ? { gouvernorat: g } : {}) };
              })}
              autoComplete="address-level2"
              longueur={80}
            />
            <div className="champ">
              <label htmlFor={`${id}-gouvernorat`}>{t.commande.gouvernorat}</label>
              <select
                id={`${id}-gouvernorat`}
                ref={(el) => {
                  refs.current.gouvernorat = el;
                }}
                value={champs.gouvernorat}
                aria-invalid={montre("gouvernorat") ? true : undefined}
                aria-describedby={`${id}-gouvernorat-erreur`}
                onChange={(e) => { gouvernoratDevine.current = null; change("gouvernorat")(e.target.value); }}
                autoComplete="address-level1"
              >
                <option value="">{t.commande.choisirGouvernorat}</option>
                {gouvernorats.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.nom}
                  </option>
                ))}
              </select>
              <p id={`${id}-gouvernorat-erreur`} className="champ-erreur">{montre("gouvernorat")}</p>
              <VilleAilleurs ville={champs.ville} gouvernorat={champs.gouvernorat} gouvernorats={gouvernorats}
                onChoisir={(code) => { gouvernoratDevine.current = code; change("gouvernorat")(code); refs.current.gouvernorat?.focus(); }}
                question={villeDemandee} onGarder={() => amene(refConfirmer.current)} />
            </div>
            <Champ
              id={`${id}-cp`}
              libelle={t.commande.codePostal}
              facultatif
              erreur={montre("codePostal")}
              refChamp={(el) => {
                refs.current.codePostal = el;
              }}
              valeur={champs.codePostal}
              onChange={(v) => change("codePostal")(valeurNumerique(v, 4))}
              autoComplete="postal-code"
              inputMode="numeric"
            />
            {/* Un cadeau, un colis pour sa mère : le livreur l'appelle, elle (bêta, Hajer H016, Slim S015). */}
            <label className="tunnel-case" data-large="">
              <input type="checkbox" checked={champs.recoit === "oui"} onChange={(e) => change("recoit")(e.target.checked ? "oui" : "")} />
              <span>{t.recoit.autre}</span>
            </label>
            {champs.recoit ? (
              <>
                <Champ
                  id={`${id}-recoit-nom`}
                  libelle={t.recoit.nom}
                  erreur={montre("recoitNom")}
                  refChamp={(el) => { refs.current.recoitNom = el; }}
                  valeur={champs.recoitNom}
                  onChange={change("recoitNom")}
                  autoComplete="off"
                  longueur={80}
                />
                <Champ
                  id={`${id}-recoit-telephone`}
                  libelle={t.recoit.telephone}
                  facultatif
                  erreur={montre("recoitTelephone")}
                  refChamp={(el) => { refs.current.recoitTelephone = el; }}
                  valeur={champs.recoitTelephone}
                  onChange={(v) => change("recoitTelephone")(v.slice(0, 20))}
                  autoComplete="off"
                  inputMode="tel"
                />
                <p className="legende" data-large="">{t.recoit.aide}</p>
                {/* Payer à la remise, c'est la faire payer, elle : dit avant de commander (clients N074). */}
                {jePaie ? <p className="legende" data-large="">{t.cadeau.ellePaieRien}</p>
                  : autruiPaie ? <p className="tunnel-autrui" data-large=""><Billets taille={18} /><span>{autruiPaie}{konnect && !convenu ? ` ${t.recoit.paieEnLigne}` : ""}</span></p>
                  : enLigne && !convenu ? <p className="legende" data-large="">{t.recoit.rienAPayer}</p> : null}
              </>
            ) : null}
            </>
            )}
          </div>
          {offrir ? (
            <div className="tunnel-facture" data-ouverte={champs.cadeau ? "" : undefined}>
              <label className="tunnel-case">
                <input type="checkbox" checked={champs.cadeau === "oui"} onChange={(e) => change("cadeau")(e.target.checked ? "oui" : "")} />
                <span>
                  <strong>{t.cadeau.case}</strong>
                  <span className="legende">{enRetrait ? t.cadeau.aideRetrait : t.cadeau.aide}</span>
                </span>
              </label>
              {champs.cadeau ? (
                <>
                {peutPayerLui ? (
                  <label className="tunnel-case tunnel-case-suite">
                    <input type="checkbox" checked={champs.jePaie === "oui"} onChange={(e) => change("jePaie")(e.target.checked ? "oui" : "")} aria-describedby={`${id}-je-paie`} />
                    <span>
                      <strong>{t.cadeau.jePaie}</strong>
                      <span id={`${id}-je-paie`} className="legende">{jePaie ? t.cadeau.jePaieComment(montantDit) : t.cadeau.jePaieAide}</span>
                    </span>
                  </label>
                ) : null}
                <div className="champ tunnel-facture-champs">
                  <label htmlFor={`${id}-mot`}>{t.cadeau.mot} <span className="facultatif">({t.commande.facultatif})</span></label>
                  <textarea id={`${id}-mot`} rows={2} maxLength={300} placeholder={t.cadeau.motExemple} value={champs.mot} onChange={(e) => change("mot")(e.target.value)} aria-describedby={`${id}-mot-aide`} />
                  <p id={`${id}-mot-aide`} className="legende">{t.cadeau.motAide}</p>
                </div>
                </>
              ) : null}
            </div>
          ) : null}

          {!enRetrait && zone && devis && devis.frais_livraison_millimes !== null ? (
            <p className="tunnel-livraison" aria-live="polite">
              <span>{t.commande.livraisonVers(zone)}</span>
              {delai ? <span>{delai}</span> : null}
              <span className="tunnel-livraison-frais">
                {devis.frais_livraison_millimes === 0 || livraisonParCode(devis) ? t.commande.livraisonOfferte : formatePrix(devis.frais_livraison_millimes)}
              </span>
            </p>
          ) : null}
          {/* « La livraison vous est offerte », disait la fiche au prix public ; au tarif pro, le panier passe sous le seuil. */}
          {!enRetrait && devis?.tarif === "pro" && devis.frais_livraison_millimes && !livraisonParCode(devis) && devis.seuil_gratuite_millimes
            && devis.sous_total_millimes < devis.seuil_gratuite_millimes
            && devis.sous_total_millimes + (devis.economie_pro_millimes ?? 0) >= devis.seuil_gratuite_millimes ? (
            <p className="tunnel-seuil-pro legende" data-large="">
              {t.pro.seuilPro(formatePrix(devis.seuil_gratuite_millimes), formatePrix(devis.seuil_gratuite_millimes - devis.sous_total_millimes))}
            </p>
          ) : !enRetrait && devis?.gouvernorat && !livraisonParCode(devis) && manqueGratuite(devis) ? (
            <p className="tunnel-seuil-pro legende" data-large="">
              {t.panier.resteAvantGratuite(formatePrix(manqueGratuite(devis)!))}
              {/* L'achat express ne prend que son article : rien à y ajouter. La saisie, elle, est gardée (gardeSaisie). */}
              {fige ? null : <>{" "}<a href="/catalogue">{t.commande.ajouterArticle}</a></>}
            </p>
          ) : null}
        </fieldset>

        {/* 3 — Paiement */}
        <fieldset className="tunnel-etape">
          <legend>
            <span className="tunnel-num" aria-hidden="true">3</span>
            {t.commande.etapePaiement}
          </legend>
          <div className={(cod || convenu) && konnect && !(devisNumero && convenu) ? "tunnel-choix tunnel-choix-paiement" : "tunnel-choix-paiement"}>
          {convenu ? (
            // (« vous réglez au livreur », sous le titre de la page, ne vaut plus : la feuille de style le retire)
            <label className="tunnel-mode" data-convenu="">
              <input type="radio" name="paiement" value="cod" checked={!enLigne} onChange={() => setPaiement("cod")} />
              <span className="tunnel-mode-corps">
                <strong>{t.commande.reglementConvenu}</strong>
                <span className="legende">{t.commande.reglementConvenuTexte(direReglement(convenu), enRetrait)}</span>
              </span>
              <Billets taille={22} />
            </label>
          ) : cod || !konnect ? (
            <label className="tunnel-mode">
              <input type="radio" name="paiement" value="cod" checked={!enLigne} onChange={() => setPaiement("cod")} disabled={!cod} />
              <span className="tunnel-mode-corps">
                <strong>{enRetrait ? t.commande.codRetrait : t.commande.cod}</strong>
                <span className="legende">{devis?.total_millimes === 0 && devis.code?.applique ? t.commande.rienAPayer : enRetrait ? t.commande.codTexteRetrait : jePaie ? t.cadeau.jePaieCourt : autruiPaie ?? t.commande.codTexte}</span>
                {/* La réponse à « puis-je ouvrir le colis ? », là où l'on décide de payer au livreur (réglage livraison.ouvrir_colis). */}
                {colis && !enRetrait ? <span className="legende tunnel-colis">{colis}</span> : null}
              </span>
              <Billets taille={22} />
            </label>
          ) : null}
          {konnect && !(devisNumero && convenu) ? (
            <label className="tunnel-mode">
              <input type="radio" name="paiement" value="konnect" checked={enLigne} onChange={() => setPaiement("konnect")} />
              <span className="tunnel-mode-corps">
                <strong>{t.commande.konnect}</strong>
                <span className="legende">{t.commande.konnectTexte}</span>
              </span>
              <CarteBancaire taille={22} />
            </label>
          ) : null}
          </div>
          {rappel ? <p className="legende tunnel-rappel">{enRetrait ? t.commande.appelConfirmationRetrait : t.commande.appelConfirmation}</p> : null}
          {avecCodes ? <ChampCode id={id} genre={codesPromo && avoirs ? "deux" : avoirs ? "avoir" : "promo"} code={code} devis={devis} onAppliquer={changeCode} onRetirer={() => changeCode(null)} /> : null}
          {factureSociete ? (
            <div className="tunnel-facture" data-ouverte={facture ? "" : undefined}>
              <label className="tunnel-case">
                <input type="checkbox" checked={facture} onChange={(e) => setFacture(e.target.checked)} />
                <span>
                  <strong>{t.facture.demander}</strong>
                  <span className="legende">{t.facture.demanderAide}</span>
                </span>
              </label>
              {facture ? (
                <div className="tunnel-grille tunnel-facture-champs">
                  {societe && fact.raison === societe.raison ? <p className="legende" data-large="">{t.facture.reprise}</p> : null}
                  <Champ
                    id={`${id}-raison`}
                    libelle={t.facture.raison}
                    erreur={tentee ? erreursFacture.raison : undefined}
                    refChamp={(el) => {
                      refsFacture.current.raison = el;
                    }}
                    valeur={fact.raison}
                    onChange={changeFacture("raison")}
                    autoComplete="organization"
                    longueur={120}
                    large
                  />
                  <Champ
                    id={`${id}-matricule`}
                    libelle={t.facture.matricule}
                    aide={t.facture.matriculeAide}
                    erreur={tentee ? erreursFacture.matricule : undefined}
                    refChamp={(el) => {
                      refsFacture.current.matricule = el;
                    }}
                    valeur={fact.matricule}
                    onChange={(v) => changeFacture("matricule")(v.toUpperCase())}
                    longueur={30}
                    large
                  />
                  {!enRetrait ? (
                    <label className="tunnel-case" data-large="">
                      <input type="checkbox" checked={fact.identique} onChange={(e) => setFact((f) => ({ ...f, identique: e.target.checked }))} />
                      <span>{t.facture.identique}</span>
                    </label>
                  ) : null}
                  {adresseFacture ? (
                    <>
                      <Champ
                        id={`${id}-fact-ligne1`}
                        libelle={t.facture.adresse}
                        facultatif={enRetrait}
                        erreur={tentee ? erreursFacture.ligne1 : undefined}
                        refChamp={(el) => {
                          refsFacture.current.ligne1 = el;
                        }}
                        valeur={fact.ligne1}
                        onChange={changeFacture("ligne1")}
                        autoComplete="billing street-address"
                        longueur={200}
                        large
                      />
                      <Champ
                        id={`${id}-fact-ville`}
                        libelle={t.commande.ville}
                        facultatif={enRetrait}
                        erreur={tentee ? erreursFacture.ville : undefined}
                        refChamp={(el) => {
                          refsFacture.current.ville = el;
                        }}
                        valeur={fact.ville}
                        onChange={changeFacture("ville")}
                        autoComplete="billing address-level2"
                        longueur={80}
                      />
                      <Champ
                        id={`${id}-fact-cp`}
                        libelle={t.commande.codePostal}
                        facultatif
                        erreur={tentee ? erreursFacture.codePostal : undefined}
                        refChamp={(el) => {
                          refsFacture.current.codePostal = el;
                        }}
                        valeur={fact.codePostal}
                        onChange={(v) => changeFacture("codePostal")(valeurNumerique(v, 4))}
                        autoComplete="billing postal-code"
                        inputMode="numeric"
                      />
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="champ">
            <label htmlFor={`${id}-note`}>
              {enRetrait ? t.commande.noteRetrait : t.commande.note} <span className="facultatif">({t.commande.facultatif})</span>
            </label>
            <textarea
              id={`${id}-note`}
              rows={2}
              maxLength={500}
              placeholder={enRetrait ? t.commande.noteRetraitAide : t.commande.noteAide}
              value={champs.note}
              onChange={(e) => change("note")(e.target.value)}
            />
          </div>
        </fieldset>

        <div className="tunnel-envoi">
          <div className="tunnel-conditions" data-invalide={tentee && !accepte ? "" : undefined}>
            <label>
              <input
                type="checkbox"
                ref={refConditions}
                checked={accepte}
                onChange={(e) => setAccepte(e.target.checked)}
                aria-invalid={tentee && !accepte ? true : undefined}
                aria-describedby={`${id}-conditions-aide ${id}-conditions-erreur`}
              />
              {/* Sans lien dans la phrase : au téléphone, la toucher ouvrait la politique de
                  confidentialité dans un autre onglet au lieu de cocher la case. */}
              <span>{t.commande.conditionsAccepte}</span>
            </label>
            <p className="legende tunnel-conditions-liens">
              {t.commande.conditionsLire}{" "}
              <a href="/conditions-de-vente" target="_blank" rel="noopener">{t.commande.conditionsLien}</a>
              <span aria-hidden="true"> · </span>
              <a href="/confidentialite" target="_blank" rel="noopener">{t.commande.confidentialiteLien}</a>
            </p>
            <p id={`${id}-conditions-aide`} className="legende">{t.commande.retractation(retractationJours)}</p>
            {/* Une fois dit, le message garde sa place quand la case est cochée :
                sinon le bouton remonterait sous le doigt qui va le toucher. */}
            <p id={`${id}-conditions-erreur`} className="champ-erreur" data-masque={tentee && accepte ? "" : undefined}>
              {tentee ? t.commande.conditionsManquantes : ""}
            </p>
          </div>
          {/* La vérification anti-robots (Turnstile) : vide pour un acheteur ordinaire, sa case s'il le faut.
              L'acceptation d'un devis, rédigé par l'équipe pour ce client, n'en a pas besoin. */}
          {devisNumero ? null : <ControleRobot demandeRef={jetonRobot} />}
          {fermeture ? <p className="tunnel-fermeture">{fermeture}</p> : null}
          <button ref={refConfirmer} type="submit" className="btn btn-primaire btn-bloc tunnel-bouton" disabled={envoi || !peutPayer} aria-busy={envoi || undefined}>
            <span>{envoi ? (enLigne ? t.commande.konnectVers : t.commande.envoi) : enLigne ? t.commande.confirmerEtPayer : t.commande.confirmer}</span>
            {devis?.total_millimes != null && !envoi ? <Prix millimes={devis.total_millimes} /> : null}
          </button>
          <p className="legende">{t.commande.donnees}</p>
        </div>
      </form>

      <Recap
        panier={fige ? lignesPanier : panierVu.lignes}
        devis={devis}
        enPanne={devisEnPanne ? (messagePanne?.raison === "fermee" ? messagePanne.texte : t.commande.erreur) : null}
        ouvert={recapOuvert}
        onBascule={() => setRecapOuvert((o) => !o)}
        zone={zone}
        retrait={enRetrait}
        magasin={enRetrait ? (magasins.find((m) => m.id === magasinId)?.nom ?? null) : null}
        fige={fige}
        enLigne={enLigne}
        convenu={Boolean(convenu)}
      />
    </div>
  );
}

function Champ({
  id,
  libelle,
  aide,
  erreur,
  facultatif = false,
  large = false,
  valeur,
  onChange,
  refChamp,
  autoComplete,
  inputMode,
  longueur = 200,
}: {
  id: string;
  libelle: string;
  aide?: string;
  erreur?: string;
  facultatif?: boolean;
  large?: boolean;
  valeur: string;
  onChange: (valeur: string) => void;
  refChamp?: (el: HTMLInputElement | null) => void;
  autoComplete?: string;
  inputMode?: "numeric" | "text" | "tel";
  longueur?: number;
}) {
  const decrit = [aide ? `${id}-aide` : null, `${id}-erreur`].filter(Boolean).join(" ");
  return (
    <div className="champ" data-large={large ? "" : undefined}>
      <label htmlFor={id}>
        {libelle} {facultatif ? <span className="facultatif">({t.commande.facultatif})</span> : null}
      </label>
      <input
        id={id}
        ref={refChamp}
        value={valeur}
        autoComplete={autoComplete}
        inputMode={inputMode}
        maxLength={longueur}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit}
        onChange={(e) => onChange(e.target.value)}
      />
      {aide ? <p id={`${id}-aide`} className="legende">{aide}</p> : null}
      <p id={`${id}-erreur`} className="champ-erreur">{erreur}</p>
    </div>
  );
}

/** La zone de Turnstile, montée avec le formulaire (la page attend d'abord le panier) : elle
 *  dépose dans `demandeRef` de quoi obtenir le jeton au moment d'envoyer, et le retire en partant. */
function ControleRobot({ demandeRef }: { demandeRef: React.RefObject<(() => Promise<string | null>) | null> }) {
  const { zone, jeton } = useControleRobot();
  useEffect(() => {
    demandeRef.current = jeton;
    return () => { demandeRef.current = null; };
  }, [demandeRef, jeton]);
  return <div ref={zone} className="controle-robot" />;
}

/** Une ligne qui dépasse ce qui reste (ou qui n'est plus en vente). */
function ligneManque(l: LigneDevis): boolean {
  return l.quantite_disponible < l.quantite || l.insuffisant === true;
}

/** Ce que l'alerte dit d'une ligne qui dépasse : l'article, ce qui reste. */
function phraseDuManque(l: LigneDevis, libelle: string): string {
  return l.insuffisant ? t.commande.manquePasAutant(libelle)
    : l.quantite_disponible > 0 ? t.commande.manqueReste(libelle, l.quantite_disponible) : t.commande.manqueRien(libelle);
}

/** La livraison offerte par un code promo appliqué. */
function livraisonParCode(devis: Devis): boolean {
  return Boolean(devis.code?.applique && devis.code.type === "livraison");
}

/** « bienvenue 10 » → « BIENVENUE10 », comme la base range les codes. */

/** Pourquoi un code ne s'applique pas, dit à l'acheteur. */
function raisonDuCode(info: CodeDevis): string {
  const r = t.promo.raisons;
  switch (info.raison) {
    case "pas_encore":
      return r.pas_encore(info.debut ? JOUR_DEVIS.format(new Date(info.debut)) : "");
    case "minimum":
      return r.minimum(formatePrix(info.minimum_millimes ?? 0), formatePrix(info.manque_millimes ?? 0));
    case "coupe": return r.coupe;
    case "expire": return r.expire;
    case "devis": return r.devis;
    case "epuise": return info.avoir ? r.avoirEpuise(info.valeur ? formatePrix(info.valeur) : null) : r.epuise;
    case "deja": return r.deja;
    case "retrait": return r.retrait;
    case "offerte": return r.offerte;
    default: return r.inconnu;
  }
}

/** Le code promo, replié derrière « Vous avez un code promo ? » : un champ
 *  vide qui s'étale donnerait envie d'aller chercher un code ailleurs.
 *  Tapé, la base dit s'il s'applique ; Entrée l'applique sans envoyer la
 *  commande. Appliqué, il devient une pastille qu'on peut retirer. */
function ChampCode({ id, genre, code, devis, onAppliquer, onRetirer }: {
  id: string;
  /** Un code promo, un avoir, ou les deux : le client qui a un avoir ne cherche pas « code promo ». */
  genre: keyof typeof t.promo.ouvrir;
  code: string | null;
  devis: Devis | null;
  onAppliquer: (code: string) => void;
  onRetirer: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState<string | null>(null);
  const refSaisie = useRef<HTMLInputElement>(null);
  const refApplique = useRef<HTMLDivElement>(null);
  const aFocaliser = useRef<"saisie" | "applique" | null>(null);

  // La réponse de la base pour CE code (une réponse plus ancienne ne compte pas).
  const info = code && devis?.code && devis.code.code === normaliseCode(code) ? devis.code : null;
  const enCours = Boolean(code) && !info;
  const applique = Boolean(info?.applique);
  const refuse = info && !info.applique ? raisonDuCode(info) : null;
  const deplie = ouvert || Boolean(code);
  const valeur = saisie ?? code ?? "";

  useEffect(() => {
    // Refusé, le code rend la main au champ (le bouton, désactivé le temps de
    // la vérification, avait perdu le focus) : on corrige sans le chercher.
    const cible = aFocaliser.current === "saisie" ? refSaisie.current
      : aFocaliser.current === "applique" && applique ? refApplique.current
      : aFocaliser.current === "applique" && refuse ? refSaisie.current
      : null;
    if (!cible) return;
    aFocaliser.current = null;
    cible.focus();
  });

  const appliquer = () => {
    const c = normaliseCode(valeur);
    if (!c) return;
    aFocaliser.current = "applique";
    onAppliquer(c);
  };

  if (!deplie) {
    return (
      <div className="tunnel-promo">
        <button type="button" className="btn-lien tunnel-promo-ouvrir" aria-expanded={false}
          onClick={() => { aFocaliser.current = "saisie"; setOuvert(true); }}>
          <Etiquette taille={16} /> {t.promo.ouvrir[genre]}
        </button>
      </div>
    );
  }
  if (applique && info) {
    const offerte = info.type === "livraison";
    return (
      <div className="tunnel-promo tunnel-promo-applique" ref={refApplique} tabIndex={-1} role="status">
        <span className="tunnel-promo-puce">
          <Coche taille={14} /> <b>{info.code}</b>{" "}
          {/* Un montant plus grand que les articles (un avoir surtout) : ce qui est vraiment déduit. */}
          <span>{info.type === "montant" && devis?.remise_millimes != null && devis.remise_millimes < (info.valeur ?? 0)
            ? `−${formatePrix(devis.remise_millimes)}` : t.promo.offre(info.type, info.valeur, formatePrix)}</span>
        </span>
        <span className="legende">
          {offerte
            ? devis?.frais_livraison_millimes === null ? t.promo.livraisonAttente : t.promo.livraisonOfferte
            : info.avoir && info.solde_millimes != null
              ? info.solde_millimes - (devis?.remise_millimes ?? 0) > 0
                ? t.promo.avoirReste(formatePrix(info.solde_millimes - (devis?.remise_millimes ?? 0)))
                : t.promo.avoirUtilise
            : info.type === "montant" ? t.promo.deduit : t.promo.economie(formatePrix(devis?.remise_millimes ?? 0))}
          {devis?.livraison_reprise ? <> {t.promo.livraisonReprise}</> : null}
        </span>
        <button type="button" className="btn-lien legende" aria-label={t.promo.retirer}
          onClick={() => { aFocaliser.current = "saisie"; setSaisie(""); setOuvert(true); onRetirer(); }}>
          {t.promo.retirerCourt}
        </button>
      </div>
    );
  }
  return (
    <div className="champ tunnel-promo">
      <label htmlFor={`${id}-code`}>{t.promo.libelle[genre]}</label>
      <div className="tunnel-promo-rangee">
        <input
          id={`${id}-code`}
          ref={refSaisie}
          value={valeur}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="done"
          aria-invalid={refuse ? true : undefined}
          aria-describedby={`${id}-code-message`}
          onChange={(e) => setSaisie(e.target.value.replace(/[^A-Za-z0-9 _-]/g, ""))}
          onKeyDown={(e) => {
            // Entrée applique le code : elle n'envoie pas la commande.
            if (e.key === "Enter") {
              e.preventDefault();
              appliquer();
            }
          }}
        />
        <button type="button" className="btn btn-second" onClick={appliquer} disabled={!normaliseCode(valeur) || enCours} aria-busy={enCours || undefined}>
          {enCours ? t.promo.verification : t.promo.appliquer}
        </button>
      </div>
      <p id={`${id}-code-message`} className="champ-erreur" aria-live="polite">{refuse ?? ""}</p>
    </div>
  );
}

/** Le récapitulatif : les lignes du panier telles que la base les vend. */
function Recap({
  panier,
  devis,
  enPanne,
  ouvert,
  onBascule,
  zone,
  retrait,
  magasin = null,
  fige = false,
  enLigne = false,
  convenu = false,
}: {
  panier: LignePanier[];
  devis: Devis | null;
  /** Pourquoi le total ne se calcule pas. */
  enPanne: string | null;
  ouvert: boolean;
  onBascule: () => void;
  zone: string | null;
  retrait: boolean;
  /** Le magasin choisi, parmi ceux de la boutique (…_magasins_retrait). */
  magasin?: string | null;
  /** Les lignes d'un devis : ni retirer, ni ajuster, ni revenir au panier. */
  fige?: boolean;
  /** Payée en ligne : une précommande se paie en commandant, pas à la livraison. */
  enLigne?: boolean;
  /** Il règle par chèque ou virement, plus tard. */
  convenu?: boolean;
}) {
  const parId = new Map<string, LigneDevis>((devis?.lignes ?? []).map((l) => [l.variante_id, l]));
  // Sans gouvernorat, pas de frais : le total des articles (remise déduite).
  const total = devis ? (devis.total_millimes ?? devis.sous_total_millimes - (devis.remise_millimes ?? 0)) : null;
  const offerteParCode = devis ? livraisonParCode(devis) : false;

  return (
    <aside className="tunnel-recap" data-ouvert={ouvert ? "" : undefined} aria-labelledby="recap-titre">
      <button type="button" className="tunnel-recap-bascule" aria-expanded={ouvert} aria-controls="recap-corps" onClick={onBascule}>
        <span>{ouvert ? t.commande.masquerRecap : t.commande.afficherRecap}</span>
        {total !== null ? <Prix millimes={total} /> : null}
      </button>
      <div id="recap-corps" className="tunnel-recap-corps">
        <div className="tunnel-recap-tete">
          <h2 id="recap-titre">{t.commande.recapitulatif}</h2>
          {fige ? null : (
            <button type="button" className="btn-lien legende" onClick={ouvrePanier}>
              {t.commande.retourPanier}
            </button>
          )}
        </div>
        <ul className="tunnel-lignes">
          {panier.map((ligne) => {
            const d = parId.get(ligne.varianteId);
            const image = d?.image ?? ligne.image;
            const indisponible = d !== undefined && d.quantite_disponible === 0;
            const reste = d !== undefined && !indisponible && d.quantite_disponible < ligne.quantite ? d.quantite_disponible : null;
            const pasAutant = d?.insuffisant === true && ligne.quantite >= d.quantite;
            // Sous le minimum de la déclinaison (des vis par dix) : le devis
            // n'est pas complet ; on propose d'y passer d'un geste.
            const minimum = d?.quantite_min ?? 1;
            const sousMinimum = d !== undefined && !indisponible && reste === null && ligne.quantite < minimum;
            return (
              <li key={ligne.varianteId} className="tunnel-ligne" data-indisponible={indisponible ? "" : undefined}>
                <span className="tunnel-vignette">
                  {image ? (
                    <Image src={urlFichier(image)} alt="" fill sizes="64px" />
                  ) : (
                    <span className="attente-photo" aria-hidden="true">
                      <span className="filigrane" />
                    </span>
                  )}
                  <span className="tunnel-vignette-n" aria-hidden="true">{ligne.quantite}</span>
                </span>
                <span className="tunnel-ligne-corps">
                  <span className="tunnel-ligne-nom">{d?.produit_nom ?? ligne.libelle}</span>
                  {d?.variante_libelle ? <span className="legende">{d.variante_libelle}</span> : null}
                  <span className="legende">{t.commande.quantite(ligne.quantite)}</span>
                  {fige ? null : <LigneChangee ligne={ligne} manque={indisponible || reste !== null} />}
                  {d?.precommande && !indisponible ? (
                    <span className="tunnel-ligne-precommande">
                      <Calendrier taille={13} /> {(() => { const j = d.precommande.date_prevue ? jourPrevu(d.precommande.date_prevue) : null; return d.precommande.manque || !j ? t.precommande.aRecevoir(d.precommande.manque ?? ligne.quantite, j) : t.precommande.ligne(j); })()}
                    </span>
                  ) : null}
                  {indisponible ? (
                    <span className="tunnel-ligne-alerte">
                      {t.commande.indisponible}{" "}
                      {fige ? null : (
                        <button type="button" className="btn-lien" onClick={() => retireDuPanier(ligne.varianteId)}>
                          {t.commande.retirer}
                        </button>
                      )}
                    </span>
                  ) : reste !== null ? (
                    <span className="tunnel-ligne-alerte">
                      {t.commande.reste(reste)}{" "}
                      {fige ? null : (
                        <button type="button" className="btn-lien" onClick={() => ramenePanier(ligne.varianteId, reste)}>
                          {t.commande.ramener(reste)}
                        </button>
                      )}
                    </span>
                  ) : pasAutant ? (
                    <span className="tunnel-ligne-alerte">{t.panier.pasAutant}</span>
                  ) : sousMinimum ? (
                    <span className="tunnel-ligne-alerte">
                      {t.commande.sousMinimum(minimum)}{" "}
                      {fige ? null : (
                        <button type="button" className="btn-lien" onClick={() => ramenePanier(ligne.varianteId, minimum)}>
                          {t.commande.ajuster(minimum)}
                        </button>
                      )}
                    </span>
                  ) : null}
                </span>
                <span className="tunnel-ligne-prix">
                  {d?.total_ligne_millimes != null ? <Prix millimes={d.total_ligne_millimes} /> : null}
                  {d?.total_sans_lot_millimes ? (
                    <s className="tunnel-ligne-public">{formatePrix(d.total_sans_lot_millimes)}</s>
                  ) : d?.total_sans_palier_millimes ? (
                    <s className="tunnel-ligne-public">{formatePrix(d.total_sans_palier_millimes)}</s>
                  ) : d?.prix_public_millimes ? (
                    <s className="tunnel-ligne-public">{formatePrix(d.prix_public_millimes * ligne.quantite)}</s>
                  ) : null}
                  {d?.palier ? <span className="tunnel-ligne-palier">{t.commande.palier(d.palier)}</span> : null}
                  {d?.lot ? <span className="tunnel-ligne-palier">{t.commande.lot(d.lot)}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>

        {/* Une précommande : la commande part à l'arrivage, on le dit avant qu'elle soit passée. */}
        {devis?.precommande ? (
          <p className="tunnel-precommande legende" data-precommande={devis.precommande.date_prevue ?? ""}>
            {t.precommande.tunnel(devis.precommande.date_prevue ? jourPrevu(devis.precommande.date_prevue) : null, enLigne, convenu)}
          </p>
        ) : null}

        {devis ? (
          <dl className="tunnel-totaux">
            {devis.tarif === "devis" && devis.devis ? (
              <div className="tunnel-tarif-pro tunnel-tarif-devis">
                <dt>{t.devis.tarif(devis.devis.numero)}</dt>
                <dd className="legende">{t.devis.valableJusquau(JOUR_DEVIS.format(new Date(`${devis.devis.valide_jusqu_au}T12:00:00`)))}</dd>
              </div>
            ) : null}
            {devis.tarif === "pro" ? (
              <div className="tunnel-tarif-pro">
                <dt><span className="pro-badge">{t.pro.badge}</span> {t.pro.tarifApplique}</dt>
                <dd>{devis.economie_pro_millimes ? <b>{t.pro.economie(formatePrix(devis.economie_pro_millimes))}</b> : null}</dd>
              </div>
            ) : null}
            {/* Les lots réunis : déjà déduits des lignes, on dit ce qu'ils font gagner. */}
            {(devis.lots ?? []).map((l) => (
              <div key={l.id} className="tunnel-tarif-pro tunnel-lot">
                <dt>{t.lots.ligne(l.nom, l.fois)}</dt>
                <dd><b>{t.lots.economie(formatePrix(l.economie_millimes))}</b></dd>
              </div>
            ))}
            <div>
              <dt>{t.commande.sousTotal}</dt>
              <dd><Prix millimes={devis.sous_total_millimes} /></dd>
            </div>
            <div>
              <dt>{retrait ? (magasin ? t.commande.retraitChez(magasin) : t.commande.modeRetrait) : zone ? t.commande.livraisonVers(zone) : t.commande.livraison}</dt>
              <dd>
                {retrait && devis.mode === "retrait" ? (
                  t.commande.gratuit
                ) : offerteParCode ? (
                  <>
                    {devis.frais_livraison_millimes ? <s className="tunnel-barre">{formatePrix(devis.frais_livraison_millimes)}</s> : null}{" "}
                    {t.commande.livraisonOfferte}
                  </>
                ) : devis.frais_livraison_millimes === null ? (
                  <span className="legende">{t.commande.selonGouvernorat}</span>
                ) : devis.frais_livraison_millimes === 0 ? (
                  t.commande.livraisonOfferte
                ) : (
                  <Prix millimes={devis.frais_livraison_millimes} />
                )}
              </dd>
            </div>
            {devis.mode === "domicile" && devis.supplement_poids_millimes && devis.poids_grammes ? (
              <div className="tunnel-totaux-detail">
                <dt>{t.commande.supplementPoids(poidsLisible(devis.poids_grammes))}</dt>
                <dd><Prix millimes={devis.supplement_poids_millimes} /></dd>
              </div>
            ) : null}
            {devis.code?.applique && devis.code.type !== "livraison" && devis.remise_millimes ? (
              <div className="tunnel-remise">
                <dt>{devis.code.avoir ? t.promo.ligneAvoir : t.promo.ligne(devis.code.code)}</dt>
                <dd>−<Prix millimes={devis.remise_millimes} /></dd>
              </div>
            ) : null}
            <div className="tunnel-total">
              <dt>
                {t.commande.total} <span className="ttc">{t.commande.ttc}</span>
              </dt>
              <dd><Prix millimes={total ?? devis.sous_total_millimes} fort /></dd>
            </div>
          </dl>
        ) : (
          <p className="legende tunnel-calcul" aria-live="polite">{enPanne ?? t.commande.calcul}</p>
        )}
      </div>
    </aside>
  );
}
