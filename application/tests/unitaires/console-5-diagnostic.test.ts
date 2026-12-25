import { describe, expect, test } from "bun:test";
import { constats, type Constat, type DonneesDiagnostic } from "@/lib/console/diagnostic";
import type { Releve } from "@/lib/console/surveillance";
import { MOT_OUVERTURE } from "@/lib/maintenance";

/* Le diagnostic d'une boutique : chaque point dit ce qu'il a vu, son niveau
   (bloque, à regarder, pour info, bon), quoi faire, et le lien du geste.
   Les dates s'écrivent à l'heure de Tunis. */

const MAINTENANT = Date.parse("2026-10-20T10:00:00Z");
const ESP = " ";

function donnees(p: Partial<DonneesDiagnostic> = {}): DonneesDiagnostic {
  return {
    boutique: { id: "b1", slug: "maymar", nom: "Maymar", statut: "active", demonstration: false, suspension_motif: null },
    domaine: { hote: "maymar.tn", type: "personnalise", statut: "actif", verifie_le: "2026-10-05T13:02:00Z", erreur: null },
    domaines: 2,
    maintenance: null,
    maintenance_plateforme: false,
    conditions: { publiee: 2, acceptee: 2 },
    erreurs_24h: 0,
    derniere_erreur: null,
    pannes: 0,
    surveillance: null,
    courriels: { dus: 0, retentes: 0, refuses_7j: 0, sans_adresse_7j: 0, derniere_erreur: null, destinataires: 2, domaine_envoi: null },
    skanfact: { etat: null, dus: 0, refuses: 0 },
    catalogue: { publies: 12, en_stock: 10 },
    livraison: { zones: 3, site_vitrine: false },
    paiement: { module: false, actif: false, compte: false },
    commandes: { derniere: "2026-10-18T09:00:00Z", sept_jours: 5 },
    le: "2026-10-20T10:00:00Z",
    ...p,
  };
}

const essai = (p: Partial<Releve> = {}): Releve => ({ genre: "page", boutique_id: "b1", cible: "maymar.tn", ok: true, lent: false, duree_ms: 320, statut_http: 200, ...p });
const point = (liste: Constat[], cle: string) => liste.find((c) => c.cle === cle);

describe("constats — une boutique où tout va bien", () => {
  const liste = constats(donnees(), essai(), MAINTENANT);

  test("chaque point est bon ou pour info, aucun ne bloque", () => {
    expect(liste.every((c) => c.niveau === "ok" || c.niveau === "neutre")).toBe(true);
  });

  test("le paiement (pour info) passe devant les points bons, qui suivent l'ordre du diagnostic", () => {
    expect(liste.map((c) => c.cle)).toEqual(["paiement", "vitrine", "certificat", "statut", "erreurs", "courriels", "catalogue", "livraison", "commandes"]);
  });

  test("la vitrine répond : son statut HTTP et sa durée", () => {
    expect(point(liste, "vitrine")).toEqual({ cle: "vitrine", titre: "Sa vitrine", niveau: "ok", vu: "maymar.tn répond 200 en 320 ms." });
  });

  test("le certificat est valable, vérifié le 05/10/2026 à 14:02 (heure de Tunis)", () => {
    expect(point(liste, "certificat")!.vu).toBe("maymar.tn : valable, vérifié le 05/10/2026 14:02.");
  });

  test("le statut, les erreurs, les e-mails, le catalogue, la livraison et les commandes, en clair", () => {
    expect(point(liste, "statut")!.vu).toBe("Ouverte.");
    expect(point(liste, "erreurs")!.vu).toBe("Aucune erreur ces 24 heures.");
    expect(point(liste, "courriels")!.vu).toBe("Rien de coincé.");
    expect(point(liste, "catalogue")!.vu).toBe("12 produits publiés, 10 en stock.");
    expect(point(liste, "livraison")!.vu).toBe("3 zones actives.");
    expect(point(liste, "commandes")!.vu).toBe("5 commandes ces 7 jours ; la dernière le 18/10/2026 10:00.");
    expect(point(liste, "paiement")).toEqual({ cle: "paiement", titre: "Son paiement", niveau: "neutre", vu: "À la livraison." });
  });

  test("aucun point bon ne propose de geste", () => {
    for (const c of liste.filter((x) => x.niveau === "ok")) {
      expect(c.faire).toBeUndefined();
      expect(c.lien).toBeUndefined();
    }
  });
});

describe("constats — la vitrine", () => {
  test("en maintenance : personne n'achète (bloque), avec le message et la date, et le lien du dépannage de sa fiche", () => {
    const c = point(constats(donnees({ maintenance: { depuis: "2026-10-19T22:30:00Z", message: "Inventaire" } }), essai(), MAINTENANT), "vitrine")!;
    expect(c.niveau).toBe("panne");
    expect(c.vu).toBe("En maintenance depuis le 19/10/2026 23:30 (« Inventaire ») : ses clients voient la page d'attente.");
    expect(c.lien).toEqual({ href: "/boutiques/maymar#t-depannage", libelle: "Dépannage" });
  });

  test("en maintenance sans message : pas de parenthèses vides", () => {
    const c = point(constats(donnees({ maintenance: { depuis: "2026-10-19T22:30:00Z", message: null } }), essai(), MAINTENANT), "vitrine")!;
    expect(c.vu).toBe("En maintenance depuis le 19/10/2026 23:30 : ses clients voient la page d'attente.");
  });

  test("en préparation : pas encore ouverte, pour info, même si son adresse répond 404", () => {
    const boutique = { ...donnees().boutique, statut: "en_preparation" };
    const c = point(constats(donnees({ boutique }), essai({ ok: false, statut_http: 404 }), MAINTENANT), "vitrine")!;
    expect(c).toEqual({ cle: "vitrine", titre: "Sa vitrine", niveau: "neutre", vu: "Pas encore ouverte : personne ne la voit, c'est normal pendant sa mise en place." });
    expect(point(constats(donnees({ boutique, domaine: null }), null, MAINTENANT), "vitrine")).toMatchObject({ niveau: "neutre", lien: { libelle: "Domaines" } });
  });

  test("ouverte pour son équipe : une ouverture à venir, pas une panne à lever", () => {
    const d = donnees({ maintenance: { depuis: "2026-10-19T22:30:00Z", message: MOT_OUVERTURE } });
    const l = constats(d, essai(), MAINTENANT);
    expect(point(l, "vitrine")).toMatchObject({ niveau: "neutre", vu: "Ouverte pour son équipe seulement depuis le 19/10/2026 23:30 : ses visiteurs voient « Ouverture prochaine ».",
      faire: "Le jour venu, « Ouvrir au public », en haut de sa fiche.", lien: { href: "/boutiques/maymar", libelle: "Sa fiche" } });
    expect(point(l, "statut")!.vu).toBe("Ouverte pour son équipe seulement.");
    expect(point(constats({ ...d, maintenance_plateforme: true }, essai(), MAINTENANT), "vitrine")!.niveau).toBe("panne");
  });

  test("toute la plateforme en maintenance : le lien mène au dépannage de l'État technique", () => {
    const c = point(constats(donnees({ maintenance_plateforme: true }), essai(), MAINTENANT), "vitrine")!;
    expect(c.vu).toBe("Toute la plateforme est en maintenance : ses clients voient la page d'attente.");
    expect(c.lien!.href).toBe("/etat#t-depannage");
  });

  test("sans adresse : la vitrine n'est servie nulle part (bloque), et rien n'est dit du certificat", () => {
    const l = constats(donnees({ domaine: null }), null, MAINTENANT);
    expect(point(l, "vitrine")).toMatchObject({ niveau: "panne", vu: "Aucune adresse : la vitrine n'est servie nulle part.", lien: { href: "/boutiques/maymar#t-domaines" } });
    expect(point(l, "certificat")).toBeUndefined();
  });

  test("une adresse qu'on n'a pas pu essayer (locale) : pour info", () => {
    const c = point(constats(donnees({ domaine: { hote: "maymar.localhost", type: "local", statut: "actif", verifie_le: null, erreur: null } }), null, MAINTENANT), "vitrine")!;
    expect(c).toEqual({ cle: "vitrine", titre: "Sa vitrine", niveau: "neutre", vu: "maymar.localhost : une adresse locale, que ce poste ne peut pas ouvrir." });
  });

  test("une adresse locale n'a pas de certificat à juger", () => {
    const l = constats(donnees({ domaine: { hote: "maymar.localhost", type: "local", statut: "erreur", verifie_le: null, erreur: "x" } }), null, MAINTENANT);
    expect(point(l, "certificat")).toBeUndefined();
  });

  test("la vitrine ne répond pas : bloque, avec la raison relevée et le lien vers ses erreurs", () => {
    const c = point(constats(donnees(), essai({ ok: false, detail: "Connexion refusée" }), MAINTENANT), "vitrine")!;
    expect(c.niveau).toBe("panne");
    expect(c.vu).toBe("maymar.tn : Connexion refusée.");
    expect(c.lien).toEqual({ href: "/etat?erreurs=maymar#t-erreurs", libelle: "Ses erreurs" });
  });

  test("sans raison relevée : « ne répond pas »", () => {
    expect(point(constats(donnees(), essai({ ok: false, detail: null }), MAINTENANT), "vitrine")!.vu).toBe("maymar.tn : ne répond pas.");
  });

  test("lente : à regarder, avec un conseil ; la durée s'écrit à la française", () => {
    const c = point(constats(donnees(), essai({ lent: true, duree_ms: 4200, statut_http: 200 }), MAINTENANT), "vitrine")!;
    expect(c.niveau).toBe("attention");
    expect(c.vu).toBe(`maymar.tn répond 200 en 4${ESP}200 ms : lente.`);
    expect(c.faire).toContain("lenteur passagère");
  });

  test("sans statut HTTP ni durée relevés : « répond en 0 ms »", () => {
    expect(point(constats(donnees(), essai({ statut_http: undefined, duree_ms: undefined }), MAINTENANT), "vitrine")!.vu).toBe("maymar.tn répond en 0 ms.");
  });
});

describe("constats — le certificat", () => {
  const avec = (statut: string, erreur: string | null = null, verifie_le: string | null = null, ok = false) =>
    point(constats(donnees({ domaine: { hote: "maymar.tn", type: "personnalise", statut, verifie_le, erreur } }), essai({ ok }), MAINTENANT), "certificat")!;

  test("en erreur au dernier passage, mais la vitrine vient de s'ouvrir : à revérifier, rien ne bloque", () => {
    expect(avec("erreur", "Certificat expiré", null, true)).toMatchObject({ niveau: "attention", lien: { libelle: "Vérifier" } });
  });

  test("en erreur : bloque, avec l'erreur relevée", () => {
    expect(avec("erreur", "Certificat expiré")).toMatchObject({ niveau: "panne", vu: "maymar.tn : Certificat expiré.", lien: { href: "/boutiques/maymar#t-domaines", libelle: "Domaines" } });
  });
  test("en erreur sans détail : « le certificat n'est pas valable »", () => {
    expect(avec("erreur").vu).toBe("maymar.tn : le certificat n'est pas valable.");
  });
  test("jamais vérifié : à regarder, avec le lien pour lancer la vérification", () => {
    expect(avec("en_attente")).toMatchObject({ niveau: "attention", vu: "maymar.tn : jamais vérifié.", lien: { href: "/etat#t-domaines", libelle: "Vérifier" } });
  });
  test("valable sans date de vérification : rien n'est inventé", () => {
    expect(avec("actif").vu).toBe("maymar.tn : valable.");
  });
});

describe("constats — le statut et les conditions de service", () => {
  test("suspendue : bloque, la vitrine n'est plus servie, et l'on renvoie à sa fiche", () => {
    const c = point(constats(donnees({ boutique: { ...donnees().boutique, statut: "suspendue" } }), essai(), MAINTENANT), "statut")!;
    expect(c).toMatchObject({ niveau: "panne", vu: "Suspendue : sa vitrine n'est plus servie.", lien: { href: "/boutiques/maymar", libelle: "Sa fiche" } });
  });

  test("une boutique en préparation est dite « En préparation » (son libellé, pas le code brut), et l'on propose de l'ouvrir, pas de la rouvrir", () => {
    const c = point(constats(donnees({ boutique: { ...donnees().boutique, statut: "en_preparation" } }), essai(), MAINTENANT), "statut")!;
    expect(c).toMatchObject({ niveau: "neutre", vu: "En préparation : sa vitrine n'est pas servie.",
      faire: "L'ouvrir depuis l'en-tête de sa fiche, une fois sa mise en place faite.", lien: { href: "/boutiques/maymar", libelle: "Sa fiche" } });
  });

  test("une boutique fermée est dite « Fermée », avec son accent", () => {
    const c = point(constats(donnees({ boutique: { ...donnees().boutique, statut: "fermee" } }), essai(), MAINTENANT), "statut")!;
    expect(c).toMatchObject({ niveau: "panne", vu: "Fermée : sa vitrine n'est pas servie.", faire: "La rouvrir depuis l'en-tête de sa fiche, si le motif est levé." });
  });

  test("une boutique fermée ne « traite plus » rien : ce qu'il lui reste à finir (alpha, console N102)", () => {
    const vieux = new Date(MAINTENANT - 9 * 86_400_000).toISOString();
    const avec = (commandes: object) => point(constats(donnees({ boutique: { ...donnees().boutique, statut: "fermee" }, commandes: { ...donnees().commandes, ...commandes } }), essai(), MAINTENANT), "commandes")!;
    expect(avec({ a_confirmer: 2, attente_depuis: vieux, dernier_geste: null })).toMatchObject({ niveau: "attention", vu: "Fermée, avec 2 commandes à confirmer." });
    expect(avec({ a_confirmer: 0, attente_depuis: null, a_preparer: 0 }).vu).not.toContain("ne les traite plus");
  });

  test("une démonstration ouverte le dit", () => {
    expect(point(constats(donnees({ boutique: { ...donnees().boutique, demonstration: true } }), essai(), MAINTENANT), "statut")!.vu).toBe("Ouverte (boutique de démonstration).");
  });

  test("une version publiée pas encore acceptée : à regarder", () => {
    const c = point(constats(donnees({ conditions: { publiee: 3, acceptee: null } }), essai(), MAINTENANT), "conditions")!;
    expect(c).toMatchObject({ niveau: "attention", vu: "La version 3 n'est pas encore acceptée.", lien: { href: "/conditions" } });
  });

  test("une ancienne version acceptée, la nouvelle attend", () => {
    expect(point(constats(donnees({ conditions: { publiee: 3, acceptee: 2 } }), essai(), MAINTENANT), "conditions")!.vu).toBe("Acceptées en version 2 ; la version 3 attend.");
  });

  test("aucune condition publiée, ou la dernière acceptée : rien à dire", () => {
    expect(point(constats(donnees({ conditions: { publiee: null, acceptee: null } }), essai(), MAINTENANT), "conditions")).toBeUndefined();
    expect(point(constats(donnees({ conditions: { publiee: 3, acceptee: 3 } }), essai(), MAINTENANT), "conditions")).toBeUndefined();
  });
});

describe("constats — erreurs et pannes", () => {
  test("une panne ouverte (singulier), deux pannes ouvertes (pluriel)", () => {
    expect(point(constats(donnees({ pannes: 1 }), essai(), MAINTENANT), "pannes")!.vu).toBe("1 panne ouverte par la surveillance.");
    expect(point(constats(donnees({ pannes: 2 }), essai(), MAINTENANT), "pannes")).toMatchObject({ niveau: "attention", vu: "2 pannes ouvertes par la surveillance.", lien: { href: "/etat#t-alertes" } });
    // Seule la vitrine qui ne répond plus empêche d'acheter ; elle vient de répondre : plus personne n'est bloqué.
    const vitrine = (ok: boolean) => point(constats(donnees({ pannes: 2, pannes_vitrine: 1 }), essai({ ok }), MAINTENANT), "pannes")!.niveau;
    expect([vitrine(false), vitrine(true)]).toEqual(["panne", "attention"]);
  });

  test("des erreurs ces 24 heures : à regarder, avec la dernière et sa surface", () => {
    const c = point(constats(donnees({ erreurs_24h: 1234, derniere_erreur: { message: "Catalogue illisible", surface: "vitrine", le: "2026-10-20T09:00:00Z" } }), essai(), MAINTENANT), "erreurs")!;
    expect(c.niveau).toBe("attention");
    expect(c.vu).toBe(`1${ESP}234 fois ces 24 heures ; la dernière : « Catalogue illisible » (vitrine).`);
    expect(c.lien!.href).toBe("/etat?erreurs=maymar#t-erreurs");
  });

  test("une seule erreur, sans détail : « 1 fois ces 24 heures. »", () => {
    expect(point(constats(donnees({ erreurs_24h: 1 }), essai(), MAINTENANT), "erreurs")!.vu).toBe("1 fois ces 24 heures.");
  });
});

describe("constats — les e-mails", () => {
  const courriels = (p: Partial<DonneesDiagnostic["courriels"]>) => ({ ...donnees().courriels, ...p });

  test("personne dans l'équipe : la vente marche, personne ne la voit (à regarder), avec le lien de l'équipe", () => {
    const c = point(constats(donnees({ courriels: courriels({ destinataires: 0 }) }), essai(), MAINTENANT), "equipe")!;
    expect(c).toMatchObject({ niveau: "attention", titre: "Son équipe", lien: { href: "/boutiques/maymar/equipe", libelle: "Équipe" } });
  });

  test("des e-mails retentés et abandonnés : à regarder, les deux comptés, la dernière erreur citée", () => {
    const c = point(constats(donnees({ courriels: courriels({ retentes: 2, refuses_7j: 1, derniere_erreur: "adresse refusée" }) }), essai(), MAINTENANT), "courriels")!;
    expect(c.niveau).toBe("attention");
    expect(c.vu).toBe("2 e-mails retentés, 1 abandonné sur 7 jours — « adresse refusée ».");
    expect(c.lien).toEqual({ href: "/boutiques/maymar#t-depannage", libelle: "Relancer" });
  });

  test("un seul e-mail retenté, sans erreur notée", () => {
    expect(point(constats(donnees({ courriels: courriels({ retentes: 1 }) }), essai(), MAINTENANT), "courriels")!.vu).toBe("1 e-mail retenté.");
  });

  test("seulement des abandons, au pluriel", () => {
    expect(point(constats(donnees({ courriels: courriels({ refuses_7j: 3 }) }), essai(), MAINTENANT), "courriels")!.vu).toBe("3 abandonnés sur 7 jours.");
  });

  test("des e-mails en route, rien de coincé : bon", () => {
    expect(point(constats(donnees({ courriels: courriels({ dus: 1 }) }), essai(), MAINTENANT), "courriels")).toMatchObject({ niveau: "ok", vu: "1 e-mail en route, rien de coincé." });
    expect(point(constats(donnees({ courriels: courriels({ dus: 4 }) }), essai(), MAINTENANT), "courriels")!.vu).toBe("4 e-mails en route, rien de coincé.");
  });

  test("un domaine d'envoi pas encore vérifié : à regarder ; vérifié : rien à dire", () => {
    const pas = constats(donnees({ courriels: courriels({ domaine_envoi: { domaine: "maymar.tn", statut: "en_attente", actif: true } }) }), essai(), MAINTENANT);
    expect(point(pas, "domaine_envoi")).toMatchObject({ niveau: "attention", lien: { href: "/boutiques/maymar/courriels", libelle: "E-mails" } });
    expect(point(pas, "domaine_envoi")!.vu).toStartWith("maymar.tn : pas encore vérifié chez le fournisseur");
    const ok = constats(donnees({ courriels: courriels({ domaine_envoi: { domaine: "maymar.tn", statut: "verifie", actif: true } }) }), essai(), MAINTENANT);
    expect(point(ok, "domaine_envoi")).toBeUndefined();
  });
});

describe("constats — SkanFact", () => {
  test("connecté mais des envois refusés : à regarder, comptés au pluriel", () => {
    const c = point(constats(donnees({ skanfact: { etat: "connectee", dus: 0, refuses: 2 } }), essai(), MAINTENANT), "skanfact")!;
    expect(c).toMatchObject({ niveau: "attention", vu: "2 envois refusés par SkanFact.", lien: { href: "/boutiques/maymar#t-depannage" } });
  });
  test("un seul envoi refusé, au singulier", () => {
    expect(point(constats(donnees({ skanfact: { etat: "connectee", dus: 0, refuses: 1 } }), essai(), MAINTENANT), "skanfact")!.vu).toBe("1 envoi refusé par SkanFact.");
  });
  test("coupé : les factures ne partent plus, sans lien (le geste est chez le commerçant)", () => {
    const c = point(constats(donnees({ skanfact: { etat: "coupee", dus: 3, refuses: 0 } }), essai(), MAINTENANT), "skanfact")!;
    expect(c.vu).toBe("SkanFact est coupé : ses factures ne partent plus.");
    expect(c.lien).toBeUndefined();
  });
  test("connecté sans refus, ou jamais connecté : rien à dire", () => {
    expect(point(constats(donnees({ skanfact: { etat: "connectee", dus: 5, refuses: 0 } }), essai(), MAINTENANT), "skanfact")).toBeUndefined();
    expect(point(constats(donnees(), essai(), MAINTENANT), "skanfact")).toBeUndefined();
  });
});

describe("constats — catalogue, livraison, paiement", () => {
  test("rien de publié : la vitrine est vide (bloque), lien vers l'import", () => {
    expect(point(constats(donnees({ catalogue: { publies: 0, en_stock: 0 } }), essai(), MAINTENANT), "catalogue")).toMatchObject({
      niveau: "panne", vu: "Rien de publié : la vitrine est vide.", lien: { href: "/boutiques/maymar/import", libelle: "Catalogue" },
    });
  });

  test("des produits publiés mais aucun en stock : personne ne peut commander (bloque)", () => {
    expect(point(constats(donnees({ catalogue: { publies: 1, en_stock: 0 } }), essai(), MAINTENANT), "catalogue")!.vu).toBe("1 produit publié, aucun en stock : personne ne peut commander.");
  });

  test("un site vitrine sans stock n'est pas en panne : il ne vend pas en ligne", () => {
    const l = constats(donnees({ catalogue: { publies: 1500, en_stock: 0 }, livraison: { zones: 0, site_vitrine: true } }), essai(), MAINTENANT);
    expect(point(l, "catalogue")).toMatchObject({ niveau: "ok", vu: `1${ESP}500 produits publiés, 0 en stock.` });
    expect(point(l, "livraison")).toEqual({ cle: "livraison", titre: "Sa livraison", niveau: "neutre", vu: "Site vitrine : pas de commande en ligne, donc pas de livraison." });
  });

  test("la livraison n'arrête jamais une commande : tarif unique, offerte, ou hors de toute zone", () => {
    const l = (livraison: Partial<DonneesDiagnostic["livraison"]>) => {
      const c = point(constats(donnees({ livraison: { zones: 0, site_vitrine: false, ...livraison } }), essai(), MAINTENANT), "livraison")!;
      return [c.niveau, c.vu];
    };
    expect(l({ mode: "fixe", tarif: 7000 })).toEqual(["ok", "Même tarif partout : 7,000 TND."]);
    expect(l({ mode: "fixe", tarif: 0 })).toEqual(["ok", "Offerte partout."]);
    expect(l({ mode: "zone", tarif: 7000 })).toEqual(["attention", "Réglée par zone, sans aucune zone active : tout le monde paie 7,000 TND."]);
    expect(l({ mode: "zone", tarif: 0 })[1]).toContain("la livraison offerte");
    expect(l({ mode: "zone", zones: 2, tarif: 7000, hors_zone: 3 })).toEqual(["ok", "2 zones actives ; 3 gouvernorats hors zone paient 7,000 TND."]);
    expect(l({})[1]).toContain("le tarif unique");
  });

  test("épuisé, mais un arrivage est annoncé : on commande d'avance, rien ne bloque", () => {
    const c = (precommande: number) => point(constats(donnees({ catalogue: { publies: 4, en_stock: 0, precommande } }), essai(), MAINTENANT), "catalogue")!;
    expect(c(2)).toMatchObject({ niveau: "attention", vu: "4 produits publiés, aucun en stock ; 2 se commandent d'avance (arrivage annoncé)." });
    expect(c(1).vu).toContain("1 se commande d'avance");
    expect(c(0).niveau).toBe("panne");
  });

  test("aucun moyen de payer : personne ne peut commander (bloque) ; par carte seulement ; Konnect en essai", () => {
    const c = (paiement: Partial<DonneesDiagnostic["paiement"]>) => point(constats(donnees({ paiement: { module: false, actif: false, compte: false, ...paiement } }), essai(), MAINTENANT), "paiement")!;
    expect(c({ livraison: false })).toMatchObject({ niveau: "panne", vu: "Paiement à la livraison coupé, et pas de paiement par carte : personne ne peut commander." });
    expect(c({ livraison: false, module: true, actif: true }).vu).toContain("Konnect allumé sans compte branché");
    expect(c({ livraison: false, module: true, actif: true, compte: true })).toMatchObject({ niveau: "neutre", vu: "Par carte seulement (Konnect)." });
    expect(c({ module: true, actif: true, compte: true, mode: "essai" })).toMatchObject({ niveau: "attention" });
    expect(point(constats(donnees({ livraison: { zones: 0, site_vitrine: true } }), essai(), MAINTENANT), "paiement")).toBeUndefined();
  });

  test("des commandes laissées là depuis trois jours : à regarder, et qui appeler", () => {
    const c = point(constats(donnees({ commandes: { derniere: "2026-10-18T09:00:00Z", sept_jours: 5, a_confirmer: 5, attente_depuis: "2026-10-15T08:00:00Z", dernier_geste: "2026-10-01T08:00:00Z" } }), essai(), MAINTENANT), "commandes")!;
    expect(c).toMatchObject({ niveau: "attention", vu: "Elle ne les traite plus : 5 commandes à confirmer depuis 5 jours. Dernier geste de son équipe le 1er octobre.", lien: { href: "/boutiques/maymar#client" } });
  });

  test("et pourquoi : personne ne s'est connecté, rien ne prévient, aucun numéro (console N071)", () => {
    const equipe = { vu_le: null, prevenue: false, numero: false };
    const commandes = { derniere: "2026-10-18T09:00:00Z", sept_jours: 5, a_confirmer: 5, attente_depuis: "2026-10-15T08:00:00Z", dernier_geste: null, equipe };
    const lu = (x: object) => constats(donnees({ commandes: { ...commandes, ...x } }), essai(), MAINTENANT);
    const c = point(lu({}), "commandes")!;
    expect(c.vu).toEndWith("Son équipe n'a encore traité aucune commande. Personne ne s'est jamais connecté à son backoffice ; personne n'est prévenu quand une commande arrive (ni e-mail, ni téléphone) ; sa fiche n'a aucun numéro où l'appeler.");
    expect(c.faire).toStartWith("Noter son numéro");
    expect(point(lu({}), "prevenue")).toMatchObject({ niveau: "attention", vu: "Personne ne s'est jamais connecté à son backoffice ; personne n'est prévenu quand une commande arrive (ni e-mail, ni téléphone).", lien: { href: "/boutiques/maymar/equipe" } });
    // Elle se connecte, mais rien ne la prévient : dit, même sans arrêt. Tout y est : plus rien.
    expect(point(lu({ a_confirmer: 0, equipe: { ...equipe, vu_le: "2026-10-18T09:00:00Z" } }), "prevenue")!.vu).toStartWith("Personne n'est prévenu");
    expect(point(lu({ equipe: { vu_le: "2026-10-18T09:00:00Z", prevenue: true, numero: false } }), "prevenue")).toBeUndefined();
  });

  test("elle a travaillé ce matin : une commande oubliée n'est pas un arrêt (console N082)", () => {
    const c = point(constats(donnees({ commandes: { derniere: "2026-10-18T09:00:00Z", sept_jours: 5, a_confirmer: 1, attente_depuis: "2026-10-15T08:00:00Z", dernier_geste: new Date(new Date(MAINTENANT).getTime() - 3_600_000).toISOString() } }), essai(), MAINTENANT), "commandes")!;
    expect(c.niveau).toBe("ok");
  });

  test("une seule zone active, au singulier", () => {
    expect(point(constats(donnees({ livraison: { zones: 1, site_vitrine: false } }), essai(), MAINTENANT), "livraison")!.vu).toBe("1 zone active.");
  });

  test("Konnect allumé sans compte branché : à regarder", () => {
    const c = point(constats(donnees({ paiement: { module: true, actif: true, compte: false } }), essai(), MAINTENANT), "paiement")!;
    expect(c).toMatchObject({ titre: "Son paiement en ligne", niveau: "attention" });
  });

  test("Konnect allumé et branché : à la livraison, et par carte", () => {
    expect(point(constats(donnees({ paiement: { module: true, actif: true, compte: true } }), essai(), MAINTENANT), "paiement")!.vu).toBe("À la livraison, et par carte (Konnect).");
  });

  test("le module sans le réglage allumé : à la livraison seulement", () => {
    expect(point(constats(donnees({ paiement: { module: true, actif: false, compte: false } }), essai(), MAINTENANT), "paiement")!.vu).toBe("À la livraison.");
  });
});

describe("constats — les commandes", () => {
  test("aucune commande encore : pour info", () => {
    expect(point(constats(donnees({ commandes: { derniere: null, sept_jours: 0 } }), essai(), MAINTENANT), "commandes")).toEqual({
      cle: "commandes", titre: "Ses commandes", niveau: "neutre", vu: "Aucune commande encore.",
    });
  });

  test("14 jours sans commande : encore bon ; 15 jours : à regarder, appeler le commerçant", () => {
    const quatorze = new Date(MAINTENANT - 14 * 86_400_000).toISOString();
    const quinze = new Date(MAINTENANT - 15 * 86_400_000).toISOString();
    expect(point(constats(donnees({ commandes: { derniere: quatorze, sept_jours: 0 } }), essai(), MAINTENANT), "commandes")!.niveau).toBe("ok");
    const c = point(constats(donnees({ commandes: { derniere: quinze, sept_jours: 0 } }), essai(), MAINTENANT), "commandes")!;
    expect(c.niveau).toBe("attention");
    expect(c.vu).toBe("0 commande ces 7 jours ; la dernière le 05/10/2026 11:00.");
    expect(c.faire).toContain("appeler le commerçant");
  });

  test("une démonstration silencieuse n'inquiète personne", () => {
    const c = point(constats(donnees({ boutique: { ...donnees().boutique, demonstration: true }, commandes: { derniere: "2026-01-01T00:00:00Z", sept_jours: 0 } }), essai(), MAINTENANT), "commandes")!;
    expect(c.niveau).toBe("ok");
    expect(c.faire).toBeUndefined();
  });

  test("une seule commande sur 7 jours, au singulier", () => {
    expect(point(constats(donnees({ commandes: { derniere: "2026-10-19T08:00:00Z", sept_jours: 1 } }), essai(), MAINTENANT), "commandes")!.vu).toStartWith("1 commande ces 7 jours");
  });
});

describe("constats — l'ordre : ce qui bloque d'abord, puis ce qui est à regarder", () => {
  test("bloque, puis à regarder, puis pour info, puis bon ; à niveau égal, l'ordre du diagnostic", () => {
    const l = constats(donnees({
      pannes: 1, erreurs_24h: 2, catalogue: { publies: 0, en_stock: 0 }, commandes: { derniere: null, sept_jours: 0 },
      conditions: { publiee: 2, acceptee: 1 },
      paiement: { module: false, actif: false, compte: false, livraison: false },
    }), essai({ lent: true }), MAINTENANT);
    const rang = { panne: 0, attention: 1, neutre: 2, ok: 3 } as const;
    const niveaux = l.map((c) => rang[c.niveau]);
    expect(niveaux).toEqual([...niveaux].sort((a, b) => a - b));
    expect(l.filter((c) => c.niveau === "panne").map((c) => c.cle)).toEqual(["catalogue", "paiement"]);
    expect(l.filter((c) => c.niveau === "attention").map((c) => c.cle)).toEqual(["vitrine", "conditions", "pannes", "erreurs"]);
  });
});

describe("ses prix (alpha, console N111 : onze prix à −92 %, « Tout va bien »)", () => {
  const chute = { n: 11, total: 14, le: "2026-10-19T22:30:00Z", import: { id: "i-1", fichier: "prix.csv" }, commandes: 3 };
  const lu = (prix: DonneesDiagnostic["prix"], cle: string) => point(constats(donnees({ prix }), essai(), MAINTENANT), cle);
  test("beaucoup de prix qui s'effondrent, et l'import qui les a faits", () => {
    const c = lu({ chute, casses: null }, "prix")!;
    expect(c.niveau).toBe("attention");
    expect(c.vu).toContain("11 prix tombés de moitié ou plus depuis le");
    expect(c.vu.replace(/\s/g, " ")).toEndWith(", sur 14, par le fichier « prix.csv » ; 3 commandes déjà passées à ces prix.");
    expect(c.lien).toEqual({ href: "/boutiques/maymar/import/i-1", libelle: "Cet import" });
  });
  test("à la main : à demander au commerçant ; quelques prix revus ne disent rien", () => {
    const c = lu({ chute: { ...chute, import: null, commandes: 0 }, casses: null }, "prix")!;
    expect(c.vu).toEndWith(", sur 14.");
    expect(c.faire).toBe("Demander au commerçant si c'est voulu.");
    expect(lu({ chute: { ...chute, n: 2 }, casses: null }, "prix")).toBeUndefined();
    expect(lu({ chute: null, casses: null }, "prix")).toBeUndefined();
  });
  test("des commandes à un prix corrigé depuis", () => {
    const c = lu({ chute: null, casses: { n: 1, manque: 110_400, numeros: ["A-12"] } }, "prix_casses")!;
    expect(c.vu.replace(/\s/g, " ")).toBe("1 commande à un prix corrigé depuis (A-12) : il manque 110,400 TND.");
    expect(c.titre).toBe("Des commandes à un prix cassé");
    expect(lu({ chute: null, casses: { n: 1, manque: 0, trop: 30_000, numeros: ["A-12"] } }, "prix_casses")!.titre).toBe("Des commandes à un prix trop haut");
  });
});

test("suspendue puis rouverte : le silence se compte de la réouverture (alpha, console N118)", () => {
  const lu = (ouverte_le: string) => point(constats(donnees({ commandes: { derniere: "2026-09-20T10:00:00Z", sept_jours: 0, ouverte_le } }), essai(), MAINTENANT), "commandes")!.niveau;
  expect(lu(new Date(MAINTENANT - 3 * 86_400_000).toISOString())).toBe("ok");
  expect(lu("2026-09-01T10:00:00Z")).toBe("attention");
});
