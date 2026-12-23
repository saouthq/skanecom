import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { CadreBrut, Zone } from "@/lib/boutique";
import type { Categorie } from "@/lib/catalogue";

/* Le vrai client Supabase (créé sans réseau), dont `rpc` est remplacé le
   temps de ce fichier par un double. `cache()` de React ne garde rien hors
   d'un rendu serveur : chaque appel relit, ce que les tests veulent. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const { cadre, cadreDe, chargeCadre, descendance, marqueAffichee, paiementsDe, racinesGarnies } = await import("@/lib/boutique");

type Reponse = { data: unknown; error: { message: string } | null };
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
let repondRpc: (nom: string, args: Record<string, unknown>, rang: number) => Reponse = () => ({ data: null, error: null });
const porte = supabase.rpc;

beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(repondRpc(nom, args, rpcs.filter((r) => r.nom === nom).length));
  };
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = porte;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  repondRpc = () => ({ data: null, error: null });
});

/* ---- Une boutique de démonstration ------------------------------------------- */

const NBSP = " ";

function brut(reglages: Record<string, unknown> = {}, extra: Partial<CadreBrut> = {}, modules: string[] = []): CadreBrut {
  return {
    boutique: { id: "b1", slug: "maymar", nom: "Maymar", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: "maymar.tn", nb_produits: 12 },
    configuration: { reglages, modules },
    theme: null,
    categories: [],
    zones: [],
    tranches_poids: null,
    ...extra,
  };
}
const zone = (frais: number, min: number | null = null, max: number | null = null): Zone => ({ nom_fr: "Zone", nom_ar: null, frais_millimes: frais, delai_jours_min: min, delai_jours_max: max });
const rayon = (id: string, parent: string | null, nb: number): Categorie => ({ id, parent_id: parent, slug: `r-${id}`, nom_fr: id, nom_ar: null, nb_produits: nb });

/* ---- cadreDe : la livraison ---------------------------------------------------- */

describe("cadreDe — ce que le site annonce de la livraison (frais fixes)", () => {
  test("des frais fixes de 7 dinars s'annoncent « frais fixes de 7,000 TND »", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000 }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND.");
    expect(c.fraisMillimes).toBe(7000);
    expect(c.seuilGratuiteMillimes).toBeNull();
  });

  test("le mode fixe est celui par défaut", () => {
    expect(cadreDe(brut({ "livraison.frais_fixes_millimes": 8000 })).fraisMillimes).toBe(8000);
  });

  test("un seuil de gratuité s'ajoute à la phrase : « offerts dès 300,000 TND d'achat »", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000, "livraison.seuil_gratuite_millimes": 300_000 }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND, offerts dès 300,000 TND d'achat.");
    expect(c.seuilGratuiteMillimes).toBe(300_000);
  });

  test("les milliers d'un seuil sont séparés par une espace insécable : « 1 500,000 TND »", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7500, "livraison.seuil_gratuite_millimes": 1_500_000 }));
    expect(c.livraison.frais).toBe(`Toute la Tunisie — frais fixes de 7,500 TND, offerts dès 1${NBSP}500,000 TND d'achat.`);
  });

  test("un seuil nul ou négatif veut dire « jamais offerte »", () => {
    expect(cadreDe(brut({ "livraison.frais_fixes_millimes": 7000, "livraison.seuil_gratuite_millimes": 0 })).seuilGratuiteMillimes).toBeNull();
    expect(cadreDe(brut({ "livraison.frais_fixes_millimes": 7000, "livraison.seuil_gratuite_millimes": -5 })).seuilGratuiteMillimes).toBeNull();
  });

  test("un montant saisi en texte par la base est relu comme un nombre", () => {
    expect(cadreDe(brut({ "livraison.frais_fixes_millimes": "6500" })).livraison.frais).toBe("Toute la Tunisie — frais fixes de 6,500 TND.");
  });

  test("une livraison offerte partout (frais fixes à 0) s'annonce « livraison offerte », sans parler de région", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "fixe", "livraison.frais_fixes_millimes": 0 }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — livraison offerte.");
    expect(c.livraison.frais).not.toContain("région");
    expect(c.fraisMillimes).toBe(0);
  });

  test("offerte partout, un supplément au poids reste annoncé, dans la même phrase", () => {
    const tranches = [{ jusqu_a_grammes: null, supplement_millimes: 3000 }];
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 0 }, { tranches_poids: tranches }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — livraison offerte ; seuls les colis lourds paient un supplément selon leur poids.");
  });

  test("offerte partout avec un supplément au poids : le seuil, qui offre le supplément, reste dit", () => {
    const tranches = [{ jusqu_a_grammes: null, supplement_millimes: 3000 }];
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 0, "livraison.seuil_gratuite_millimes": 300_000 }, { tranches_poids: tranches }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — livraison offerte ; seuls les colis lourds paient un supplément selon leur poids, offert dès 300,000 TND d'achat.");
    expect(c.seuilGratuiteMillimes).toBe(300_000);
  });

  test("offerte partout sans supplément : un seuil de gratuité n'a plus d'effet, il n'est pas annoncé", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 0, "livraison.seuil_gratuite_millimes": 300_000 }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — livraison offerte.");
    expect(c.seuilGratuiteMillimes).toBeNull();
  });

  test("un tarif fixe ABSENT n'est pas un tarif à 0 : jamais « livraison offerte » (boutique en préparation, configuration non lue)", () => {
    const enPreparation = cadreDe({ ...brut({}, { zones: [zone(7000, 1, 3)] }), configuration: null });
    expect(enPreparation.livraison.frais).toBe("Les frais dépendent de votre région, calculés au moment de la commande.");
    expect(enPreparation.livraison.frais).not.toContain("offerte");
    expect(enPreparation.livraison.delai).toBe("Livré en 1 à 3 jours ouvrés");
    expect(cadreDe(brut({ "livraison.mode_frais": "fixe" })).livraison.frais).not.toContain("offerte");
  });
});

describe("cadreDe — ce que le site annonce de la livraison (tarif par zone)", () => {
  test("au tarif par zone, la fourchette réelle du moins cher au plus cher", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 7000 }, { zones: [zone(8000), zone(7000), zone(12_000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais de 7,000 TND à 12,000 TND selon votre région.");
    expect(c.fraisMillimes).toBeNull();
  });

  test("toutes les zones au même prix : un seul frais annoncé", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone" }, { zones: [zone(8000), zone(8000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 8,000 TND.");
  });

  test("une zone offerte : « offerte dans certaines régions, jusqu'à … ailleurs »", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone" }, { zones: [zone(0), zone(9000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — offerte dans certaines régions, jusqu'à 9,000 TND ailleurs.");
  });

  test("une zone offerte et un seuil : « et partout dès … d'achat »", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.seuil_gratuite_millimes": 200_000 }, { zones: [zone(0), zone(9000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — offerte dans certaines régions, jusqu'à 9,000 TND ailleurs, et partout dès 200,000 TND d'achat.");
  });

  test("une fourchette et un seuil : « offerts dès … d'achat »", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.seuil_gratuite_millimes": 200_000 }, { zones: [zone(6000), zone(9000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais de 6,000 TND à 9,000 TND selon votre région, offerts dès 200,000 TND d'achat.");
  });

  test("un gouvernorat hors de toute zone paie le tarif fixe : il entre dans la fourchette", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 11_000 }, { zones: [zone(7000)], hors_zone: true }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais de 7,000 TND à 11,000 TND selon votre région.");
  });

  test("sans gouvernorat hors zone, le tarif fixe n'entre pas dans la fourchette", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 11_000 }, { zones: [zone(7000)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND.");
  });

  test("aucune zone active : le tarif fixe vaut partout", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 7000 }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND.");
  });

  test("au tarif par zone, des zones toutes offertes s'annoncent « livraison offerte », sans parler de région", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone" }, { zones: [zone(0), zone(0)] }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — livraison offerte.");
    expect(c.livraison.frais).not.toContain("région");
    expect(c.fraisMillimes).toBeNull();
  });

  test("zones offertes, mais un gouvernorat hors zone au tarif fixe : la fourchette, pas « offerte partout »", () => {
    const c = cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 7000 }, { zones: [zone(0), zone(0)], hors_zone: true }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — offerte dans certaines régions, jusqu'à 7,000 TND ailleurs.");
  });

  test("au tarif par zone, sans zone active et un tarif fixe à 0 : offerte partout", () => {
    expect(cadreDe(brut({ "livraison.mode_frais": "zone", "livraison.frais_fixes_millimes": 0 })).livraison.frais).toBe("Toute la Tunisie — livraison offerte.");
  });

  test("au tarif par zone, un tarif fixe absent alors qu'il compte (hors zone, ou sans zone) : aucune gratuité inventée", () => {
    expect(cadreDe(brut({ "livraison.mode_frais": "zone" }, { zones: [zone(0), zone(0)], hors_zone: true })).livraison.frais)
      .toBe("Les frais dépendent de votre région, calculés au moment de la commande.");
    expect(cadreDe(brut({ "livraison.mode_frais": "zone" })).livraison.frais)
      .toBe("Les frais dépendent de votre région, calculés au moment de la commande.");
  });

  test("un tarif illisible n'invente aucun montant : la phrase générale", () => {
    expect(cadreDe(brut({ "livraison.frais_fixes_millimes": "abc" })).livraison.frais).toBe("Les frais dépendent de votre région, calculés au moment de la commande.");
  });

  test("un supplément au poids s'ajoute à la phrase des frais", () => {
    const tranches = [{ jusqu_a_grammes: 5000, supplement_millimes: 0 }, { jusqu_a_grammes: null, supplement_millimes: 3000 }];
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000 }, { tranches_poids: tranches }));
    expect(c.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND. Un supplément s'ajoute pour les colis lourds, selon leur poids.");
    expect(c.tranchesPoids).toEqual(tranches);
  });

  test("des tranches toutes à zéro ne sont pas un supplément : rien n'est annoncé", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000 }, { tranches_poids: [{ jusqu_a_grammes: null, supplement_millimes: 0 }] }));
    expect(c.tranchesPoids).toBeNull();
    expect(c.livraison.frais).not.toContain("supplément");
  });
});

describe("cadreDe — le délai annoncé, l'enveloppe réelle des zones", () => {
  test("du plus court au plus long : « Livré en 1 à 5 jours ouvrés »", () => {
    const c = cadreDe(brut({}, { zones: [zone(7000, 2, 3), zone(7000, 1, 5)] }));
    expect(c.livraison.delaiJours).toEqual({ min: 1, max: 5 });
    expect(c.livraison.delai).toBe("Livré en 1 à 5 jours ouvrés");
  });

  test("un seul jour s'accorde au singulier : « Livré en 1 jour ouvré »", () => {
    expect(cadreDe(brut({}, { zones: [zone(7000, 1, 1)] })).livraison.delai).toBe("Livré en 1 jour ouvré");
  });

  test("deux jours pile : « Livré en 2 jours ouvrés »", () => {
    expect(cadreDe(brut({}, { zones: [zone(7000, 2, 2)] })).livraison.delai).toBe("Livré en 2 jours ouvrés");
  });

  test("une zone sans délai : celui des autres ne vaut plus pour tout le pays (N034) ; aucune zone lisible, rien d'annoncé", () => {
    const c = cadreDe(brut({}, { zones: [zone(7000, null, null), { ...zone(7000, 2, 4), gouvernorats: ["Sousse", "Monastir", "Mahdia"] }] }));
    expect(c.livraison.delaiJours).toBeNull();
    expect(c.livraison.delai).toBe("Sousse, Monastir, Mahdia : livré en 2 à 4 jours ouvrés");
    expect(c.livraison.titre).toBe("Sousse, Monastir, Mahdia : livré en 2 à 4 jours ouvrés");
    const sans = cadreDe(brut({}, { zones: [zone(7000, null, null)] }));
    expect(sans.livraison.delai).toBeNull();
    expect(sans.livraison.delaiJours).toBeNull();
    expect(cadreDe(brut()).livraison.delai).toBeNull();
  });

  test("un gouvernorat hors zone : il faut le délai de « partout ailleurs » pour annoncer tout le pays", () => {
    const zones = [{ ...zone(7000, 1, 2), gouvernorats: ["Tunis"] }, { ...zone(8000, 2, 3), nom_fr: "Sahel", gouvernorats: ["Sousse"] }];
    const sans = cadreDe(brut({}, { zones, hors_zone: true }));
    expect(sans.horsZone).toBe(true);
    expect(sans.livraison.delai).toBeNull();
    // Deux délais connus, d'autres non : pas de phrase courte juste ; le bloc garde ses frais.
    expect(sans.livraison.titre).toBe("Livraison partout en Tunisie");
    const avec = cadreDe(brut({ "livraison.delai_ailleurs": "2-5" }, { zones, hors_zone: true }));
    expect(avec.livraison.delaiAilleurs).toEqual({ min: 2, max: 5 });
    expect(avec.livraison.delai).toBe("Livré en 1 à 5 jours ouvrés");
  });

  test("les fêtes fixes sautées d'origine, comptées si la boutique livre ces jours-là (livraison.jours_feries)", () => {
    expect(cadreDe(brut()).livraison.fermes).toEqual({ feries: true, fermetures: [] });
    expect(cadreDe(brut({ "livraison.jours_feries": false })).livraison.fermes.feries).toBe(false);
  });

  test("les jours que la boutique ajoute ferment la livraison, et eux seuls (livraison.jours_fermes)", () => {
    expect(cadreDe(brut({ "livraison.jours_fermes": "" })).livraison.fermes.fermetures).toEqual([]);
    expect(cadreDe(brut({ "livraison.jours_fermes": "2027-03-10/2027-03-11 Aïd el-Fitr" })).livraison.fermes.fermetures).toEqual([{ du: "2027-03-10", au: "2027-03-11", nom: "Aïd el-Fitr" }]);
  });

  test("l'échange demandé en ligne est éteint d'origine (commande.echange_client_jours)", () => {
    expect(cadreDe(brut()).echangeClientJours).toBe(0);
    expect(cadreDe(brut({ "commande.echange_client_jours": 7 })).echangeClientJours).toBe(7);
  });

  test("les échanges : le réglage écrit, sinon le texte de l'apparence ; vidé, rien n'est promis (N044)", () => {
    const theme = { textes: { politique_retour_fr: "Échange possible sous 14 jours" } };
    expect(cadreDe(brut({}, { theme })).echanges).toBe("Échange possible sous 14 jours.");
    expect(cadreDe(brut({ "legal.echanges": null }, { theme })).echanges).toBe("Échange possible sous 14 jours.");
    expect(cadreDe(brut({ "legal.echanges": " Sous 3 jours, non porté. " }, { theme })).echanges).toBe("Sous 3 jours, non porté.");
    expect(cadreDe(brut({ "legal.echanges": "" }, { theme })).echanges).toBeNull();
    expect(cadreDe(brut()).echanges).toBeNull();
  });

  test("le paiement à la livraison est actif par défaut, et peut être coupé", () => {
    expect(cadreDe(brut()).livraison.cod).toBe(true);
    expect(cadreDe(brut({ "paiement.cod_actif": false })).livraison.cod).toBe(false);
  });

  test("la confirmation par téléphone est celle par défaut ; « automatique » coupe le rappel", () => {
    expect(cadreDe(brut()).livraison.rappel).toBe(true);
    expect(cadreDe(brut({ "commande.mode_confirmation": "automatique" })).livraison.rappel).toBe(false);
  });

  test("un réglage à null retombe sur son défaut", () => {
    expect(cadreDe(brut({ "paiement.cod_actif": null, "commande.mode_confirmation": null })).livraison).toMatchObject({ cod: true, rappel: true });
  });
});

/* ---- cadreDe : les contacts, les réglages, les modules ------------------------ */

describe("cadreDe — les contacts de la boutique", () => {
  test("le WhatsApp ne garde que les chiffres : « +216 98 123 456 » → « 21698123456 »", () => {
    expect(cadreDe(brut({ "contact.whatsapp": "+216 98 123 456" })).whatsapp).toBe("21698123456");
  });

  test("un numéro de moins de huit chiffres n'est pas un WhatsApp", () => {
    expect(cadreDe(brut({ "contact.whatsapp": "98 123 45" })).whatsapp).toBeNull();
    expect(cadreDe(brut({ "contact.whatsapp": "" })).whatsapp).toBeNull();
    expect(cadreDe(brut()).whatsapp).toBeNull();
  });

  test("huit chiffres suffisent (un numéro tunisien sans indicatif)", () => {
    expect(cadreDe(brut({ "contact.whatsapp": "98123456" })).whatsapp).toBe("98123456");
  });

  test("le bouton WhatsApp flottant demande le réglage ET un numéro", () => {
    expect(cadreDe(brut({ "vitrine.whatsapp_flottant": true, "contact.whatsapp": "21698123456" })).whatsappFlottant).toBe(true);
    expect(cadreDe(brut({ "vitrine.whatsapp_flottant": true })).whatsappFlottant).toBe(false);
    expect(cadreDe(brut({ "contact.whatsapp": "21698123456" })).whatsappFlottant).toBe(false);
  });

  test("le téléphone, l'e-mail, les horaires, le transporteur et l'annonce sont relus sans espaces autour ; vides, null", () => {
    const c = cadreDe(brut({
      "contact.telephone": "  +216 71 000 000 ", "legal.email": " contact@maymar.tn ", "contact.horaires": " Du lundi au samedi, 9 h – 18 h ",
      "livraison.transporteur": " Aramex ", "vitrine.annonce": "  Soldes d'hiver  ", "catalogue.revendeur_officiel": " Revendeur officiel Delsey ",
    }));
    expect(c.telephone).toBe("+216 71 000 000");
    expect(c.email).toBe("contact@maymar.tn");
    expect(c.horaires).toBe("Du lundi au samedi, 9 h – 18 h");
    expect(c.transporteur).toBe("Aramex");
    expect(c.annonce).toBe("Soldes d'hiver");
    expect(c.revendeurOfficiel).toBe("Revendeur officiel Delsey");
    const vide = cadreDe(brut({ "contact.telephone": "   ", "legal.email": "" }));
    for (const v of [vide.telephone, vide.email, vide.horaires, vide.transporteur, vide.annonce, vide.revendeurOfficiel]) expect(v).toBeNull();
  });

  test("les réseaux sont lus dans l'ordre Instagram, Facebook, TikTok", () => {
    const c = cadreDe(brut({ "contact.tiktok": "@maymar", "contact.instagram": "maymar.tn" }));
    expect(c.reseaux.map((r) => r.reseau)).toEqual(["instagram", "tiktok"]);
    expect(c.reseaux[0].url).toBe("https://www.instagram.com/maymar.tn/");
  });
});

describe("cadreDe — les réglages d'interrupteur ne s'allument que sur un vrai « oui »", () => {
  const BASCULES = [
    ["commande.achat_express", "achatExpress"], ["commande.annulation_client", "annulationClient"], ["compte.mot_de_passe", "motDePasse"],
    ["catalogue.prevenir_retour", "prevenirRetour"], ["catalogue.favoris", "favoris"], ["catalogue.ajout_carte", "ajoutCarte"],
    ["catalogue.marque_carte", "marqueCarte"], ["catalogue.filtres_rapides", "filtresRapides"], ["catalogue.guide_pointures", "guidePointures"],
    ["catalogue.achetes_ensemble", "achetesEnsemble"], ["vitrine.statistiques", "statistiques"], ["vitrine.installable", "installable"],
    ["vitrine.partage", "partage"], ["vitrine.signature_pied", "signaturePied"], ["catalogue.recherche_phrase", "recherchePhrase"],
    ["vitrine.site_vitrine", "siteVitrine"],
  ] as const;

  test("éteints par défaut", () => {
    const c = cadreDe(brut());
    for (const [, champ] of BASCULES) expect(c[champ]).toBe(false);
    expect(c.konnectActif).toBe(false);
    expect(c.factureSociete).toBe(false);
    expect(c.prixBarres).toBe(false);
  });

  test("allumés par true", () => {
    const c = cadreDe(brut(Object.fromEntries(BASCULES.map(([cle]) => [cle, true]))));
    for (const [, champ] of BASCULES) expect(c[champ]).toBe(true);
  });

  test("la correction par le client (commande.correction_client), elle, est allumée d'origine : seul un vrai « non » l'éteint", () => {
    expect(cadreDe(brut()).correctionClient).toBe(true);
    expect(cadreDe(brut({ "commande.correction_client": true })).correctionClient).toBe(true);
    expect(cadreDe(brut({ "commande.correction_client": false })).correctionClient).toBe(false);
  });

  test("le texte « true » n'allume rien", () => {
    const c = cadreDe(brut(Object.fromEntries(BASCULES.map(([cle]) => [cle, "true"]))));
    for (const [, champ] of BASCULES) expect(c[champ]).toBe(false);
  });

  test("Konnect, la facture société et les prix barrés suivent leur réglage", () => {
    const c = cadreDe(brut({ "paiement.konnect_actif": true, "commande.facture_societe": true, "catalogue.afficher_prix_barres": true }));
    expect([c.konnectActif, c.factureSociete, c.prixBarres]).toEqual([true, true, true]);
  });

  test("les prix masqués n'existent qu'en site vitrine", () => {
    expect(cadreDe(brut({ "vitrine.prix_masques": true })).prixMasques).toBe(false);
    expect(cadreDe(brut({ "vitrine.prix_masques": true, "vitrine.site_vitrine": true })).prixMasques).toBe(true);
  });

  test("la relance des paniers demande un compte obligatoire (le défaut)", () => {
    expect(cadreDe(brut({ "commande.relance_paniers": true })).relancePaniers).toBe(true);
    expect(cadreDe(brut({ "commande.relance_paniers": true, "compte.obligatoire": false })).relancePaniers).toBe(false);
  });

  test("la lettre et son accroche ; sans accroche, null ; sans lettre, rien", () => {
    expect(cadreDe(brut({ "vitrine.lettre": true, "vitrine.lettre_accroche": " -10 % sur votre première commande " })).lettre).toEqual({ accroche: "-10 % sur votre première commande" });
    expect(cadreDe(brut({ "vitrine.lettre": true })).lettre).toEqual({ accroche: null });
    expect(cadreDe(brut({ "vitrine.lettre_accroche": "x" })).lettre).toBeNull();
  });

  test("le formulaire de contact : ses objets, une ligne chacun, six au plus, sans lignes vides", () => {
    const sujets = "Une commande\n\n  Un retour  \nUn devis\nUn partenariat\nLa presse\nAutre chose\nEncore un";
    expect(cadreDe(brut({ "vitrine.formulaire_contact": true, "vitrine.contact_sujets": sujets })).formulaire).toEqual({
      sujets: ["Une commande", "Un retour", "Un devis", "Un partenariat", "La presse", "Autre chose"],
    });
    expect(cadreDe(brut({ "vitrine.formulaire_contact": true })).formulaire).toEqual({ sujets: [] });
    expect(cadreDe(brut({ "vitrine.contact_sujets": sujets })).formulaire).toBeNull();
  });
});

describe("cadreDe — les pixels publicitaires, de la forme que la base exige", () => {
  test("un pixel Meta de 10 à 20 chiffres, un pixel TikTok de 16 à 24 capitales ou chiffres", () => {
    expect(cadreDe(brut({ "pub.pixel_meta": "1234567890", "pub.pixel_tiktok": "C4ABCDEFGHIJ1234" })).pixels).toEqual({ meta: "1234567890", tiktok: "C4ABCDEFGHIJ1234" });
  });

  test("un seul pixel lisible suffit ; l'autre est null", () => {
    expect(cadreDe(brut({ "pub.pixel_meta": "12345678901234567890" })).pixels).toEqual({ meta: "12345678901234567890", tiktok: null });
    expect(cadreDe(brut({ "pub.pixel_tiktok": "ABCDEFGHIJKLMNOPQRSTUVWX" })).pixels).toEqual({ meta: null, tiktok: "ABCDEFGHIJKLMNOPQRSTUVWX" });
  });

  test("un identifiant mal formé ne s'écrit jamais dans la page", () => {
    for (const [meta, tiktok] of [["123456789", "abcdefghijklmnop"], ["123456789012345678901", "C4ABC"], ["12345 67890", "<script>alert(1)</script>"], ["", ""]]) {
      expect(cadreDe(brut({ "pub.pixel_meta": meta, "pub.pixel_tiktok": tiktok })).pixels).toBeNull();
    }
  });
});

describe("cadreDe — les modules", () => {
  test("sans configuration lue : aucun réglage, aucun module", () => {
    const c = cadreDe({ ...brut(), configuration: null });
    expect(c.reglages).toEqual({});
    expect(c.modules).toEqual([]);
    expect([c.comptesPro, c.devis, c.avis, c.avisPhotos, c.promotions]).toEqual([false, false, false, false, false]);
    expect(c.sav).toBeNull();
    expect(c.retrait).toBeNull();
  });

  test("les comptes pro, le devis, les avis, les promotions suivent leur module", () => {
    const c = cadreDe(brut({}, {}, ["comptes_pro", "devis", "avis", "promotions"]));
    expect([c.comptesPro, c.devis, c.avis, c.promotions]).toEqual([true, true, true, true]);
  });

  test("les photos d'avis demandent le module avis et le réglage", () => {
    expect(cadreDe(brut({ "avis.photos": true }, {}, ["avis"])).avisPhotos).toBe(true);
    expect(cadreDe(brut({ "avis.photos": true })).avisPhotos).toBe(false);
    expect(cadreDe(brut({}, {}, ["avis"])).avisPhotos).toBe(false);
  });

  test("le service après-vente annonce sa garantie en mois ; sans durée, 0", () => {
    expect(cadreDe(brut({ "sav.garantie_mois": 24 }, {}, ["sav"])).sav).toEqual({ garantieMois: 24 });
    expect(cadreDe(brut({}, {}, ["sav"])).sav).toEqual({ garantieMois: 0 });
    expect(cadreDe(brut({ "sav.garantie_mois": "douze" }, {}, ["sav"])).sav).toEqual({ garantieMois: 0 });
  });

  test("le retrait en magasin demande le module, l'adresse et la ville ; 24 h de préparation par défaut", () => {
    const r = { "retrait.adresse": " 12 rue de Marseille ", "retrait.ville": " Tunis " };
    expect(cadreDe(brut(r, {}, ["retrait_magasin"])).retrait).toEqual({ adresse: "12 rue de Marseille", ville: "Tunis", horaires: null, delai_heures: 24 });
    expect(cadreDe(brut({ ...r, "retrait.horaires": "9 h – 19 h", "retrait.delai_heures": 48 }, {}, ["retrait_magasin"])).retrait).toEqual({ adresse: "12 rue de Marseille", ville: "Tunis", horaires: "9 h – 19 h", delai_heures: 48 });
    expect(cadreDe(brut(r)).retrait).toBeNull();
    expect(cadreDe(brut({ "retrait.adresse": "12 rue de Marseille" }, {}, ["retrait_magasin"])).retrait).toBeNull();
    expect(cadreDe(brut({ "retrait.ville": "Tunis" }, {}, ["retrait_magasin"])).retrait).toBeNull();
  });
});

describe("cadreDe — l'identité, le thème, les pages, la navigation", () => {
  test("la boutique, les catégories, les zones et les pages passent telles quelles", () => {
    const pages = [{ slug: "a-propos", titre_fr: "À propos", titre_ar: null, genre: "texte" as const, dans_pied: true }];
    const b = brut({}, { pages, zones: [zone(7000)], categories: [rayon("a", null, 3)] });
    const c = cadreDe(b);
    expect(c.boutique).toBe(b.boutique);
    expect(c.pages).toBe(pages);
    expect(c.zones).toBe(b.zones);
    expect(c.categories).toBe(b.categories);
  });

  test("les conseils en ligne : leur nombre, zéro sans lui (le pied de page mène à /conseils dès le premier)", () => {
    expect(cadreDe(brut({}, { conseils: 2 })).conseils).toBe(2);
    expect(cadreDe(brut()).conseils).toBe(0);
    expect(cadreDe(brut({}, { conseils: "beaucoup" as never })).conseils).toBe(0);
  });

  test("vitrine.conseils_menu éteint par défaut : « Conseils » n'est pas au menu, même avec des conseils en ligne", () => {
    expect(cadreDe(brut({}, { conseils: 3 })).conseilsMenu).toBe(false);
    expect(cadreDe(brut({ "vitrine.conseils_menu": "true" }, { conseils: 3 })).conseilsMenu).toBe(false);
  });

  test("vitrine.conseils_menu allumé : « Conseils » au menu — s'il y a au moins un conseil en ligne", () => {
    expect(cadreDe(brut({ "vitrine.conseils_menu": true }, { conseils: 1 })).conseilsMenu).toBe(true);
    expect(cadreDe(brut({ "vitrine.conseils_menu": true })).conseilsMenu).toBe(false);
  });

  test("sans pages ni drapeau : aucune page, pas une démonstration", () => {
    const c = cadreDe(brut());
    expect(c.pages).toEqual([]);
    expect(c.demonstration).toBe(false);
    expect(cadreDe(brut({}, { demonstration: true })).demonstration).toBe(true);
  });

  test("le thème est celui du gabarit sans thème lu, celui de la base sinon", () => {
    expect(cadreDe(brut()).theme.code).toBe("editorial");
    expect(cadreDe(brut({}, { theme: { code: "technique" } })).theme.code).toBe("technique");
  });

  test("la navigation ne mène qu'aux rayons garnis (sous-rayons compris)", () => {
    const categories = [rayon("valises", null, 0), rayon("cabine", "valises", 4), rayon("sacs", null, 0), rayon("accessoires", null, 2)];
    expect(cadreDe(brut({}, { categories })).racines.map((r) => r.id)).toEqual(["valises", "accessoires"]);
  });

  test("tant que le catalogue est vide, tous les rayons de premier niveau sont montrés", () => {
    const categories = [rayon("valises", null, 0), rayon("cabine", "valises", 0), rayon("sacs", null, 0)];
    const b = brut({}, { categories });
    b.boutique = { ...b.boutique, nb_produits: 0 };
    expect(cadreDe(b).racines.map((r) => r.id)).toEqual(["valises", "sacs"]);
  });
});

/* ---- Les petites déductions ---------------------------------------------------- */

describe("paiementsDe — les moyens de paiement, pour les phrases qui en dépendent", () => {
  test("sans Konnect : à la livraison", () => {
    expect(paiementsDe({ konnectActif: false, livraison: { cod: true } as never })).toBe("livraison");
    expect(paiementsDe({ konnectActif: false, livraison: { cod: false } as never })).toBe("livraison");
  });

  test("Konnect et paiement à la livraison : les deux", () => {
    expect(paiementsDe({ konnectActif: true, livraison: { cod: true } as never })).toBe("les-deux");
  });

  test("Konnect seul : en ligne", () => {
    expect(paiementsDe({ konnectActif: true, livraison: { cod: false } as never })).toBe("en-ligne");
  });
});

describe("marqueAffichee — la marque en tête de fiche, jamais le nom de la boutique", () => {
  const maymar = { boutique: { nom: "Maymar" } } as never;

  test("une autre marque s'affiche, sans espaces autour", () => {
    expect(marqueAffichee("  Delsey ", maymar)).toBe("Delsey");
  });

  test("la marque qui porte le nom de la boutique ne s'affiche pas, quelle que soit la casse", () => {
    expect(marqueAffichee("Maymar", maymar)).toBeNull();
    expect(marqueAffichee(" MAYMAR ", maymar)).toBeNull();
    expect(marqueAffichee("maymar", { boutique: { nom: "  Maymar  " } } as never)).toBeNull();
  });

  test("pas de marque, ou une marque vide : rien", () => {
    expect(marqueAffichee(null, maymar)).toBeNull();
    expect(marqueAffichee("   ", maymar)).toBeNull();
  });

  test("les accents comptent : « Éclat » n'est pas « Eclat »", () => {
    expect(marqueAffichee("Éclat", { boutique: { nom: "Eclat" } } as never)).toBe("Éclat");
    expect(marqueAffichee("ÉCLAT", { boutique: { nom: "Éclat" } } as never)).toBeNull();
  });
});

describe("descendance et racinesGarnies — les rayons et leurs sous-rayons", () => {
  const categories = [
    rayon("valises", null, 0), rayon("cabine", "valises", 0), rayon("rigides", "cabine", 3), rayon("souples", "cabine", 0),
    rayon("sacs", null, 0), rayon("trousses", "sacs", 0), rayon("accessoires", null, 1),
  ];

  test("un rayon et tous ses sous-rayons, à tous les niveaux, lui d'abord", () => {
    expect(descendance(categories, "r-valises").map((c) => c.id)).toEqual(["valises", "cabine", "rigides", "souples"]);
  });

  test("un rayon sans sous-rayon : lui seul", () => {
    expect(descendance(categories, "r-accessoires").map((c) => c.id)).toEqual(["accessoires"]);
  });

  test("un rayon inconnu : rien", () => {
    expect(descendance(categories, "r-inconnu")).toEqual([]);
    expect(descendance([], "r-valises")).toEqual([]);
  });

  test("les racines garnies : une pièce publiée suffit, même trois niveaux plus bas", () => {
    const racines = categories.filter((c) => c.parent_id === null);
    expect(racinesGarnies({ racines, categories }).map((r) => r.id)).toEqual(["valises", "accessoires"]);
  });

  test("un rayon sans compte de produits est vide", () => {
    const sansCompte = [{ ...rayon("x", null, 0), nb_produits: undefined }];
    expect(racinesGarnies({ racines: sansCompte, categories: sansCompte })).toEqual([]);
  });
});

/* ---- chargeCadre et cadre : la lecture en base ---------------------------------- */

const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("chargeCadre — le cadre d'une boutique, lu en un appel", () => {
  test("lit la boutique publique par son slug et compose le cadre (pas un aperçu)", async () => {
    repondRpc = () => ({ data: brut({ "livraison.frais_fixes_millimes": 7000 }), error: null });
    const c = await chargeCadre("maymar");
    expect(rpcs).toEqual([{ nom: "boutique_publique", args: { p_slug: "maymar" } }]);
    expect(c!.apercu).toBe(false);
    expect(c!.livraison.frais).toBe("Toute la Tunisie — frais fixes de 7,000 TND.");
  });

  test("une boutique inconnue ou fermée : null", async () => {
    expect(await chargeCadre("inconnue")).toBeNull();
  });

  test("une lecture coupée par le délai (AbortError) a une seconde chance", async () => {
    repondRpc = (_, __, rang) => (rang === 1 ? { data: null, error: { message: "AbortError: The operation was aborted." } } : { data: brut(), error: null });
    const c = await chargeCadre("maymar");
    expect(rpcs.filter((r) => r.nom === "boutique_publique")).toHaveLength(2);
    expect(c!.boutique.slug).toBe("maymar");
  });

  test("une seule seconde chance : deux coupures de suite font tomber la page", async () => {
    repondRpc = () => ({ data: null, error: { message: "AbortError: aborted" } });
    await expect(chargeCadre("maymar")).rejects.toThrow("Boutique illisible : AbortError: aborted");
    expect(rpcs).toHaveLength(2);
  });

  test("une vraie erreur de la base n'a pas de seconde chance", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission denied for function boutique_publique" } });
    await expect(chargeCadre("maymar")).rejects.toThrow("Boutique illisible : permission denied");
    expect(rpcs).toHaveLength(1);
  });

  test("l'aperçu d'un brouillon : le thème du brouillon, ses réglages d'en-tête, ses pages", async () => {
    const pagesBrouillon = [{ slug: "livraison", titre_fr: "Livraison", titre_ar: null, genre: "texte", dans_pied: true }];
    repondRpc = (nom) => nom === "boutique_publique"
      ? { data: brut({ "vitrine.annonce": "Publiée", "contact.horaires": "9 h – 18 h" }, { theme: { code: "editorial", logo_chemin: "maymar/logo.png" }, pages: [] }), error: null }
      : { data: { code: "technique", couleurs: { accent: "#FF5500" }, polices: {}, style: { coins: "ronds" }, sections: [{ type: "hero", textes: {} }], reglages: { "vitrine.annonce": "Brouillon" }, pages: pagesBrouillon }, error: null };
    const c = await chargeCadre(`maymar~${UUID}.7`);
    expect(rpcs).toContainEqual({ nom: "apercu_apparence", args: { p_slug: "maymar", p_jeton: UUID } });
    expect(rpcs).toContainEqual({ nom: "boutique_publique", args: { p_slug: "maymar" } });
    expect(c!.apercu).toBe(true);
    expect(c!.theme.code).toBe("technique");
    expect(c!.theme.couleurs.accent).toBe("#FF5500");
    expect(c!.theme.style.coins).toBe("ronds");
    expect(c!.theme.sections.map((s) => s.type)).toEqual(["hero"]);
    expect(c!.theme.logo?.chemin).toBe("maymar/logo.png");
    expect(c!.annonce).toBe("Brouillon");
    expect(c!.horaires).toBe("9 h – 18 h");
    expect(c!.pages).toEqual(pagesBrouillon as never);
  });

  test("l'aperçu d'un brouillon compte les conseils qu'il met en ligne ; sans ce compte, ceux publiés", async () => {
    repondRpc = (nom) => nom === "boutique_publique"
      ? { data: brut({}, { theme: { code: "editorial" }, conseils: 0 }), error: null }
      : { data: { code: "editorial", couleurs: {}, polices: {}, style: {}, conseils: 2 }, error: null };
    expect((await chargeCadre(`maymar~${UUID}.3`))!.conseils).toBe(2);
    repondRpc = (nom) => nom === "boutique_publique"
      ? { data: brut({}, { theme: { code: "editorial" }, conseils: 4 }), error: null }
      : { data: { code: "editorial", couleurs: {}, polices: {}, style: {} }, error: null };
    expect((await chargeCadre(`maymar~${UUID}.4`))!.conseils).toBe(4);
  });

  test("un brouillon sans accueil garde l'accueil publié ; sans pages, les pages publiées", async () => {
    const publiees = [{ slug: "a-propos", titre_fr: "À propos", titre_ar: null, genre: "texte", dans_pied: true }];
    repondRpc = (nom) => nom === "boutique_publique"
      ? { data: brut({}, { theme: { code: "editorial", sections: [{ type: "rayons", textes: {} }] }, pages: publiees as never }), error: null }
      : { data: { code: "editorial", couleurs: {}, polices: {}, style: {} }, error: null };
    const c = await chargeCadre(`maymar~${UUID}.1`);
    expect(c!.apercu).toBe(true);
    expect(c!.theme.sections.map((s) => s.type)).toEqual(["rayons"]);
    expect(c!.pages).toEqual(publiees as never);
  });

  test("un brouillon sur une boutique sans configuration lue garde la configuration absente", async () => {
    repondRpc = (nom) => nom === "boutique_publique"
      ? { data: { ...brut({}, { theme: { code: "editorial" } }), configuration: null }, error: null }
      : { data: { code: "editorial", reglages: { "vitrine.annonce": "x" } }, error: null };
    const c = await chargeCadre(`maymar~${UUID}.1`);
    expect(c!.apercu).toBe(true);
    expect(c!.reglages).toEqual({});
    expect(c!.annonce).toBeNull();
  });

  test("un jeton qui n'a pas la forme d'un UUID ne coûte aucune requête d'aperçu", async () => {
    repondRpc = () => ({ data: brut(), error: null });
    const c = await chargeCadre("maymar~pas-un-jeton.3");
    expect(rpcs.map((r) => r.nom)).toEqual(["boutique_publique"]);
    expect(rpcs[0].args).toEqual({ p_slug: "maymar" });
    expect(c!.apercu).toBe(false);
  });

  test("un jeton refusé (ou expiré) montre la boutique publiée, sans bandeau d'aperçu", async () => {
    repondRpc = (nom) => (nom === "boutique_publique" ? { data: brut(), error: null } : { data: null, error: { message: "jeton invalide" } });
    expect((await chargeCadre(`maymar~${UUID}.2`))!.apercu).toBe(false);
  });

  test("une boutique sans thème publié ignore le brouillon", async () => {
    repondRpc = (nom) => (nom === "boutique_publique" ? { data: brut(), error: null } : { data: { code: "technique" }, error: null });
    const c = await chargeCadre(`maymar~${UUID}.2`);
    expect(c!.apercu).toBe(false);
    expect(c!.theme.code).toBe("editorial");
  });
});

describe("cadre — le cadre, ou une erreur explicite", () => {
  test("une boutique connue : son cadre", async () => {
    repondRpc = () => ({ data: brut(), error: null });
    expect((await cadre("maymar")).boutique.nom).toBe("Maymar");
  });

  test("une boutique introuvable : « Boutique … introuvable ou inactive »", async () => {
    await expect(cadre("fermee")).rejects.toThrow("Boutique fermee introuvable ou inactive");
  });
});
