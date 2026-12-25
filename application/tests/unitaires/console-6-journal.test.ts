import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACTIONS,
  CANAL_JOURNAL,
  GENRES_JOURNAL,
  changementsJournal,
  cibleLisible,
  detailComplet,
  detailJournal,
  estGesteEnvois,
  jourValide,
  libelleAction,
  libelleSignal,
} from "@/lib/console/journal";
import { vigilances, type LignePilotage } from "@/lib/console/pilotage";

/* Le journal de la plateforme (lib/console/journal.ts) : le nom de chaque
   geste, son détail dit comme à l'écran, jamais un code. */

const UUID = "3f2b8c1e-9a4d-4e7f-8b21-0c5d6e7f8a9b";

describe("libelleAction", () => {
  test("un geste connu porte son nom", () => {
    expect(libelleAction("boutique.creer")).toBe("Boutique créée");
    expect(libelleAction("code_promo.couper")).toBe("Code promo coupé");
    expect(libelleAction("vigilance.reportee")).toBe("Signal mis à plus tard");
  });
  test("un geste sans nom se lit par son genre et son geste, sans souligné", () => {
    expect(libelleAction("code_promo.dupliquer_vite")).toBe("Codes promo : dupliquer vite");
    expect(libelleAction("boutique.archiver")).toBe("Boutiques : archiver");
  });
  test("un genre inconnu prend une majuscule et perd ses soulignés", () => {
    expect(libelleAction("bon_de_livraison.imprimer")).toBe("Bon de livraison : imprimer");
  });
  test("une action sans point se lit comme un genre seul", () => {
    expect(libelleAction("inventaire")).toBe("Inventaire");
    expect(libelleAction("")).toBe("");
  });
  test("chaque nom de geste commence par une majuscule", () => {
    for (const [code, nom] of Object.entries(ACTIONS)) {
      expect({ code, initiale: nom.charAt(0) === nom.charAt(0).toUpperCase() }).toEqual({ code, initiale: true });
    }
  });
});

/* Chaque geste que la base trace (private.console_trace, toutes migrations)
   a un nom : sans lui, le journal écrivait le code sans accents
   (« Boutiques : prefixe commandes »). Les codes composés dans la base
   (« 'export.' || p_quoi ») ont leurs suites ici, et toute nouvelle famille
   doit y venir. */
const SUITES: Record<string, string[]> = {
  "export.": ["journal", "tableau", "boutiques", "commandes", "articles", "clients", "catalogue", "stock", "sav", "lettre", "versements"],
  "compte.": ["mot_de_passe", "deconnexion_partout"],
  "note.": ["epingler", "detacher", "rappel_fait", "supprimer"],
  "code_promo.": ["couper", "reactiver"],
  "lot.": ["couper", "rallumer"],
  "panier.": ["relance", "ignore"],
  "alerte_retour.": ["prevenue", "annulee"],
  "facturation.abonnement_": ["suspendu", "repris"],
  "support.": ["article", "photo", "caracteristique", "commande", "client", "versement", "fournisseur"],
};

/** Le troisième argument de chaque appel à private.console_trace dans les migrations. */
function actionsTracees(): { codes: Set<string>; familles: Set<string> } {
  const dossier = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
  const codes = new Set<string>();
  const familles = new Set<string>();
  for (const nom of readdirSync(dossier).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(join(dossier, nom), "utf8");
    for (const m of sql.matchAll(/console_trace\s*\(/g)) {
      if (/function\s+[\w.]*$/.test(sql.slice(Math.max(0, m.index - 40), m.index))) continue;
      const args: string[] = [];
      let prof = 1, cour = "", chaine = false;
      for (let i = m.index + m[0].length; i < sql.length; i++) {
        const c = sql[i];
        if (chaine) { cour += c; if (c === "'") chaine = false; continue; }
        if (c === "'") { chaine = true; cour += c; continue; }
        if (c === "(") prof++;
        if (c === ")" && --prof === 0) break;
        if (c === "," && prof === 1) { args.push(cour); cour = ""; continue; }
        cour += c;
      }
      args.push(cour);
      const action = args[2] ?? "";
      for (const f of action.matchAll(/'([a-z_]+\.[a-z_]*)'\s*\|\|/g)) familles.add(f[1]);
      for (const c of action.replace(/'[a-z_]+\.[a-z_]*'\s*\|\|/g, "").matchAll(/'([a-z_]+\.[a-z_]+)'/g)) codes.add(c[1]);
    }
  }
  return { codes, familles };
}

describe("chaque geste tracé par la base a un nom", () => {
  const { codes, familles } = actionsTracees();
  test("les migrations tracent bien des gestes (le relevé n'est pas vide)", () => {
    expect(codes.size).toBeGreaterThan(100);
    expect(codes.has("boutique.prefixe_commandes")).toBe(true);
    expect(codes.has("boutique.activite_simulee")).toBe(true);
    expect(familles.has("export.")).toBe(true);
  });
  test("chaque code écrit en toutes lettres a son nom dans ACTIONS", () => {
    expect([...codes].filter((c) => !ACTIONS[c]).sort()).toEqual([]);
  });
  test("chaque code composé dans la base a ses suites connues, et chacune a son nom", () => {
    expect([...familles].filter((f) => !SUITES[f]).sort()).toEqual([]);
    const sansNom = Object.entries(SUITES).flatMap(([f, suites]) => suites.map((s) => f + s)).filter((c) => !ACTIONS[c]);
    expect(sansNom).toEqual([]);
  });
  test("les gestes récents de la console se lisent en mots, pas par leur code", () => {
    expect(libelleAction("boutique.prefixe_commandes")).toBe("Préfixe des numéros de commande changé");
    expect(libelleAction("boutique.activite_simulee")).toBe("Activité simulée");
    expect(libelleAction("transporteur.brancher")).toBe("Transporteur branché");
    expect(libelleAction("export.stock")).toBe("Journal du stock exporté");
  });
  test("un geste groupé sur le catalogue dit son geste comme le bouton, pas son code", () => {
    expect(detailJournal("catalogue.geste_groupe", "pas_avant")).toBe("Plus mis en avant");
    expect(detailJournal("catalogue.geste_groupe", "publier")).toBe("En vitrine");
    expect(detailJournal("catalogue.geste_groupe_annule", "rayon")).toBe("Rangés dans un rayon");
    expect(detailJournal("catalogue.geste_groupe", "inconnu")).toBe("inconnu");
    expect(detailJournal("boutique.prefixe_commandes", "KBL3")).toBe("KBL3");
  });
});

describe("GENRES_JOURNAL", () => {
  test("chaque genre est unique et a un titre", () => {
    const cles = GENRES_JOURNAL.map((g) => g.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const g of GENRES_JOURNAL) expect(g.titre.length).toBeGreaterThan(0);
  });
  test("les genres des gestes de la console se filtrent", () => {
    const cles = new Set(GENRES_JOURNAL.map((g) => g.cle));
    for (const genre of ["boutique", "formule", "module", "domaine", "note", "export", "prospect", "vigilance", "commande", "avis"]) {
      expect(cles.has(genre)).toBe(true);
    }
  });
  test("chaque geste nommé a un genre de filtre (la base filtre sur le préfixe exact) : « Client créé » se retrouve, les tickets, produits, lieux, déclinaisons, fournisseurs aussi", () => {
    const cles = new Set(GENRES_JOURNAL.map((g) => g.cle));
    const sansFiltre = [...new Set(Object.keys(ACTIONS).map((a) => a.split(".")[0]))].filter((genre) => !cles.has(genre));
    expect(sansFiltre).toEqual([]);
    for (const genre of ["client", "clients", "ticket", "produit", "lieu", "declinaison", "fournisseur", "demonstration"]) {
      expect(cles.has(genre)).toBe(true);
    }
  });
  test("deux genres n'ont jamais le même titre (« client » et « clients » se distinguent dans la liste)", () => {
    const titres = GENRES_JOURNAL.map((g) => g.titre);
    expect(new Set(titres).size).toBe(titres.length);
    expect(GENRES_JOURNAL.find((g) => g.cle === "client")?.titre).toBe("Clients (création, coordonnées)");
    expect(GENRES_JOURNAL.find((g) => g.cle === "clients")?.titre).toBe("Clients (compte pro, confiance)");
  });
});

describe("detailJournal", () => {
  test("notes, annonces, photos importées et apparence : rien à ajouter au geste", () => {
    expect(detailJournal("note.ajouter", "texte privé")).toBe("");
    expect(detailJournal("annonce.publier", "x")).toBe("");
    expect(detailJournal("catalogue.photos", "12")).toBe("");
    expect(detailJournal("catalogue.photos_retirees", "12")).toBe("");
    expect(detailJournal("apparence.publier", "apparence")).toBe("");
  });

  test("la formule par son nom ; sans formule, « Sur mesure »", () => {
    const formules = new Map([["pro", "Pro"]]);
    expect(detailJournal("boutique.formule", "pro", { formules })).toBe("Pro");
    expect(detailJournal("boutique.formule", "inconnue", { formules })).toBe("inconnue");
    expect(detailJournal("boutique.formule", "pro")).toBe("pro");
    expect(detailJournal("boutique.formule", null)).toBe("Sur mesure");
    expect(detailJournal("formule.quotas", "pro", { formules })).toBe("Pro");
    expect(detailJournal("formule.quotas", "pro")).toBe("pro");
  });

  test("le métier posé par son nom", () => {
    const metiers = new Map([["bagagerie", "Bagagerie"]]);
    expect(detailJournal("boutique.metier", "bagagerie", { metiers })).toBe("Bagagerie");
    expect(detailJournal("boutique.metier", "autre", { metiers })).toBe("autre");
  });

  test("sans cible, rien", () => {
    expect(detailJournal("boutique.statut", null)).toBe("");
    expect(detailJournal("domaine.ajouter", "")).toBe("");
  });

  test("statut, image, module, étape et accès support : dits en mots", () => {
    expect(detailJournal("boutique.statut", "active")).toBe("Ouverte");
    expect(detailJournal("boutique.statut", "fermee")).toBe("Fermée");
    expect(detailJournal("boutique.statut", "archivee")).toBe("archivee");
    expect(detailJournal("theme.image", "favicon")).toBe("Icône d'onglet");
    expect(detailJournal("theme.image", "inconnu")).toBe("inconnu");
    expect(detailJournal("module.activer", "paiement_en_ligne")).toBe("Paiement en ligne");
    expect(detailJournal("module.couper", "nouveau_module")).toBe("nouveau_module");
    expect(detailJournal("mise_en_place.faite", "commande_test")).toBe("Commande test");
    expect(detailJournal("mise_en_place.a_faire", "inconnue")).toBe("inconnue");
    expect(detailJournal("support.ouvert", "admin")).toBe("Agir comme un administrateur");
    expect(detailJournal("support.ferme", "lecture")).toBe("Regarder");
    expect(detailJournal("support.ouvert", "autre")).toBe("autre");
  });

  test("une tranche de poids : en grammes sous le kilo, en kilos (virgule) au-delà", () => {
    expect(detailJournal("reglages.tranche_poids", "500")).toBe("Jusqu'à 500 g");
    expect(detailJournal("reglages.tranche_poids", "1000")).toBe("Jusqu'à 1 kg");
    expect(detailJournal("reglages.tranche_poids", "2500")).toBe("Jusqu'à 2,5 kg");
    expect(detailJournal("reglages.tranche_poids", "2250")).toBe("Jusqu'à 2,25 kg");
    expect(detailJournal("reglages.tranche_poids_supprimee", "30000")).toBe("Jusqu'à 30 kg");
    expect(detailJournal("reglages.tranche_poids", "au-delà")).toBe("Au-delà de la dernière tranche");
    expect(detailJournal("reglages.tranche_poids", "tranche B")).toBe("tranche B");
  });

  test("le canal d'un geste sur les envois : E-mails ou SMS", () => {
    expect(detailJournal("boutique.credit_envois", "email")).toBe("E-mails");
    expect(detailJournal("boutique.credit_envois_retire", "sms")).toBe("SMS");
    expect(detailJournal("plateforme.forfait_envoi", "sms")).toBe("SMS");
    expect(detailJournal("plateforme.forfait_envoi", "whatsapp")).toBe("whatsapp");
    expect(CANAL_JOURNAL).toEqual({ email: "E-mails", sms: "SMS" });
  });

  test("la file relancée : e-mails de commande ou envois à SkanFact", () => {
    expect(detailJournal("boutique.file_relancee", "courriels")).toBe("E-mails de commande");
    expect(detailJournal("boutique.file_relancee", "skanfact")).toBe("Envois à SkanFact");
    expect(detailJournal("boutique.file_relancee", "autre")).toBe("autre");
  });

  test("un signal mis à plus tard ou repris se lit par son genre", () => {
    expect(detailJournal("vigilance.reportee", `${UUID}:attente`)).toBe("Commandes à confirmer");
    expect(detailJournal("vigilance.reprise", `${UUID}:certificat:maymar.tn`)).toBe("Certificat de maymar.tn");
    expect(detailJournal("vigilance.reportee", null)).toBe("");
  });

  test("ailleurs, la cible telle quelle, sauf un identifiant technique", () => {
    expect(detailJournal("domaine.ajouter", "maymar.tn")).toBe("maymar.tn");
    expect(detailJournal("page.retirer", UUID)).toBe("");
  });
});

describe("cibleLisible et estGesteEnvois", () => {
  test("un identifiant (UUID, majuscules comprises) ne se montre pas", () => {
    expect(cibleLisible(UUID)).toBe("");
    expect(cibleLisible(UUID.toUpperCase())).toBe("");
    expect(cibleLisible(null)).toBe("");
    expect(cibleLisible("")).toBe("");
    expect(cibleLisible("Valise cabine")).toBe("Valise cabine");
    expect(cibleLisible("3f2b8c1e")).toBe("3f2b8c1e");
  });
  test("les gestes sur les envois : crédit de la boutique, forfait du fournisseur", () => {
    expect(estGesteEnvois("boutique.credit_envois")).toBe(true);
    expect(estGesteEnvois("boutique.credit_envois_retire")).toBe(true);
    expect(estGesteEnvois("plateforme.forfait_envoi")).toBe(true);
    expect(estGesteEnvois("boutique.quotas")).toBe(false);
  });
});

describe("jourValide", () => {
  test("un jour « 2026-10-05 » d'un formulaire passe tel quel", () => {
    expect(jourValide("2026-10-05")).toBe("2026-10-05");
    expect(jourValide("2024-02-29")).toBe("2024-02-29");
  });
  test("le 30 février, le 29 février d'une année commune, le mois 13 n'existent pas", () => {
    expect(jourValide("2026-02-30")).toBeNull();
    expect(jourValide("2025-02-29")).toBeNull();
    expect(jourValide("2026-13-01")).toBeNull();
    expect(jourValide("2026-04-31")).toBeNull();
  });
  test("un autre format ou rien : null", () => {
    expect(jourValide("2026-1-5")).toBeNull();
    expect(jourValide("05/10/2026")).toBeNull();
    expect(jourValide("2026-10-05T00:00")).toBeNull();
    expect(jourValide("")).toBeNull();
    expect(jourValide(null)).toBeNull();
    expect(jourValide(undefined)).toBeNull();
  });
});

describe("libelleSignal", () => {
  test("chaque genre connu se dit en mots", () => {
    expect(libelleSignal(`${UUID}:refus`)).toBe("Refus à la livraison");
    expect(libelleSignal(`${UUID}:sans-client`)).toBe("Sans client SkanFact");
    expect(libelleSignal(`${UUID}:rappel:42`)).toBe("Rappel d'une note");
    expect(libelleSignal("plateforme:forfait-sms:jour")).toBe("Forfait de SMS du fournisseur");
    expect(libelleSignal("plateforme:maintenance")).toBe("En maintenance");
  });
  test("un certificat dit son domaine", () => {
    expect(libelleSignal(`${UUID}:certificat:www.maymar.tn`)).toBe("Certificat de www.maymar.tn");
    expect(libelleSignal(`${UUID}:certificat`)).toBe("certificat");
  });
  test("rien, ou une clé sans genre : vide", () => {
    expect(libelleSignal(null)).toBe("");
    expect(libelleSignal("")).toBe("");
    expect(libelleSignal("seul")).toBe("");
  });

  test("les signaux d'activité d'une boutique (attente, SAV, quota…) se disent tous en mots", () => {
    const maintenant = Date.parse("2026-12-05T12:00:00Z");
    const b: LignePilotage = {
      id: UUID, slug: "maymar", nom: "Maymar", statut: "en_preparation", demonstration: false, creee_le: "2026-11-01T00:00:00Z", hote: null,
      marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
      mise_en_place: { faites: 3, total: 11, prochaine: "catalogue" },
      commandes: { a_confirmer: 2, attente_depuis: "2026-12-04T00:00:00Z", semaine: 0, encaisse_semaine: 0 },
      jours: [], produits: 0, publies: 0, equipe: 0, support: { jusqua: "2026-12-05T15:00:00Z", role: "lecture" }, facturation: null,
    };
    const v = vigilances([b], maintenant, {
      quotas: { boutiques: [{ id: UUID, canal: "email", envoyes: 95, quota: 100 }], forfaits: { email: null, sms: null }, mois: { email: 0, sms: 0 }, jour: { email: 0, sms: 0 } },
    });
    for (const x of v) expect({ cle: x.cle, libelle: libelleSignal(x.cle) === x.type }).toEqual({ cle: x.cle, libelle: false });
  });

  test("les signaux de la surveillance, des envois et des conditions mis à plus tard se disent en mots au journal, jamais par leur code", () => {
    expect(detailJournal("vigilance.reportee", `${UUID}:courriels-coinces`)).toBe("E-mails de commande qui ne partent pas");
    expect(detailJournal("vigilance.reportee", `${UUID}:skanfact-coince`)).toBe("Factures qui n'arrivent pas dans SkanFact");
    expect(detailJournal("vigilance.reportee", `${UUID}:domaine-envoi`)).toBe("Domaine d'envoi éteint");
    expect(detailJournal("vigilance.reportee", `${UUID}:panne:maymar.tn`)).toBe("Vitrine qui ne s'ouvre pas sur maymar.tn");
    expect(detailJournal("vigilance.reprise", `${UUID}:lente:maymar.tn`)).toBe("Vitrine lente sur maymar.tn");
    expect(detailJournal("vigilance.reportee", "plateforme:surveillance")).toBe("Surveillance horaire arrêtée");
    expect(detailJournal("vigilance.reportee", "plateforme:envois")).toBe("E-mails refusés");
    expect(detailJournal("vigilance.reportee", `${UUID}:conditions`)).toBe("Conditions de service non acceptées");
    expect(detailJournal("vigilance.reportee", "plateforme:conditions")).toBe("Conditions de service pas encore publiées");
    expect(libelleSignal(`${UUID}:lente`)).toBe("Vitrine lente");

    // Tous les signaux que vigilances() produit hors activité : surveillance horaire, envois refusés, conditions, maintenance, erreurs.
    const maintenant = Date.parse("2026-12-05T12:00:00Z");
    const b: LignePilotage = {
      id: UUID, slug: "maymar", nom: "Maymar", statut: "active", demonstration: false, creee_le: "2026-11-01T00:00:00Z", hote: null,
      marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
      mise_en_place: { faites: 11, total: 11, prochaine: null },
      commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
      jours: [], produits: 0, publies: 0, equipe: 0, support: null, facturation: null,
    };
    const releve = (genre: string, ok: boolean, lent = false) => ({ boutique_id: UUID, genre, cible: "maymar.tn", ok, lent, detail: null });
    const surveillance = {
      dernier: { debut: "2026-12-05T11:00:00Z", releves: [releve("page", true, true), releve("page", false), releve("courriels", false), releve("skanfact", false), releve("domaine_envoi", false)] },
      derniere_heure: "2026-12-05T08:00:00Z",
    };
    const v = [
      ...vigilances([b], maintenant, {
        surveillance, envoisRefuses: 3, conditions: { en_vigueur: null, brouillon: false, manquantes: [] },
        erreurs: [{ boutique_id: null, erreurs: 1, fois: 1, derniere_le: "2026-12-05T11:00:00Z", surface: "serveur" }],
        maintenance: { plateforme: { message: null, depuis: "2026-12-05T10:00:00Z" }, boutiques: [] },
      }),
      ...vigilances([b], maintenant, { conditions: { en_vigueur: 2, brouillon: false, manquantes: [UUID] } }),
    ];
    expect(v.map((x) => x.type).sort()).toEqual(
      ["conditions", "conditions", "courriels-coinces", "domaine-envoi", "envois", "erreurs", "lente", "maintenance", "panne", "skanfact-coince", "surveillance"],
    );
    for (const x of v) expect({ cle: x.cle, libelle: libelleSignal(x.cle) === x.type }).toEqual({ cle: x.cle, libelle: false });
  });
});

describe("changementsJournal — « avant → après »", () => {
  const formules = new Map([["pro", "Pro"], ["essentiel", "Essentiel"]]);
  const droits = new Map([["catalogue.favoris", "Favoris"], ["vitrine.partage", "Partager une fiche"]]);
  const dit = (action: string, avant: Record<string, unknown> | null, apres: Record<string, unknown> | null, cible: string | null = null) =>
    changementsJournal({ action, cible, avant, apres }, { formules, droits });

  test("une formule : d'où l'on vient, où l'on va ; sans formule, « Sur mesure »", () => {
    expect(dit("boutique.formule", { formule: "pro" }, { formule: "essentiel" })).toEqual(["Pro → Essentiel"]);
    expect(dit("boutique.formule", { formule: null }, { formule: "inconnue" })).toEqual(["Sur mesure → inconnue"]);
    expect(dit("boutique.formule", null, { formule: "pro" })).toEqual([]);
  });
  test("un statut", () => {
    expect(dit("boutique.statut", { statut: "active" }, { statut: "suspendue" })).toEqual(["Ouverte → Suspendue"]);
    expect(dit("boutique.statut", { statut: "gelee" }, { statut: "archivee" })).toEqual(["gelee → archivee"]);
    expect(dit("boutique.statut", null, null)).toEqual([]);
  });
  test("l'adresse de connexion d'un compte", () => {
    expect(dit("compte.adresse", { email: "a@x.test" }, { email: "b@x.test" })).toEqual(["a@x.test → b@x.test"]);
    expect(dit("compte.adresse", null, { email: "b@x.test" })).toEqual([]);
  });
  test("l'étape d'un prospect, avec son nom", () => {
    expect(dit("prospect.etape", { etape: "a_contacter" }, { etape: "perdu", motif: "Essai" }, "Épicerie")).toEqual(["Épicerie : À contacter → Perdu"]);
    expect(dit("prospect.etape", { etape: "x" }, { etape: "y" })).toEqual(["x → y"]);
    expect(dit("prospect.etape", null, { etape: "demo" }, "Épicerie")).toEqual([]);
  });
  test("le prix d'une boutique, HT, et ses écarts à la formule", () => {
    expect(dit("boutique.droits", { prix: null, exceptions: {} }, { prix: 42500, exceptions: {} })).toEqual(["prix de la formule → 42,500 TND HT"]);
    expect(dit("boutique.droits", { prix: 42500, exceptions: { "catalogue.favoris": true } }, { prix: 42500, exceptions: { "vitrine.partage": false } }))
      .toEqual(["Favoris : ouvert → comme la formule", "Partager une fiche : comme la formule → fermé"]);
    expect(dit("boutique.droits", { prix: 1 }, { prix: 1 })).toEqual([]);
    // Un droit prêté se lit avec son dernier jour, et la fin du prêt se dit (alpha, console N075).
    expect(dit("boutique.droits", { exceptions: {} }, { exceptions: { "catalogue.favoris": "2027-01-31" } })).toEqual(["Favoris : comme la formule → prêté jusqu'au 31 janv. 2027"]);
    expect(dit("boutique.droits", { exceptions: { "catalogue.favoris": "2027-01-31" } }, { exceptions: {}, fin_du_pret: true })).toEqual(["Favoris : prêt fini le 31 janv. 2027"]);
  });
  test("un seul droit ouvert ou fermé d'un geste ; inconnu, son code", () => {
    expect(dit("boutique.droits", { "catalogue.favoris": false }, { "catalogue.favoris": true }, "catalogue.favoris")).toEqual(["Favoris : fermé → ouvert"]);
    expect(dit("boutique.droits", { "x.y": true }, { "x.y": false }, "x.y")).toEqual(["x.y : ouvert → fermé"]);
  });
  test("une formule modifiée : son nom, son prix, ce qu'elle gagne et ce qu'elle perd", () => {
    expect(dit("formule.modifier", { nom: "Pro", prix: null, droits: ["catalogue.favoris"] }, { nom: "Pro", prix: 99000, droits: ["vitrine.partage"] }))
      .toEqual(["Pro", "prix à fixer → 99,000 TND HT", "+ Partager une fiche", "− Favoris"]);
    expect(dit("formule.modifier", { nom: "Pro", prix: 1000 }, { nom: "Pro Plus", prix: 1000 })).toEqual(["Pro → Pro Plus"]);
    expect(dit("formule.modifier", null, null)).toEqual([]);
  });
  test("les réglages du backoffice, dits comme au journal du commerçant", () => {
    expect(dit("reglages.modifier", { "livraison.frais_fixes_millimes": 7000 }, { "livraison.frais_fixes_millimes": 9500 })).toEqual(["Tarif de livraison : 7,000 TND → 9,500 TND"]);
    expect(dit("reglages.zone", null, { nom: "Sud", frais: 8000 }, "Sud")).toEqual(["Zone « Sud » créée, 8,000 TND"]);
    expect(dit("reglages.modifier", null, null)).toEqual([]);
  });
  test("au-delà de cinq changements, le reste se compte", () => {
    const cles = ["catalogue.favoris", "vitrine.partage", "vitrine.statistiques", "catalogue.precommandes", "catalogue.ajout_carte", "catalogue.marque_carte", "catalogue.achetes_ensemble"];
    const tous = (v: boolean) => Object.fromEntries(cles.map((c) => [c, v]));
    const d = dit("reglages.modifier", tous(false), tous(true));
    expect(d).toHaveLength(5);
    expect(d.at(-1)).toBe("et 3 autres changements");
    expect(changementsJournal({ action: "reglages.modifier", cible: null, avant: { "catalogue.favoris": false }, apres: { "catalogue.favoris": true } })).toEqual(["Favoris : non → oui"]);
  });
  test("detailComplet : ce qui a changé ; sinon, ce que la ligne désigne", () => {
    expect(detailComplet({ action: "boutique.formule", cible: "essentiel", avant: { formule: "pro" }, apres: { formule: "essentiel" } }, { formules })).toBe("Pro → Essentiel");
    expect(detailComplet({ action: "boutique.formule", cible: "essentiel" }, { formules })).toBe("Essentiel");
    expect(detailComplet({ action: "domaine.ajouter", cible: "maymar.tn" })).toBe("maymar.tn");
  });
});

describe("les devis et les règlements au journal", () => {
  const n = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");
  const dit = (l: Parameters<typeof changementsJournal>[0]) => n(changementsJournal(l).join(" · "));
  test("un devis envoyé dit son vrai total, transport compris (N038)", () => {
    expect(dit({ action: "devis.envoyer", cible: "DEV-00001", apres: { articles: 3_330_000, frais: 60_000, total: 3_390_000 } })).toBe("DEV-00001 · 3 390,000 TND, dont 60,000 de livraison");
    expect(dit({ action: "devis.envoyer", cible: null, apres: { articles: 1000, frais: 0, total: 1000 } })).toBe("1,000 TND");
  });
  test("une facture envoyée dit laquelle et à qui ; avant ce jour, son numéro seul", () => {
    expect(dit({ action: "facture.envoyee", cible: "FA-2026-0007", avant: null, apres: { a: "w•••@ailleurs.tn" } })).toBe("FA-2026-0007 · à w•••@ailleurs.tn");
    expect(dit({ action: "facture.envoyee", cible: null, apres: { a: "w•••@ailleurs.tn" } })).toBe("à w•••@ailleurs.tn");
    expect(detailComplet({ action: "facture.envoyee", cible: "FA-2026-0007", avant: null, apres: null })).toBe("FA-2026-0007");
  });
  test("un règlement noté, puis annulé : combien, comment, sa référence", () => {
    expect(dit({ action: "reglement.noter", cible: "KHE-1", apres: { montant: 50_000, moyen: "cheque", reference: "0012" } })).toBe("KHE-1 · 50,000 TND par chèque (0012)");
    expect(dit({ action: "reglement.annuler", cible: "KHE-1", avant: { montant: 50_000, moyen: "virement" }, apres: { motif: "impaye" } })).toBe("KHE-1 · 50,000 TND par virement");
    expect(dit({ action: "reglement.noter", cible: "KHE-1", apres: null })).toBe("");
    // Payée avant la remise, puis rendue (…_il_a_deja_paye).
    expect(dit({ action: "reglement.deja_paye", cible: "DAR-12", apres: { montant: 40_000, moyen: "carte", reference: "0412" } })).toBe("DAR-12 · 40,000 TND par carte (0412)");
    expect(dit({ action: "reglement.rendre", cible: "DAR-12", apres: { montant: 40_000, moyen: "especes" } })).toBe("DAR-12 · 40,000 TND en espèces");
  });
  test("les conditions d'un client, avant et après", () => {
    expect(dit({ action: "clients.conditions", cible: "x", avant: { moyen: null, delai: null }, apres: { moyen: "cheque", delai: 30 } })).toBe("à la livraison → par chèque, 30 jours après la livraison");
  });
  test("le siège d'une société, avant et après : ses factures en dépendent (R1)", () => {
    const siege = { ligne1: "Zone industrielle", ville: "Gabès", code_postal: "6000" };
    expect(dit({ action: "clients.siege", cible: "x", avant: null, apres: siege })).toBe("aucun → Zone industrielle, Gabès");
    expect(dit({ action: "clients.siege", cible: "x", avant: siege, apres: null })).toBe("Zone industrielle, Gabès → aucun");
  });
});
