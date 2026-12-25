import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { CourrielDu } from "@/lib/courriels/commandes";
import type { Marque } from "@/lib/courriels/modele";

/* Les e-mails de commande : au client à chaque étape (reçue, confirmée,
   expédiée ou prête au retrait, livrée, annulée), à l'équipe à chaque
   commande de la vitrine. Le récapitulatif en dinars (« 189,000 TND »),
   l'adresse de livraison, le paiement, le colis. Puis la file : un tour,
   ce qui part, ce qui est retenté.
   La base (le client de service), le cadre de la boutique, l'envoi et
   l'adresse du backoffice sont simulés, et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "PORT"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

// Des copies : mock.module remplace les exports en place.
const vraiService = { ...(await import("@/lib/console/service")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };
const { themeDeLaBoutique } = await import("@/lib/theme");
const { t } = await import("@/lib/i18n");

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let repondRpc: (nom: string, args: Record<string, unknown>) => { data: unknown; error: { message: string } | null } = () => ({ data: null, error: null });
let cadresLus: string[] = [];
let cadreRendu: (slug: string) => Promise<Cadre> = async (slug) => cadreDe(slug);
type Envoye = { a: string; nom: string; sujet: string; html: string; texte: string; boutique?: string | null; nature?: string };
let envoyes: Envoye[] = [];
let reponseEnvoi: (e: Envoye) => Promise<{ ok: true } | { ok: false; raison: string }> = async () => ({ ok: true });
let baseGestion: string | null = "https://app.skanecom.tn";

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return repondRpc(nom, args);
    },
  }),
}));
mock.module("@/lib/boutique", () => ({
  ...vraieBoutique,
  cadre: (slug: string) => {
    cadresLus.push(slug);
    return cadreRendu(slug);
  },
}));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: (e: Envoye) => {
    envoyes.push(e);
    return reponseEnvoi(e);
  },
}));
mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, adresseGestion: () => baseGestion }));

const { adresseHote, courrielCommande, envoyerCourrielsCommandes, tourCourriels } = await import("@/lib/courriels/commandes");

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  rpcs = [];
  repondRpc = () => ({ data: null, error: null });
  cadresLus = [];
  cadreRendu = async (slug) => cadreDe(slug);
  envoyes = [];
  reponseEnvoi = async () => ({ ok: true });
  baseGestion = "https://app.skanecom.tn";
});

function cadreDe(slug: string, hote: string | null = `${slug}.tn`): Cadre {
  return {
    boutique: { id: `id-${slug}`, slug, nom: slug === "maymar" ? "Maymar" : "Dar Alia", hote_principal: hote },
    reglages: {},
    whatsapp: null,
    theme: themeDeLaBoutique({ code: "editorial" }),
  } as unknown as Cadre;
}

const maymar: Marque = {
  nom: "Maymar", site: "https://maymar.tn", logo: null,
  couleurs: { fond: "#FAF8F5", surface: "#FFFFFF", surface2: "#F2EEE8", filet: "#E7E2DA", encre: "#141414", encreDoux: "#5F5A53", accent: "#7A5A3A" },
  bouton: { fond: "#141414", texte: "#FFFFFF" }, angle: 0, titres: "serif", capitales: false, contact: null,
};

type Commande = CourrielDu["commande"];
const du = (evenement: CourrielDu["evenement"], c: Partial<Commande> = {}, p: Partial<CourrielDu> = {}): CourrielDu => ({
  id: 1, evenement, a: ["amel@exemple.tn"],
  boutique: { id: "id-maymar", slug: "maymar", nom: "Maymar" },
  commande: {
    numero: "CMD-2026-00042", statut: evenement, origine: "vitrine", mode_paiement: "cod", mode_livraison: "domicile",
    contact_nom: "Amel Bouazizi", contact_telephone: "21620123456",
    livraison: { ligne1: "12 rue de Marseille", ligne2: null, ville: "Tunis", gouvernorat: "Tunis", code_postal: "1000" },
    sous_total_millimes: 267000, frais_livraison_millimes: 7000, remise_millimes: 0, total_millimes: 274000,
    code_promo: null, transporteur: null, numero_suivi: null, cree_le: "2026-10-12T14:06:00Z",
    ...c,
  },
  lignes: [
    { nom: "Valise cabine 55 cm", detail: "Noir", quantite: 2, total_millimes: 178000, lot: null, precommande: false },
    { nom: "Trousse de toilette", detail: null, quantite: 1, total_millimes: 89000, lot: null, precommande: false },
  ],
  ...p,
});
const liens = { site: "https://maymar.tn", console: "https://app.skanecom.tn" };

describe("adresseHote — l'adresse d'un hôte", () => {
  test("un domaine donne son adresse https", () => {
    expect(adresseHote("maymar.tn")).toBe("https://maymar.tn");
  });
  test("les espaces et les majuscules sont ramenés", () => {
    expect(adresseHote("  Maymar.TN ")).toBe("https://maymar.tn");
  });
  test("un hôte local est servi en http, sur le port de l'application (4200 par défaut)", () => {
    delete process.env.PORT;
    expect(adresseHote("maymar.localhost")).toBe("http://maymar.localhost:4200");
    expect(adresseHote("localhost")).toBe("http://localhost:4200");
    process.env.PORT = "3000";
    expect(adresseHote("maymar.localhost")).toBe("http://maymar.localhost:3000");
    delete process.env.PORT;
  });
  test("un nom qui se termine par « localhost » sans point reste un vrai domaine", () => {
    expect(adresseHote("monlocalhost")).toBe("https://monlocalhost");
  });
  test("rien, ou un hôte illisible (port, chemin, accents, espace) : null", () => {
    expect(adresseHote(null)).toBeNull();
    expect(adresseHote(undefined)).toBeNull();
    expect(adresseHote("")).toBeNull();
    expect(adresseHote("   ")).toBeNull();
    expect(adresseHote("maymar.tn:8080")).toBeNull();
    expect(adresseHote("maymar.tn/compte")).toBeNull();
    expect(adresseHote("évasion.tn")).toBeNull();
    expect(adresseHote("may mar.tn")).toBeNull();
    expect(adresseHote("https://maymar.tn")).toBeNull();
  });
});

describe("courrielCommande — un appel manqué (clients N063b)", () => {
  const b = { id: "id-maymar", slug: "maymar", nom: "Maymar" };
  test("qui a appelé, où rappeler, et le numéro qu'elle a composé", () => {
    const c = courrielCommande(maymar, du("appel_manque", {}, { boutique: { ...b, telephone: "+21671234567" } }), liens);
    expect(c.sujet).toBe("Nous vous avons appelé pour la commande CMD-2026-00042 — Maymar");
    expect(c.texte).toContain("Maymar vous a appelé pour confirmer votre commande CMD-2026-00042, sans vous joindre. Rien n'est perdu : elle vous attend, et nous réessaierons.");
    expect(c.texte).toContain("Pour aller plus vite, rappelez-nous au +216 71 234 567.");
    expect(c.texte).toContain("Le numéro que nous avons appelé :\n+216 20 123 456\nCe n'est pas le bon ? Dites-le-nous.");
    expect(c.texte).toContain("https://maymar.tn/compte");
    expect(c.texte).not.toContain("Total :");
  });
  test("sans téléphone dans ses réglages, et pour un échange", () => {
    const c = courrielCommande(maymar, du("appel_manque", { echange_de: "CMD-2026-00012" }, { boutique: b }), liens);
    expect(c.texte).toContain("Gardez votre téléphone près de vous.");
    expect(c.texte).toContain("votre échange CMD-2026-00042, sans vous joindre. Rien n'est perdu : il vous attend");
    expect(c.html).not.toContain("rappelez-nous au");
  });
});

describe("courrielCommande — l'argent rendu (clients N068d)", () => {
  const rendu = (detail: CourrielDu["detail"]) => courrielCommande(maymar, du("rendu", { statut: "livree" }, { detail }), liens);
  test("combien, comment, quel jour, et « pas reçu ? dites-le-nous »", () => {
    const c = rendu([{ montant_millimes: 15000, deduit_millimes: 0, mode: "especes", le: "2027-01-04T08:17:40Z" }]);
    expect(c.sujet).toBe("Maymar vous a remboursé 15,000 TND");
    expect(c.texte).toContain("Pour le retour de votre commande CMD-2026-00042, Maymar a noté 15,000 TND rendus en espèces le 4 janvier 2027.");
    expect(c.texte).toContain("Vous ne les avez pas reçus ? Dites-le-nous tout de suite.");
    expect(c.texte).not.toContain("de moins");
    expect(c.texte).not.toContain("Total :");
  });
  test("par virement, il met quelques jours ; ce qui est déduit de sa dette se dit à part", () => {
    const c = rendu([{ montant_millimes: 15000, deduit_millimes: 10000, mode: "virement" }]);
    expect(c.texte).toContain("15,000 TND rendus par virement le 12 octobre 2026.");
    expect(c.texte).toContain("Et 10,000 TND de moins sur ce que vous deviez encore.");
    expect(c.texte).toContain("Un virement peut mettre quelques jours à arriver.");
  });
  test("deux retours avant l'envoi : la somme en objet, chacun dit", () => {
    const c = rendu([{ montant_millimes: 15000, mode: "especes", le: "2027-01-04T08:17:40Z" }, { montant_millimes: 7500, mode: "virement", le: "2027-01-05T08:17:40Z" }]);
    expect(c.sujet).toContain("22,500 TND");
    expect(c.texte).toContain("7,500 TND rendus par virement le 5 janvier 2027.");
  });
  test("une demande de SAV résolue du même geste : le même e-mail, et le mot de la boutique", () => {
    const c = rendu([{ montant_millimes: 25000, mode: "especes", le: "2027-01-18T08:16:40Z", sav: "SAV-00001", statut: "resolue", issue: "remboursement", mot: "Désolés pour la gêne." }]);
    expect(c.texte).toContain("Votre demande SAV-00001 est résolue.");
    expect(c.texte).toContain("Le mot de Maymar :\nDésolés pour la gêne.");
    const avoir = courrielCommande(maymar, du("avoir", {}, { detail: [{ code: "AVOIR-1", montant_millimes: 25000, sav: "SAV-00002", statut: "resolue", mot: "À bientôt." }] }), liens);
    expect(avoir.texte).toContain("Votre demande SAV-00002 est résolue.");
    expect(avoir.texte).toContain("À bientôt.");
    expect(avoir.texte).toContain("Code : AVOIR-1");
  });
});

describe("courrielCommande — une demande de SAV qui avance (clients N050)", () => {
  const sav = (detail: CourrielDu["detail"], p: Partial<typeof liens> = {}) => courrielCommande(maymar, du("sav", { statut: "livree" }, { detail }), { ...liens, ...p });
  const d = { sav: "SAV-00001", piece: "Disjoncteur 16 A", statut: "en_cours", avant: "nouvelle", issue: null };
  test("prise en charge, avec le mot de la boutique et le lien vers la demande", () => {
    const c = sav([{ ...d, mot: "Deux disjoncteurs neufs vous attendent\nau magasin de Gabès." }]);
    expect(c.sujet).toBe("Votre demande SAV-00001 est prise en charge — Maymar");
    expect(c.texte).toContain("Votre demande SAV-00001 : Disjoncteur 16 A, commande CMD-2026-00042.");
    expect(c.texte).toContain("Vous serez prévenu quand elle avance.");
    expect(c.texte).toContain("Le mot de Maymar :\nDeux disjoncteurs neufs vous attendent\nau magasin de Gabès.");
    expect(c.texte).toContain("Voir ma demande : https://maymar.tn/compte#mes-sav");
  });
  test("résolue, refusée, rouverte : l'étape et l'issue, en clair", () => {
    expect(sav([{ ...d, statut: "resolue", avant: "en_cours", issue: "reparation" }]).texte).toContain("Elle est résolue : réparé. Le problème revient ? Dites-le-nous.");
    expect(sav([{ ...d, statut: "resolue", avant: "en_cours", issue: "autre" }]).texte).toContain("Elle est résolue. Le problème revient ?");
    const non = sav([{ ...d, statut: "refusee", avant: "en_cours", issue: "hors_garantie" }]);
    expect(non.sujet).toBe("Votre demande SAV-00001 n'est pas prise en charge — Maymar");
    expect(non.texte).toContain("Nous ne pouvons pas la prendre en charge : hors garantie. Une question ? Contactez-nous.");
    expect(sav([{ ...d, avant: "resolue" }]).sujet).toContain("est rouverte");
    expect(sav([{ ...d, statut: "nouvelle", avant: "refusee" }]).sujet).toContain("est reçue");
  });
  test("un mot seul, sans changer d'étape", () => {
    const c = sav([{ ...d, avant: "en_cours", mot: "La pièce est arrivée." }]);
    expect(c.sujet).toBe("Votre demande SAV-00001 : des nouvelles — Maymar");
    expect(c.texte).toContain("Des nouvelles de votre demande");
    expect(c.texte).toContain("La pièce est arrivée.");
    expect(c.texte).not.toContain("prise en charge");
  });
  test("deux gestes avant l'envoi : la dernière étape, tous les mots, chaque demande", () => {
    // (chacune dit son étape : la première en charge, l'autre refusée, sans les confondre)
    const deux = sav([{ ...d }, { ...d, sav: "SAV-00002", piece: "Rallonge", statut: "refusee", issue: "hors_garantie" }]).texte;
    expect(deux).toMatch(/SAV-00001 : [^\n]*\n+Elle est prise en charge\. [^\n]*\n+Votre demande SAV-00002 : [^\n]*\n+Nous ne pouvons pas la prendre en charge : hors garantie/);
    // Un mot écrit juste après la prise en charge : elle n'est pas « rouverte ».
    expect(sav([{ ...d }, { ...d, avant: "en_cours", mot: "La pièce arrive jeudi." }]).sujet).toContain("est prise en charge");
    const c = sav([{ ...d, mot: "Un." }, { ...d, sav: "SAV-00002", piece: "Rallonge" }, { ...d, statut: "resolue", avant: "en_cours", issue: "echange", mot: "Deux." }]);
    expect(c.sujet).toContain("SAV-00001 est résolue");
    expect(c.texte).toContain("Votre demande SAV-00002 : Rallonge");
    expect(c.texte).toContain("Un.");
    expect(c.texte).toContain("Deux.");
    expect(c.texte.match(/Votre demande SAV-00001 :/g)).toHaveLength(1);
  });
  test("rien de lisible dans la file, et une boutique sans adresse : l'e-mail tient debout", () => {
    expect(sav([], { site: null as unknown as string }).texte).toContain("Des nouvelles de votre demande");
    expect(courrielCommande(maymar, du("rendu", {}, { detail: null }), liens).sujet).toContain("0,000");
    expect(sav([{ statut: "resolue", issue: "inconnue", avant: "en_cours" }]).texte).toContain("Elle est résolue.");
  });
});

describe("courrielCommande — le récapitulatif en dinars", () => {
  test("les lignes : « 2 × Valise cabine 55 cm (Noir) — 178,000 TND »", () => {
    const { texte } = courrielCommande(maymar, du("recue"), liens);
    expect(texte).toContain("2 × Valise cabine 55 cm (Noir) — 178,000 TND\n1 × Trousse de toilette — 89,000 TND\n");
  });
  test("les totaux : sous-total, livraison, total", () => {
    const { texte } = courrielCommande(maymar, du("recue"), liens);
    expect(texte).toContain("Sous-total : 267,000 TND\nLivraison : 7,000 TND\nTotal : 274,000 TND\n");
  });
  test("au-delà de mille dinars, les milliers sont séparés d'une espace insécable", () => {
    const { texte } = courrielCommande(maymar, du("recue", { sous_total_millimes: 1249000, total_millimes: 1256000 }), liens);
    expect(texte).toContain("Sous-total : 1 249,000 TND");
    expect(texte).toContain("Total : 1 256,000 TND");
  });
  test("une livraison sans frais est « Offerte »", () => {
    expect(courrielCommande(maymar, du("recue", { frais_livraison_millimes: 0 }), liens).texte).toContain("Livraison : Offerte\n");
  });
  test("un retrait au magasin : la ligne s'appelle « Retrait au magasin »", () => {
    expect(courrielCommande(maymar, du("recue", { mode_livraison: "retrait", frais_livraison_millimes: 0 }), liens).texte)
      .toContain("Retrait au magasin : Gratuit\n");
  });
  test("une remise avec son code : « Remise (ETE10) : − 10,000 TND », avant le total", () => {
    const { texte } = courrielCommande(maymar, du("recue", { remise_millimes: 10000, code_promo: "ETE10", total_millimes: 264000 }), liens);
    expect(texte).toContain("Livraison : 7,000 TND\nRemise (ETE10) : − 10,000 TND\nTotal : 264,000 TND\n");
  });
  test("une remise sans code : « Remise »", () => {
    expect(courrielCommande(maymar, du("recue", { remise_millimes: 5500 }), liens).texte).toContain("Remise : − 5,500 TND\n");
  });
  test("pas de remise : pas de ligne de remise", () => {
    expect(courrielCommande(maymar, du("recue"), liens).texte).not.toContain("Remise");
  });
  test("le détail d'une ligne réunit déclinaison, lot et précommande", () => {
    const e = du("recue", {}, { lignes: [{ nom: "Mocassin", detail: "Cognac · 42", quantite: 1, total_millimes: 189000, lot: "Lot A", precommande: true }] });
    expect(courrielCommande(maymar, e, liens).texte).toContain("1 × Mocassin (Cognac · 42 · Lot A · à recevoir) — 189,000 TND\n");
  });
  test("une précommande sans déclinaison : seul « à recevoir »", () => {
    const e = du("recue", {}, { lignes: [{ nom: "Mocassin", detail: null, quantite: 3, total_millimes: 567000, lot: null, precommande: true }] });
    expect(courrielCommande(maymar, e, liens).texte).toContain("3 × Mocassin (à recevoir) — 567,000 TND\n");
  });
  test("le total est en gras dans le HTML", () => {
    expect(courrielCommande(maymar, du("recue"), liens).html).toMatch(/font:700 16px\/1\.4[^"]*">Total<\/td>/);
  });
});

describe("courrielCommande — les encarts : où elle va, comment on la paie, le colis", () => {
  test("la livraison : nom, adresse, ville (le gouvernorat du même nom n'est pas répété), téléphone à la tunisienne", () => {
    expect(courrielCommande(maymar, du("recue"), liens).texte).toContain("Livraison :\nAmel Bouazizi\n12 rue de Marseille\n1000 Tunis\n+216 20 123 456\n\n");
  });
  test("une ville d'un autre gouvernorat : « 2036 La Soukra, Ariana »", () => {
    const e = du("recue", { livraison: { ligne1: "Rue des Jasmins", ligne2: "Résidence Les Pins, B12", ville: "La Soukra", gouvernorat: "Ariana", code_postal: "2036" } });
    expect(courrielCommande(maymar, e, liens).texte).toContain("Livraison :\nAmel Bouazizi\nRue des Jasmins, Résidence Les Pins, B12\n2036 La Soukra, Ariana\n");
  });
  test("le gouvernorat égal à la ville, aux majuscules et aux espaces près, n'est écrit qu'une fois", () => {
    const e = du("recue", { livraison: { ligne1: "Av. Habib Bourguiba", ligne2: null, ville: "SFAX", gouvernorat: "Sfax", code_postal: null } });
    expect(courrielCommande(maymar, e, liens).texte).toContain("Av. Habib Bourguiba\nSFAX\n");
    const espaces = du("recue", { livraison: { ligne1: null, ligne2: null, ville: " Sfax ", gouvernorat: "Sfax", code_postal: null } });
    expect(courrielCommande(maymar, espaces, liens).texte).not.toContain(", Sfax");
  });
  test("sans ville, le gouvernorat seul", () => {
    const e = du("recue", { livraison: { ligne1: null, ligne2: null, ville: null, gouvernorat: "Nabeul", code_postal: "8000" } });
    expect(courrielCommande(maymar, e, liens).texte).toContain("Livraison :\nAmel Bouazizi\n8000, Nabeul\n+216 20 123 456\n\n");
  });
  test("une adresse toute vide n'écrit aucune ligne vide", () => {
    const e = du("recue", { livraison: { ligne1: null, ligne2: null, ville: null, gouvernorat: null, code_postal: null } });
    expect(courrielCommande(maymar, e, liens).texte).toContain("Livraison :\nAmel Bouazizi\n+216 20 123 456\n\n");
  });
  test("un retrait : l'encart « Retrait », nom et téléphone, sans adresse", () => {
    const { texte } = courrielCommande(maymar, du("recue", { mode_livraison: "retrait" }), liens);
    expect(texte).toContain("Au nom de :\nAmel Bouazizi\n+216 20 123 456\n\n");
    expect(texte).not.toContain("12 rue de Marseille");
    expect(texte).not.toContain("Où la retirer");
  });
  test("un retrait dans l'un des magasins : où, ses horaires, son téléphone, et le délai tant qu'elle n'est pas prête", () => {
    const magasin = { id: "g", nom: "Magasin Gabès", adresse: "Avenue Farhat Hached", ville: "Gabès", horaires: "De 8 h à 18 h", telephone: "+21675270110", delai_heures: 48, a_faire_venir: 1 };
    expect(courrielCommande(maymar, du("recue", { mode_livraison: "retrait", statut: "recue", magasin }), liens).texte)
      .toContain("Où la retirer :\nMagasin Gabès\nAvenue Farhat Hached, Gabès\nDe 8 h à 18 h\n+216 75 270 110\n1 article à faire venir : prête sous 2 jours\n");
    const prete = courrielCommande(maymar, du("expediee", { mode_livraison: "retrait", statut: "expediee", magasin: { ...magasin, telephone: null } }), liens).texte;
    expect(prete).toContain("elle vous attend à : Magasin Gabès, Avenue Farhat Hached, Gabès.");
    expect(prete).not.toContain("prête sous");
    // Retirée : on ne lui dit plus où aller la chercher.
    const retiree = courrielCommande(maymar, du("livree", { mode_livraison: "retrait", statut: "livree", magasin }), liens).texte;
    expect(retiree).toContain("Retirée au magasin :\nMagasin Gabès\nAvenue Farhat Hached, Gabès\n");
    expect(retiree).not.toMatch(/Où la retirer|Itinéraire|De 8 h/);
  });
  test("le paiement à la livraison dit le montant : « À la livraison, en espèces : 274,000 TND. »", () => {
    expect(courrielCommande(maymar, du("recue"), liens).texte).toContain("Paiement :\nÀ la livraison, en espèces : 274,000 TND.\n");
    // Quelqu'un d'autre reçoit : c'est cette personne qui paie (alpha, clients N074).
    const base = du("recue").commande;
    expect(courrielCommande(maymar, du("recue", { livraison: { ...base.livraison, nom: "Zohra Mzali", telephone: "+21655310882" } }), liens).texte).toContain("À la livraison, en espèces : 274,000 TND, à régler par la personne qui reçoit le colis.");
  });
  test("un cadeau qu'il paie lui-même : sa page de fin et son e-mail disent la même chose, jamais « à régler par la personne qui reçoit » (clients N074)", () => {
    const livraison = { ...du("recue").commande.livraison, nom: "Zohra Mzali", telephone: "+21655310882" };
    const lu = courrielCommande(maymar, du("recue", { livraison, je_paie: true, statut: "recue" }), liens).texte;
    expect(lu).toContain("Paiement :\nVous payez 274,000 TND avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen.\n");
    expect(lu).not.toContain("la personne qui reçoit le colis");
    // Confirmée, l'appel a eu lieu : on ne dit plus de l'attendre, et ce qui arrive sans son paiement est écrit.
    const apres = (faits: object) => courrielCommande(maymar, du("confirmee", { livraison, je_paie: true, statut: "confirmee", ...faits } as never), liens).texte.replace(/\s+/g, " ");
    expect(apres({ autre_recoit: true })).toContain("Vous payez 274,000 TND avant l'envoi : à la boutique, ou comme convenu avec elle. Rien de convenu ? Appelez-la. Sans votre paiement, le livreur le demande à la personne qui reçoit.");
    expect(apres({ autre_recoit: true })).not.toContain("attendez son appel");
    expect(apres({ autre_recoit: false })).toContain("Sinon, vous réglez au livreur.");
    expect(courrielCommande(maymar, du("equipe", { livraison, je_paie: true }), liens).texte).toContain("C'est un cadeau que le client veut payer lui-même : 274,000 TND avant l'envoi");
    // Partie sans être payée (la base ne le dit plus) : c'est la porte.
    expect(courrielCommande(maymar, du("expediee", { livraison, je_paie: false }), liens).texte).toContain("à régler par la personne qui reçoit le colis.");
  });
  test("au retrait : « Au magasin, au retrait : 274,000 TND. »", () => {
    expect(courrielCommande(maymar, du("confirmee", { mode_livraison: "retrait" }), liens).texte).toContain("Paiement :\nAu magasin, au retrait : 274,000 TND.\n");
  });
  test("réglée à échéance : par quoi et pour quand, et rien au livreur", () => {
    expect(courrielCommande(maymar, du("recue", { mode_paiement: "echeance", reglement: { moyen: "cheque", delai: 30, echeance_le: null } }), liens).texte)
      .toContain("Paiement :\n274,000 TND, par chèque, 30 jours après la livraison. Rien à payer au livreur.\n");
    // Déjà réglée, en partie ou en tout, avant de partir : l'e-mail « en route » redemandait tout (relecture de la facture simple).
    const paie = (regle: number, reste: number, x: object = {}) => courrielCommande(maymar, du("expediee", { mode_paiement: "echeance", reglement: { moyen: "virement", delai: 30, echeance_le: null, regle_millimes: regle, reste_millimes: reste }, ...x }), liens).texte.replace(/[\u00a0\u202f]/g, " ").split("Paiement :\n")[1].split("\n")[0];
    expect(paie(0, 274_000)).toBe("274,000 TND, par virement, 30 jours après la livraison. Rien à payer au livreur.");
    expect(paie(40_000, 234_000)).toBe("Reste 234,000 TND, par virement, 30 jours après la livraison. Rien à payer au livreur.");
    expect(paie(274_000, 0)).toBe("Réglée par virement. Rien à payer au livreur.");
    expect(paie(0, 0)).toBe("Rien ne reste à régler. Rien à payer au livreur.");
    expect(paie(100_000, 0)).toBe("Rien ne reste à régler. Rien à payer au livreur.");
    expect(paie(274_000, 0, { mode_livraison: "retrait" })).toBe("Réglée par virement. Rien à payer en la retirant.");
  });
  test("réglée en entier avec un avoir : « Rien à payer », pas « 0,000 TND à la livraison »", () => {
    const { texte } = courrielCommande(maymar, du("recue", { remise_millimes: 274000, code_promo: "AVOIR-9EEFF9B1BF", total_millimes: 0 }), liens);
    expect(texte).toContain("Rien à payer");
    expect(texte).not.toContain("en espèces : 0,000 TND");
  });
  test("payée en ligne : « Payée en ligne. »", () => {
    expect(courrielCommande(maymar, du("recue", { mode_paiement: "konnect" }), liens).texte).toContain("Paiement :\nPayée en ligne.\n");
  });
  test("livrée, annulée, ou annulée côté équipe : plus d'encart de paiement", () => {
    for (const ev of ["livree", "annulee", "equipe_annulee"] as const) {
      expect(courrielCommande(maymar, du(ev), liens).texte).not.toContain("Paiement :");
    }
  });
  test("expédiée avec transporteur et suivi : l'encart « Le colis »", () => {
    const e = du("expediee", { transporteur: "Aramex", numero_suivi: "AR-58201" });
    expect(courrielCommande(maymar, e, liens).texte).toContain("Le colis :\nTransporteur : Aramex · Numéro de suivi : AR-58201\n");
  });
  test("expédiée avec le seul numéro de suivi", () => {
    expect(courrielCommande(maymar, du("expediee", { numero_suivi: "AR-1" }), liens).texte).toContain("Le colis :\nNuméro de suivi : AR-1\n");
  });
  test("expédiée sans transporteur ni suivi : pas d'encart du colis", () => {
    expect(courrielCommande(maymar, du("expediee"), liens).texte).not.toContain("Le colis");
  });
  test("prête au retrait : jamais d'encart du colis, même avec un transporteur", () => {
    expect(courrielCommande(maymar, du("expediee", { mode_livraison: "retrait", transporteur: "Aramex" }), liens).texte).not.toContain("Le colis");
  });
  test("le colis n'apparaît qu'à l'expédition", () => {
    expect(courrielCommande(maymar, du("confirmee", { transporteur: "Aramex", numero_suivi: "AR-1" }), liens).texte).not.toContain("Le colis");
  });
});

describe("courrielCommande — au client, étape par étape", () => {
  test("reçue : « Commande CMD-2026-00042 reçue — Maymar », nous vous appelons", () => {
    const c = courrielCommande(maymar, du("recue"), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 reçue — Maymar");
    expect(c.texte).toContain("\nMerci, votre commande est reçue\n");
    expect(c.texte).toContain("Votre commande CMD-2026-00042 est bien arrivée. Nous vous appelons très vite");
  });
  test("confirmée à livrer : un e-mail dira quand elle part", () => {
    const c = courrielCommande(maymar, du("confirmee"), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 confirmée — Maymar");
    expect(c.texte).toContain("Un e-mail vous dira quand elle part.");
  });
  test("confirmée au retrait : nous vous dirons quand venir la retirer", () => {
    expect(courrielCommande(maymar, du("confirmee", { mode_livraison: "retrait" }), liens).texte).toContain("et vous dirons quand venir la retirer.");
  });
  test("expédiée : « Votre commande … est en route », le livreur appellera", () => {
    const c = courrielCommande(maymar, du("expediee"), liens);
    expect(c.sujet).toBe("Votre commande CMD-2026-00042 est en route — Maymar");
    expect(c.texte).toContain("\nVotre commande est en route\n");
    expect(c.texte).toContain("a été remise au livreur. Il vous appellera avant de passer.");
  });
  test("prête au retrait : « Commande … prête au retrait », elle vous attend au magasin", () => {
    const c = courrielCommande(maymar, du("expediee", { mode_livraison: "retrait" }), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 prête au retrait — Maymar");
    expect(c.texte).toContain("\nVotre commande vous attend\n");
    expect(c.html).toContain("Elle vous attend au magasin.");
  });
  test("livrée : merci, et sans récapitulatif", () => {
    const c = courrielCommande(maymar, du("livree"), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 : merci — Maymar");
    expect(c.texte).toContain("Votre commande CMD-2026-00042 vous a été remise.");
    expect(c.texte).not.toContain("Sous-total");
    expect(c.texte).not.toContain("Valise cabine");
  });
  test("annulée : rien à payer, le motif s'il est donné, et aucun bouton", () => {
    const c = courrielCommande(maymar, du("annulee", { annulation: { par: "boutique", motif: "Article en rupture" } }), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 annulée — Maymar");
    expect(c.texte).toContain("vous n'avez rien à payer.\n\nMotif : Article en rupture\n");
    expect(c.texte).not.toContain("Voir ma commande");
  });
  test("annulée mais payée en ligne : on le rembourse, jamais « rien à payer »", () => {
    const c = courrielCommande(maymar, du("annulee", { payee_en_ligne: true, annulation: { par: "boutique", motif: "Article en rupture" } }), liens);
    expect(c.texte).toContain("Vous l'aviez payée en ligne : nous vous remboursons.\n\nMotif : Article en rupture\n");
    expect(c.texte).not.toContain("rien à payer");
    expect(courrielCommande(maymar, du("annulee", { payee_en_ligne: true, annulation: { par: "appel" } }), liens).texte).toContain("Comme convenu au téléphone, votre commande CMD-2026-00042 est annulée");
  });
  test("annulée après son départ : que faire si le colis arrive ; perdu, il n'arrivera pas", () => {
    const lit = (cause: string | null) => courrielCommande(maymar, du("annulee", { annulation: { par: "boutique", partie: true, cause, motif: "Client injoignable" } }), liens).texte;
    expect(lit(null)).toContain("vous n'avez rien à payer.\n\nSi le colis arrive quand même, refusez-le.\n\nMotif : Client injoignable\n");
    expect(lit("perdue")).not.toContain("arrive quand même");
  });
  test("annulée en route : à sa demande, ou une avance déjà réglée qui lui revient (nadia N108)", () => {
    const lit = (x: object) => courrielCommande(maymar, du("annulee", x), liens).texte.replace(/[\u00a0\u202f]/g, " ");
    expect(lit({ annulation: { par: "demande" } })).toContain("À votre demande, votre commande CMD-2026-00042 est annulée : rien ne vous sera livré ni demandé.");
    const avance = lit({ annulation: { par: "boutique", motif: "Le colis n'est jamais arrivé" }, reglement: { moyen: "virement", regle_millimes: 20000, reste_millimes: 40000 } });
    expect(avance).toContain("Vous aviez déjà réglé 20,000 TND : nous vous rendons cet argent.\n\nMotif : Le colis n'est jamais arrivé\n");
    expect(avance).not.toContain("rien à payer");
    expect(lit({ payee_en_ligne: true, annulation: { par: "demande" } })).toContain("À votre demande, votre commande CMD-2026-00042 est annulée : elle ne vous sera pas livrée.");
  });
  test("annulée sans motif : pas de ligne « Motif »", () => {
    expect(courrielCommande(maymar, du("annulee"), liens).texte).not.toContain("Motif");
  });
  test("au client, la raison et « propulsée par SkanEcom »", () => {
    const { texte } = courrielCommande(maymar, du("recue"), liens);
    expect(texte).toContain("Vous recevez cet e-mail parce que vous avez commandé sur Maymar.");
    expect(texte.endsWith("Boutique propulsée par SkanEcom")).toBe(true);
  });
});

describe("courrielCommande — « Votre avoir »", () => {
  const avoir = (detail: unknown[]) => courrielCommande(maymar, du("avoir", { statut: "livree" }, { detail } as unknown as Partial<CourrielDu>), liens);
  test("la somme dans l'objet, le code, jusqu'à quand, et où le dépenser", () => {
    const c = avoir([{ code: "AVOIR-9EEFF9B1BF", montant_millimes: 60000, fin: "2027-10-12T10:00:00Z" }]);
    expect(c.sujet).toContain("60,000 TND");
    expect(c.texte).toContain("Avoir de 60,000 TND :\nCode : AVOIR-9EEFF9B1BF\nValable jusqu'au 12 octobre 2027.\n");
    expect(c.texte).toContain("donnez-le au magasin et au téléphone");
  });
  test("deux avoirs avant l'envoi : un seul e-mail, les deux codes, leur somme", () => {
    const c = avoir([{ code: "AVOIR-9EEFF9B1BF", montant_millimes: 60000, fin: null }, { code: "AVOIR-0123456789", montant_millimes: 15500, fin: null }]);
    expect(c.sujet).toContain("75,500 TND");
    expect(c.texte).toContain("Code : AVOIR-9EEFF9B1BF");
    expect(c.texte).toContain("Avoir de 15,500 TND :\nCode : AVOIR-0123456789");
    expect(c.texte).not.toContain("Valable jusqu'au");
  });
});

describe("courrielCommande — le bouton : le compte, ou le suivi par numéro", () => {
  test("une commande de la vitrine (avec compte) : « Voir ma commande » vers /compte, sans note", () => {
    const { texte } = courrielCommande(maymar, du("recue"), liens);
    expect(texte).toContain("Voir ma commande : https://maymar.tn/compte\n");
    expect(texte).not.toContain("gardez son numéro");
  });
  test("une commande saisie par l'équipe : « Suivre ma commande » vers /suivi, et la note du numéro", () => {
    const { texte } = courrielCommande(maymar, du("confirmee", { origine: "manuelle" }), liens);
    expect(texte).toContain("Suivre ma commande : https://maymar.tn/suivi\n");
    expect(texte).toContain("Pour la suivre, gardez son numéro, CMD-2026-00042, et le téléphone de la commande.");
  });
  test("sans adresse de la vitrine : pas de bouton", () => {
    expect(courrielCommande(maymar, du("recue"), { site: null, console: null }).texte).not.toContain("Voir ma commande");
  });
  test("livrée, avec l'invitation aux avis et un compte : le paragraphe et « Donner mon avis »", () => {
    const { texte } = courrielCommande(maymar, du("livree"), { ...liens, avis: true });
    expect(texte).toContain("Ce que vous en pensez aide le prochain acheteur à choisir");
    expect(texte).toContain("Donner mon avis : https://maymar.tn/compte\n");
    expect(texte).not.toContain("Voir ma commande");
  });
  test("livrée sans l'invitation aux avis : le bouton du compte, sans paragraphe d'avis", () => {
    const { texte } = courrielCommande(maymar, du("livree"), { ...liens, avis: false });
    expect(texte).not.toContain("Donner mon avis");
    expect(texte).not.toContain("Ce que vous en pensez");
    expect(texte).toContain("Voir ma commande : https://maymar.tn/compte");
  });
  test("livrée, une commande saisie par l'équipe : pas d'invitation aux avis (pas de compte où le donner)", () => {
    const { texte } = courrielCommande(maymar, du("livree", { origine: "manuelle" }), { ...liens, avis: true });
    expect(texte).not.toContain("Donner mon avis");
    expect(texte).toContain("Suivre ma commande : https://maymar.tn/suivi");
  });
  test("livrée, avis réglés mais sans adresse de la vitrine : ni paragraphe ni bouton", () => {
    const { texte } = courrielCommande(maymar, du("livree"), { site: null, console: null, avis: true });
    expect(texte).not.toContain("Ce que vous en pensez");
    expect(texte).not.toContain("Donner mon avis");
  });
});

describe("courrielCommande — à l'équipe de la boutique", () => {
  test("nouvelle commande : le sujet porte le total, la ville entre parenthèses", () => {
    const c = courrielCommande(maymar, du("equipe"), liens);
    expect(c.sujet).toBe("Nouvelle commande CMD-2026-00042 — 274,000 TND");
    expect(c.html).toContain("Amel Bouazizi (Tunis) vient de commander sur la vitrine.");
    expect(c.texte).toContain("Amel Bouazizi (Tunis) vient de commander sur la vitrine. Elle attend dans le backoffice.");
  });
  test("le bouton ouvre la commande dans le backoffice de la boutique", () => {
    expect(courrielCommande(maymar, du("equipe"), liens).texte)
      .toContain("L'ouvrir dans le backoffice : https://app.skanecom.tn/gestion/maymar/commandes/CMD-2026-00042");
  });
  test("un numéro de commande est encodé dans le lien", () => {
    expect(courrielCommande(maymar, du("equipe", { numero: "CMD/42 bis" }), liens).texte)
      .toContain("https://app.skanecom.tn/gestion/maymar/commandes/CMD%2F42%20bis");
  });
  test("sans ville : le nom seul", () => {
    const e = du("equipe", { livraison: { ligne1: null, ligne2: null, ville: null, gouvernorat: null, code_postal: null } });
    expect(courrielCommande(maymar, e, liens).texte).toContain("\nAmel Bouazizi vient de commander sur la vitrine.");
  });
  test("sans adresse du backoffice : pas de bouton", () => {
    expect(courrielCommande(maymar, du("equipe"), { site: liens.site, console: null }).texte).not.toContain("L'ouvrir dans le backoffice");
  });
  test("le récapitulatif et le paiement attendu sont là ; ni « propulsée par » ni note de suivi", () => {
    const { texte } = courrielCommande(maymar, du("equipe", { origine: "manuelle" }), liens);
    expect(texte).toContain("Total : 274,000 TND");
    expect(texte).toContain("Paiement :\nÀ la livraison, en espèces : 274,000 TND.");
    expect(texte).not.toContain("propulsée");
    expect(texte).not.toContain("gardez son numéro");
    expect(texte).toContain("réglage « Prévenir l'équipe par e-mail »");
  });
  test("annulée par le client : « Commande … annulée par le client », le stock est revenu", () => {
    const c = courrielCommande(maymar, du("equipe_annulee", { livraison: { ligne1: null, ligne2: null, ville: "Sousse", gouvernorat: "Sousse", code_postal: null } }), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 annulée par le client");
    expect(c.texte).toContain("Amel Bouazizi (Sousse) a annulé sa commande depuis son compte");
    expect(c.texte).toContain("le stock est revenu.");
  });
});

describe("corrigée par le client (…_corriger_commande)", () => {
  test("l'équipe lit la bonne adresse, et sait que l'ancienne est dans l'historique", () => {
    const c = courrielCommande(maymar, du("equipe_corrigee"), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 : adresse corrigée par le client");
    expect(c.texte).toContain("a corrigé le nom ou l'adresse de sa commande");
    expect(c.texte).toContain("/gestion/maymar/commandes/CMD-2026-00042");
  });
  test("à régler à une date convenue : « avant le », comme son suivi et son compte, jamais « le »", () => {
    const paie = (reglement: object) => /Paiement :\n(.*)/.exec(courrielCommande(maymar, du("confirmee", { statut: "confirmee", reglement } as never), liens).texte)?.[1]?.replace(/\s+/g, " ");
    expect(paie({ moyen: "virement", delai: null, echeance_le: "2026-12-31" })).toBe("274,000 TND, par virement, avant le 31 décembre 2026. Rien à payer au livreur.");
    expect(paie({ moyen: "cheque", delai: 30, echeance_le: null })).toBe("274,000 TND, par chèque, 30 jours après la livraison. Rien à payer au livreur.");
  });
  test("livrée à qui règle plus tard : la somme et la date, enfin connue ; réglée, ou payée à la remise : rien de plus", () => {
    const paie = (reglement: object | null) => /Paiement :\n(.*)/.exec(courrielCommande(maymar, du("livree", { statut: "livree", reglement } as never), liens).texte)?.[1]?.replace(/\s+/g, " ") ?? null;
    expect(paie({ moyen: "cheque", delai: 30, echeance_le: "2027-01-24" })).toBe("274,000 TND à régler par chèque, avant le 24 janvier 2027.");
    expect(paie({ moyen: "cheque", delai: 30, echeance_le: "2027-01-24", regle_millimes: 100_000, reste_millimes: 174_000 })).toBe("174,000 TND à régler par chèque, avant le 24 janvier 2027.");
    expect(paie({ moyen: "cheque", delai: 30, echeance_le: "2027-01-24", regle_millimes: 274_000, reste_millimes: 0 })).toBeNull();
    expect(paie({ moyen: "especes", delai: 0, echeance_le: null })).toBeNull();
    expect(paie(null)).toBeNull();
  });
});

describe("tourCourriels — un tour de la file", () => {
  test("la file illisible : rien ne part, l'erreur de la base est dite", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission refusée" } });
    expect(await tourCourriels("id-maymar")).toEqual({ partis: 0, essayes: 0, raison: null, erreur: "La file ne se lit pas : permission refusée" });
    expect(rpcs[0]).toEqual({ nom: "courriels_commandes_file", args: { p_boutique_id: "id-maymar", p_limite: 10 } });
  });
  test("sans boutique : toute la file, dix au plus ; une file vide ne fait rien", async () => {
    repondRpc = () => ({ data: [], error: null });
    expect(await tourCourriels()).toEqual({ partis: 0, essayes: 0, raison: null, erreur: null });
    expect(rpcs[0].args).toEqual({ p_boutique_id: null, p_limite: 10 });
  });
  test("une réponse qui n'est pas une liste, sans erreur : rien, et pas d'erreur", async () => {
    repondRpc = () => ({ data: { inattendu: true }, error: null });
    expect(await tourCourriels()).toEqual({ partis: 0, essayes: 0, raison: null, erreur: null });
  });
  test("deux e-mails d'une même boutique : son cadre est lu une fois, chacun part et est noté", async () => {
    const file = [du("recue", {}, { id: 11 }), du("confirmee", {}, { id: 12, a: ["amel@exemple.tn", "copie@maymar.tn"] })];
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: file, error: null } : { data: nom === "avis_invitation" ? false : null, error: null });
    const r = await tourCourriels(null);
    expect(r).toEqual({ partis: 2, essayes: 2, raison: null, erreur: null });
    expect(cadresLus).toEqual(["maymar"]);
    expect(rpcs.filter((x) => x.nom === "avis_invitation")).toEqual([{ nom: "avis_invitation", args: { p_boutique_id: "id-maymar" } }]);
    expect(envoyes.map((e) => e.a)).toEqual(["amel@exemple.tn", "amel@exemple.tn", "copie@maymar.tn"]);
    expect(envoyes[0]).toMatchObject({ nom: "Maymar", boutique: "id-maymar", nature: "commande", sujet: "Commande CMD-2026-00042 reçue — Maymar" });
    expect(rpcs.filter((x) => x.nom === "courriels_commandes_noter").map((x) => x.args)).toEqual([
      { p_id: 11, p_ok: true, p_erreur: null },
      { p_id: 12, p_ok: true, p_erreur: null },
    ]);
  });
  test("l'e-mail porte l'adresse de la vitrine (hôte principal) et celle du backoffice", async () => {
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("recue"), du("equipe", {}, { id: 2 })], error: null } : { data: null, error: null });
    await tourCourriels();
    expect(envoyes[0].texte).toContain("Voir ma commande : https://maymar.tn/compte");
    expect(envoyes[1].texte).toContain("L'ouvrir dans le backoffice : https://app.skanecom.tn/gestion/maymar/commandes/CMD-2026-00042");
  });
  test("une boutique sans domaine : pas de bouton vers la vitrine", async () => {
    cadreRendu = async (slug) => cadreDe(slug, null);
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("recue")], error: null } : { data: null, error: null });
    await tourCourriels();
    expect(envoyes[0].texte).not.toContain("Voir ma commande");
  });
  test("l'invitation aux avis réglée (la base répond true) : l'e-mail de livraison invite à donner son avis", async () => {
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("livree")], error: null } : { data: nom === "avis_invitation" ? true : null, error: null });
    await tourCourriels();
    expect(envoyes[0].texte).toContain("Donner mon avis : https://maymar.tn/compte");
  });
  test("une réponse de la base autre que true ne vaut pas invitation", async () => {
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("livree")], error: null } : { data: nom === "avis_invitation" ? "true" : null, error: null });
    await tourCourriels();
    expect(envoyes[0].texte).not.toContain("Donner mon avis");
  });
  test("deux boutiques : chaque cadre est lu une fois", async () => {
    const autre = du("recue", {}, { id: 3, boutique: { id: "id-dar-alia", slug: "dar-alia", nom: "Dar Alia" } });
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("recue"), autre, du("expediee", {}, { id: 4 })], error: null } : { data: null, error: null });
    const r = await tourCourriels();
    expect(r.partis).toBe(3);
    expect(cadresLus).toEqual(["maymar", "dar-alia"]);
    expect(envoyes[1].sujet).toBe("Commande CMD-2026-00042 reçue — Dar Alia");
  });
  test("un destinataire refusé : l'e-mail est noté manqué avec la raison, pas compté parti", async () => {
    reponseEnvoi = async (e) => (e.a === "copie@maymar.tn" ? { ok: false, raison: "Resend : HTTP 422" } : { ok: true });
    repondRpc = (nom) => (nom === "courriels_commandes_file"
      ? { data: [du("recue", {}, { id: 21, a: ["amel@exemple.tn", "copie@maymar.tn"] }), du("recue", {}, { id: 22 })], error: null }
      : { data: null, error: null });
    const r = await tourCourriels();
    expect(r).toEqual({ partis: 1, essayes: 2, raison: "Resend : HTTP 422", erreur: null });
    expect(rpcs.filter((x) => x.nom === "courriels_commandes_noter").map((x) => x.args)).toEqual([
      // … avec qui l'a reçu : le nouvel essai ne lui écrit plus.
      { p_id: 21, p_ok: false, p_erreur: "Resend : HTTP 422", p_partis: ["amel@exemple.tn"] },
      { p_id: 22, p_ok: true, p_erreur: null },
    ]);
  });
  test("une seconde demande arrivée pendant l'envoi : un tour de plus, aussitôt ; un échec, lui, attend son heure", async () => {
    let tours = 0;
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: tours++ < 2 ? [du("recue", {}, { id: 40 + tours })] : [], error: null }
      : { data: nom === "courriels_commandes_noter" ? tours === 1 : null, error: null });
    expect(await tourCourriels()).toEqual({ partis: 2, essayes: 2, raison: null, erreur: null });
    expect(tours).toBe(2);
    tours = 0;
    reponseEnvoi = async () => ({ ok: false, raison: "panne" });
    expect(await tourCourriels()).toEqual({ partis: 0, essayes: 1, raison: "panne", erreur: null });
    expect(tours).toBe(1);
  });
  test("une boutique introuvable ne lève pas : l'e-mail est noté manqué, la raison coupée à 300 caractères", async () => {
    cadreRendu = async () => { throw new Error(`Boutique maymar introuvable ou inactive ${"x".repeat(400)}`); };
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("recue", {}, { id: 31 })], error: null } : { data: null, error: null });
    const r = await tourCourriels();
    expect(r.partis).toBe(0);
    expect(r.essayes).toBe(1);
    expect(r.raison?.startsWith("Error: Boutique maymar introuvable ou inactive")).toBe(true);
    expect(r.raison).toHaveLength(300);
    expect(envoyes).toHaveLength(0);
    const note = rpcs.find((x) => x.nom === "courriels_commandes_noter");
    expect(note?.args).toEqual({ p_id: 31, p_ok: false, p_erreur: r.raison });
  });
  test("suspendue ou fermée, l'équipe finit ses commandes : l'e-mail part, sans inviter à donner un avis", async () => {
    cadreRendu = async (slug) => {
      if (!slug.endsWith("~ferme")) throw new Error(`Boutique ${slug} introuvable ou inactive`);
      return { ...cadreDe("maymar"), fermee: { etat: "suspendue", fraude: false } };
    };
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("livree")], error: null } : { data: nom === "avis_invitation" ? true : null, error: null });
    expect((await tourCourriels()).partis).toBe(1);
    expect(cadresLus).toEqual(["maymar", "maymar~ferme"]);
    expect(envoyes[0].sujet).toContain("Maymar");
    expect(envoyes[0].texte).toContain("https://maymar.tn/compte");
    expect(envoyes[0].texte).not.toContain("Donner mon avis");
  });
  test("envoyerCourrielsCommandes rend le nombre d'e-mails partis", async () => {
    repondRpc = (nom) => (nom === "courriels_commandes_file" ? { data: [du("recue"), du("livree", {}, { id: 2 })], error: null } : { data: null, error: null });
    expect(await envoyerCourrielsCommandes("id-maymar")).toBe(2);
    expect(rpcs[0].args).toEqual({ p_boutique_id: "id-maymar", p_limite: 10 });
  });
  test("envoyerCourrielsCommandes ne lève pas quand la file est illisible : zéro", async () => {
    repondRpc = () => ({ data: null, error: { message: "panne" } });
    expect(await envoyerCourrielsCommandes()).toBe(0);
  });
});

describe("ce qui suit la commande (…_demandes_client, …_client_prevenu, …_echange_contre)", () => {
  const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
  test("la boutique a changé la commande : quoi, avant, après, et le total du premier au dernier changement", () => {
    const m = courrielCommande(maymar, du("modifiee", {}, { detail: [
      { quoi: "adresse", avant: "12 rue de Marseille, Tunis", apres: "3 rue du Lac, Sfax", total_avant: 274000, total_apres: 277000 },
      { quoi: "magasin", avant: null, apres: "Sfax" }, { quoi: "inconnu", avant: "a", apres: "b" }, { quoi: "articles", avant: "x", apres: "x", total_avant: 277000, total_apres: 280000 }] }), liens);
    expect(m.sujet).toBe("Votre commande CMD-2026-00042 a changé — Maymar");
    const t = clair(m.texte);
    expect(t).toContain("Adresse : 12 rue de Marseille, Tunis → 3 rue du Lac, Sfax");
    expect(t).toContain("Magasin : Sfax");
    expect(t).toContain("Total : 274,000 TND → 280,000 TND");
    expect(courrielCommande(maymar, du("modifiee"), liens).texte).not.toContain("→");
    // Une remise accordée colis en route : « avant qu'elle parte » viendrait trop tard (alpha, Nadia N115).
    expect(courrielCommande(maymar, du("modifiee", { statut: "confirmee" }), liens).texte).toContain("Dites-le-nous avant qu'elle parte.");
    expect(courrielCommande(maymar, du("modifiee", { statut: "expediee" }), liens).texte).toContain("Ce n'est pas ce que vous aviez demandé ? Dites-le-nous tout de suite.");
  });
  test("corrigée par lui : une confirmation ; depuis le suivi par numéro, une alerte (bêta, Hajer H007)", () => {
    const m = (voie: string, suite: object[] = []) => courrielCommande(maymar, du("modifiee", {}, { detail: [
      { quoi: "contact", par: "client", voie, avant: "Hajer, +216 98 204 517", apres: "Hajer, +216 98 204 518" }, ...suite] } as unknown as Partial<CourrielDu>), liens);
    expect(m("compte").sujet).toContain("est corrigée");
    expect(m("compte").texte).toContain("C'est noté pour votre commande");
    expect(m("suivi").texte).toContain("vient d'être corrigée depuis « Suivre ma commande »");
    expect(m("suivi").texte).toContain("Contact : Hajer, +216 98 204 517 → Hajer, +216 98 204 518");
    // La boutique l'a changée aussi, avant l'envoi : c'est elle qui le dit.
    expect(m("suivi", [{ quoi: "adresse", avant: "a", apres: "b" }]).sujet).toContain("a changé");
  });
  test("livrée à quelqu'un d'autre : son nom et son numéro, pas ceux de qui a commandé (bêta, Slim S015)", () => {
    const c = du("expediee").commande;
    const m = courrielCommande(maymar, du("expediee", { livraison: { ...c.livraison, nom: "Zohra Mzali", telephone: "+21655310882" } }), liens);
    expect(m.texte).toContain("Zohra Mzali");
    expect(m.texte.replace(/[\u00a0\u202f]/g, " ")).toContain("55 310 882");
  });
  test("échangée contre moins cher : ce qui lui revient, et comment (bêta, Hajer H025)", () => {
    const c = { echange_de: "MAY-1", total_millimes: 0, sous_total_millimes: 79_000, frais_livraison_millimes: 0, remise_millimes: 79_000, rendu: { montant_millimes: 20_000, mode: "especes", code: null } };
    const enRoute = clair(courrielCommande(maymar, du("expediee", c), liens).texte);
    expect(enRoute).toContain("À vous rendre : 20,000 TND, en espèces, par le livreur.");
    expect(enRoute).toContain("99,000 TND");
    expect(clair(courrielCommande(maymar, du("livree", c), liens).texte)).toContain("Rendu : 20,000 TND");
    // Il règle plus tard : rien n'a été payé, rien ne lui est rendu, l'écart se déduit.
    const deduit = clair(courrielCommande(maymar, du("expediee", { ...c, rendu: { montant_millimes: 20_000, mode: "deduit", code: null } }), liens).texte);
    expect(deduit).toContain("20,000 TND d'écart sont déduits de ce que vous deviez.");
    expect(deduit).toContain("Couvert par l'ancienne pièce : − 79,000 TND");
    for (const faux of ["Rendu", "À vous rendre", "Payé avec", "99,000"]) expect(deduit).not.toContain(faux);
    // Une part déduite, le reste rendu.
    const mixte = clair(courrielCommande(maymar, du("expediee", { ...c, rendu: { montant_millimes: 20_000, deduit_millimes: 5_000, mode: "especes", code: null } }), liens).texte);
    expect(mixte).toContain("Couvert par l'ancienne pièce : − 94,000 TND");
    expect(mixte).toContain("À vous rendre : 15,000 TND\n");
    expect(mixte).toContain("5,000 TND d'écart sont déduits de ce que vous deviez. À vous rendre : 15,000 TND, en espèces, par le livreur.");
  });
  test("un échange : la livraison retenue sur l'écart n'est pas offerte, l'écart offert n'est pas payé", () => {
    const c = { echange_de: "MAY-1", total_millimes: 0, sous_total_millimes: 50_000, frais_livraison_millimes: 0, remise_millimes: 50_000, echange_credit_millimes: 56_000, rendu: { montant_millimes: 51_000, mode: "especes", code: null } };
    const retenue = clair(courrielCommande(maymar, du("expediee", c), liens).texte);
    expect(retenue).toContain("Livraison : 6,000 TND");
    expect(retenue).toContain("Payé avec l'ancienne pièce : − 107,000 TND");
    const offert = clair(courrielCommande(maymar, du("expediee", { ...c, sous_total_millimes: 150_000, remise_millimes: 150_000, echange_credit_millimes: 107_000, rendu: null }), liens).texte);
    expect(offert).toContain("Couvert par l'ancienne pièce : − 107,000 TND\nÉcart offert : − 43,000 TND\nTotal : 0,000 TND");
  });
  test("la boutique répond : ce qu'il disait, puis la réponse, sans le récapitulatif", () => {
    const { sujet, texte } = courrielCommande(maymar, du("reponse", {}, { detail: [{ genre: "retard", message: "On m'avait dit mercredi", reponse: "Pardon.\n\nIl passe demain." }, { genre: "retractation" }] }), liens);
    expect(sujet).toBe("Maymar vous répond — commande CMD-2026-00042");
    expect(texte).toContain("On m'avait dit mercredi");
    expect(texte).toContain("Il passe demain.");
    expect(texte).not.toContain("Sous-total");
    expect(courrielCommande(maymar, du("reponse"), liens).texte).toContain("CMD-2026-00042");
  });
  test("la boutique écrit la première : elle ne « répond » à rien (alpha, idée de Nadia)", () => {
    const { sujet, texte } = courrielCommande(maymar, du("reponse", {}, { detail: [{ genre: "boutique", message: null, reponse: "L'avez-vous bien reçu ?" }] }), liens);
    expect(sujet).toBe("Maymar vous écrit — commande CMD-2026-00042");
    expect(texte).toContain("Le message de Maymar");
    expect(texte).toContain("L'avez-vous bien reçu ?");
    expect(texte).not.toMatch(/répond|réponse|Vous nous disiez/);
    // Une réponse et un message dans le même e-mail : chacun son titre.
    const deux = courrielCommande(maymar, du("reponse", {}, { detail: [{ genre: "message", message: "Après 17 h ?", reponse: "Oui." }, { genre: "boutique", message: null, reponse: "Il passe jeudi." }] }), liens);
    expect(deux.sujet).toContain("vous répond");
    expect(deux.texte).toContain("La réponse de Maymar");
    expect(deux.texte).toContain("Le message de Maymar");
  });
  test("un client attend une réponse : l'équipe lit quoi, et ouvre la commande", () => {
    const m = courrielCommande(maymar, du("equipe_demande", {}, { detail: [{ genre: "echange", piece: "Valise · Noir", voulue: "Bleu", message: "Trop sombre" }] }), liens);
    expect(m.sujet).toBe("Commande CMD-2026-00042 : un échange demandé");
    expect(m.texte).toContain("Valise · Noir, contre : Bleu");
    expect(m.texte).toContain("Amel Bouazizi (Tunis)");
    expect(m.texte).toContain("https://app.skanecom.tn/gestion/maymar/commandes/CMD-2026-00042");
    // Sans ville, sans détail, sans adresse de backoffice : la phrase tient debout.
    const nu = courrielCommande(maymar, du("equipe_demande", { livraison: { ligne1: null, ligne2: null, ville: null, gouvernorat: null, code_postal: null } }, { detail: [{ genre: "x" }] }), { site: null, console: null });
    expect(nu.sujet).toBe("Commande CMD-2026-00042 : Un client attend votre réponse");
    expect(nu.texte).not.toContain("https://app");
    expect(courrielCommande(maymar, du("equipe_demande"), liens).sujet).toContain("Un client attend");
  });
  test("demandé au suivi sans se connecter : l'équipe appelle avant d'appliquer (clients N062)", () => {
    const m = courrielCommande(maymar, du("equipe_demande", {}, { detail: [{ genre: "a_corriger", message: "27 rue Ibn El Jazzar, 3100 Kairouan" }] }), liens);
    expect(m.sujet).toBe("Commande CMD-2026-00042 : une correction demandée au suivi");
    expect(m.texte).toContain("Commande d'Amel Bouazizi (Tunis) : une correction demandée au suivi, sans se connecter. Appelez le numéro de la commande avant de l'appliquer");
    expect(m.texte).toContain("La correction demandée");
    expect(m.texte).toContain("27 rue Ibn El Jazzar, 3100 Kairouan");
    expect(m.texte).toContain("Voir la demande");
    expect(courrielCommande(maymar, du("equipe_demande", {}, { detail: [{ genre: "a_annuler" }] }), liens).sujet).toBe("Commande CMD-2026-00042 : l'annulation demandée au suivi");
  });
  test("la note du client est dans « Nouvelle commande », avant l'adresse (alpha, nadia N073)", () => {
    const { texte } = courrielCommande(maymar, du("equipe", { note_client: "Avant jeudi svp !" }), liens);
    expect(texte.indexOf("Avant jeudi svp !")).toBeGreaterThan(0);
    expect(texte.indexOf("Avant jeudi svp !")).toBeLessThan(texte.indexOf("12 rue de Marseille"));
    expect(courrielCommande(maymar, du("equipe_annulee", { note_client: "Avant jeudi svp !" }), liens).texte).not.toContain("Avant jeudi");
  });
  test("la facture au nom d'une société, dite dès la commande reçue (alpha, clients N068)", () => {
    const facture = { societe: "Bâtiplus SARL", numero: null, remise_le: null };
    expect(courrielCommande(maymar, du("confirmee", { facture }), liens).texte).toContain("Facture demandée au nom de Bâtiplus SARL : la boutique vous la remet.");
    expect(courrielCommande(maymar, du("recue", { facture }), liens).texte).toContain("Facture demandée au nom de Bâtiplus SARL : la boutique vous la remet.");
    expect(courrielCommande(maymar, du("annulee", { facture }), liens).texte).not.toContain("Bâtiplus");
  });
  test("la note qu'il a laissée lui est redite, à la réception et à la confirmation seulement (alpha, clients N068)", () => {
    const lit = (ev: CourrielDu["evenement"]) => courrielCommande(maymar, du(ev, { note_client: "Je suis chez moi après 16 h.\n\nSonnez deux fois" }), liens).texte;
    for (const ev of ["recue", "confirmee"] as const) expect(lit(ev)).toContain("Votre précision :\nJe suis chez moi après 16 h.\nSonnez deux fois");
    for (const ev of ["expediee", "livree", "annulee"] as const) expect(lit(ev)).not.toContain("après 16 h");
  });
  test("la date finit par un point, pas deux : « ven. 22 janv. » (alpha, clients N068)", () => {
    expect(t.courriels.commande.prevue("entre le mer. 20 et le ven. 22 janv.")).toBe("Livraison prévue entre le mer. 20 et le ven. 22 janv.");
    expect(t.courriels.commande.prevue("entre le mar. 4 et le jeu. 6 mai")).toBe("Livraison prévue entre le mar. 4 et le jeu. 6 mai.");
  });
  test("un échange se dit échange, à chaque étape, avec la pièce à rendre et rien à payer", () => {
    const e = { echange_de: "CMD-2026-00007", remise_millimes: 267000, total_millimes: 0, frais_livraison_millimes: 0, a_rendre: [{ nom: "Valise cabine", libelle: "Noir", quantite: 1 }, { nom: "Trousse", libelle: null, quantite: 2 }] };
    const lit = (ev: CourrielDu["evenement"], c: Partial<Commande> = {}) => courrielCommande(maymar, du(ev, { ...e, ...c }), liens);
    expect(lit("confirmee").sujet).toBe("Votre échange CMD-2026-00042 se prépare — Maymar");
    expect(lit("confirmee").texte).toContain("1 × Valise cabine · Noir");
    expect(lit("confirmee").texte).toContain("2 × Trousse");
    expect(lit("confirmee").texte).toContain("Vous n'avez rien à payer.");
    expect(lit("confirmee").texte).toContain("Couvert par l'ancienne pièce");
    expect(lit("confirmee", { mode_livraison: "retrait" }).texte).toContain("Nous vous dirons quand venir la chercher.");
    expect(lit("expediee").sujet).toContain("est en route");
    const magasin = { nom: "Sfax", adresse: "Route de Tunis", ville: "Sfax", horaires: null, telephone: null } as unknown as Commande["magasin"];
    expect(lit("expediee", { mode_livraison: "retrait", magasin }).texte).toContain("vous attend à :");
    expect(lit("expediee", { mode_livraison: "retrait" }).sujet).toContain("vous attend");
    expect(lit("expediee", { mode_livraison: "retrait" }).texte).toContain("au magasin");
    expect(lit("livree").sujet).toBe("Votre échange CMD-2026-00042 : merci — Maymar");
    expect(lit("livree").texte).not.toContain("rien à payer");
    expect(lit("annulee").sujet).toContain("est annulé");
    expect(lit("confirmee", { total_millimes: 7000 }).texte).not.toContain("rien à payer");
  });
});

/* Le retard, le colis revenu, le remboursement annoncé puis annulé (…_messages_en_plus ; alpha, clients N071, point 8). */
describe("les nouvelles qui n'arrivaient pas", () => {
  const an = new Date().getUTCFullYear();
  test("en retard : la date annoncée, le colis, et rien à craindre s'il l'a déjà", () => {
    const c = courrielCommande(maymar, du("retard", { statut: "expediee", transporteur: "Aramex", numero_suivi: "TN123" }, { detail: [{ arrivee: `${an}-01-22` }] }), liens);
    expect(c.sujet).toBe("Commande CMD-2026-00042 en retard — Maymar");
    expect(c.texte).toContain("Votre commande CMD-2026-00042 devait arriver le 22 janvier : elle est en retard, et nous nous en excusons.");
    expect(c.texte).toContain("Vous l'avez déjà reçue ? Ne tenez pas compte de cet e-mail.");
    expect(c.texte).toContain("TN123");
    expect(c.texte).not.toContain("Sous-total");
    expect(courrielCommande(maymar, du("retard"), liens).texte).not.toContain("Aramex");
  });
  // Un client professionnel règle plus tard (…_rappel_echeance ; alpha, clients N080).
  test("l'échéance approche, ou est passée : la date, ce qui reste, comment, et quoi faire", () => {
    const reglement = { moyen: "cheque", delai: 30, echeance_le: "2027-03-10", regle_millimes: 10000, reste_millimes: 50000 } as unknown as Commande["reglement"];
    const lit = (ev: "echeance_bientot" | "echeance_passee", x: object = {}, p: object = {}) => {
      const c = courrielCommande(maymar, du(ev, { statut: "livree", mode_paiement: "echeance", reglement, ...x }, { detail: [{ echeance: "2027-03-10" }], ...p }), liens);
      return { sujet: c.sujet, texte: c.texte.replace(/[\u00a0\u202f]/g, " ") };
    };
    const avant = lit("echeance_bientot");
    expect(avant.sujet).toBe("À régler avant le 10 mars 2027 : commande CMD-2026-00042 — Maymar");
    expect(avant.texte).toContain("Votre commande CMD-2026-00042 se règle par chèque avant le 10 mars 2027. Il reste 50,000 TND à régler.");
    expect(avant.texte).toContain("Une question, ou besoin d'un délai ? Écrivez-nous.");
    expect(avant.texte).toContain("Vous venez de la régler ? Ne tenez pas compte de cet e-mail.");
    expect(avant.texte).not.toContain("Sous-total");
    expect(avant.texte).not.toContain("C'est la facture");
    const apres = lit("echeance_passee", { facture: { societe: "Abid SARL", numero: "2027-0012", remise_le: null } }, { boutique: { id: "b", slug: "maymar", nom: "Maymar", telephone: "+21671000000" } });
    expect(apres.sujet).toBe("Échéance du 10 mars 2027 passée : commande CMD-2026-00042 — Maymar");
    expect(apres.texte).toContain("devait être réglée par chèque avant le 10 mars 2027. Il reste 50,000 TND à régler.");
    expect(apres.texte).toContain("C'est la facture 2027-0012.");
    expect(apres.texte).toContain("Appelez-nous au +216 71 000 000.");
  });
  test("pas livrée : pourquoi, où est le colis, et comment la ravoir", () => {
    const lit = (x: object, p: object = {}) => courrielCommande(maymar, du("refusee", { statut: "refusee", ...x }, p), liens).texte.replace(/[\u00a0\u202f]/g, " ");
    expect(lit({ refus_origine: "injoignable" })).toContain("Le livreur n'a pas pu vous joindre. Le colis retourne à la boutique. Vous ne devez rien.");
    expect(lit({ refus_origine: "injoignable" })).toContain("Vous la voulez toujours ? Écrivez-nous depuis votre commande.");
    expect(lit({ refus_origine: "livreur", colis_perdu: true }, { boutique: { id: "b", slug: "maymar", nom: "Maymar", telephone: "+21671000000" } })).toContain("Vous la voulez toujours ? Appelez-nous au +216 71 000 000");
  });
  test("un remboursement annoncé, puis annulé : une erreur, dite comme telle", () => {
    const lit = (d: object) => courrielCommande(maymar, du("retour_annule", { statut: "livree" }, { detail: [d] }), liens);
    expect(lit({ montant_millimes: 35000, mode: "especes" }).sujet).toBe("Une erreur sur votre commande CMD-2026-00042 — Maymar");
    expect(lit({ montant_millimes: 35000, mode: "especes" }).texte).toContain("que 35,000 TND vous étaient rendus. Le retour avait été noté par erreur : il est annulé.");
    expect(lit({ montant_millimes: 35000, mode: "avoir", code: "AV-7K2" }).texte).toContain("un avoir de 35,000 TND. Son code, AV-7K2, ne marche plus.");
    expect(lit({ montant_millimes: 0, deduit_millimes: 12000, mode: "deduit" }).texte).toContain("que 12,000 TND étaient déduits de ce que vous nous devez.");
    expect(courrielCommande(maymar, du("retour_annule"), liens).texte).toContain("Le retour avait été noté par erreur");
  });
  test("annulée après son départ, payée en ligne : remboursée, et le colis à refuser s'il arrive", () => {
    const t = courrielCommande(maymar, du("annulee", { payee_en_ligne: true, annulation: { par: "boutique", partie: true, cause: "jamais_arrivee", motif: null } }), liens).texte;
    expect(t).toContain("nous vous remboursons");
    expect(t).toContain("Si le colis arrive quand même, refusez-le.");
  });
});

describe("la même histoire que dans son compte (relecture du 25/12/2026)", () => {
  const lit = (evenement: CourrielDu["evenement"], c: Partial<Commande> = {}, p: Partial<CourrielDu> = {}, l: Parameters<typeof courrielCommande>[2] = liens) =>
    courrielCommande(maymar, du(evenement, { statut: evenement, ...c }, p), l).texte.replace(/[\u00a0\u202f]/g, " ");
  const enRoute = { par: "boutique", partie: true, cause: "jamais_arrivee", motif: "Le colis n'est jamais arrivé" } as const;

  test("un échange annulé alors que la pièce est en route : elle était partie, il la refuse (constat 1)", () => {
    const echange = { echange_de: "CMD-2026-00007" };
    const route = courrielCommande(maymar, du("annulee", { ...echange, annulation: enRoute }), liens);
    expect(route.texte).toContain("L'échange sur votre commande CMD-2026-00007 est annulé : la nouvelle pièce n'est jamais arrivée.");
    expect(route.texte).toContain("Si le colis arrive quand même, refusez-le.");
    expect(route.texte).not.toContain("ne vous sera pas envoyée");
    expect(route.html).toContain("La nouvelle pièce était déjà partie.");
    // Plus rien à recevoir : ni adresse, ni bouton. Et la phrase dit déjà pourquoi : pas de motif en double.
    for (const mot of ["12 rue de Marseille", "Voir ma commande", "Motif"]) expect(route.texte).not.toContain(mot);
    const cause = (a: object) => lit("annulee", { ...echange, annulation: { ...enRoute, ...a } as Commande["annulation"] });
    expect(cause({ cause: "perdue" })).toContain("la nouvelle pièce s'est perdue ou abîmée en route.");
    expect(cause({ cause: "perdue" })).not.toContain("refusez-le");
    expect(cause({ cause: "plus_voulue", motif: null })).toContain("est annulé, comme vous l'avez demandé. La nouvelle pièce était déjà partie.");
    expect(cause({ cause: "autre", motif: "Adresse introuvable" })).toContain("Motif : Adresse introuvable");
    for (const x of [{ cause: null }, { cause: "une cause d'ailleurs" }]) expect(cause(x)).toContain("est annulé. La nouvelle pièce était déjà partie.");
    // Annulé avant de partir : la phrase d'avant, et toujours pas d'adresse.
    const avant = lit("annulee", { ...echange, annulation: { par: "boutique", motif: null } });
    expect(avant).toContain("la nouvelle pièce ne vous sera pas envoyée.");
    expect(avant).not.toContain("12 rue de Marseille");
    // L'équipe n'écrit pas de motif pour un échange : celui de la base ne se répète pas.
    for (const a of [{ par: "boutique", motif: "Échange annulé" }, { ...enRoute, cause: null, motif: "Échange annulé" }] as const) {
      expect(lit("annulee", { ...echange, annulation: a })).not.toContain("Motif");
    }
  });
  test("remboursée, avance rendue, avoir revenu : l'e-mail d'annulation le dit (constats 3 et 12)", () => {
    const annulation = { par: "boutique", motif: "Rupture" } as const;
    expect(lit("annulee", { annulation, remboursee: true })).toContain("Votre paiement en ligne vous a été remboursé.");
    expect(lit("annulee", { annulation, remboursee: true })).not.toContain("rien à payer");
    expect(lit("annulee", { annulation, avance_rendue_millimes: 40000 })).toContain("Les 40,000 TND que vous aviez réglés vous ont été rendus.");
    expect(lit("annulee", { annulation, avance_rendue_millimes: 10000, reglement: { mode: "virement", delai_jours: 30, regle_millimes: 30000 } as unknown as Commande["reglement"] }))
      .toContain("Sur les 40,000 TND que vous aviez réglés, 10,000 TND vous ont été rendus : nous vous rendons le reste.");
    expect(lit("annulee", { annulation, code_promo: "AVOIR-7K2", avoir_revenu_millimes: 107000 })).toContain("Les 107,000 TND de votre avoir AVOIR-7K2 sont revenus dessus");
  });
  test("un retour annulé dont une part était déduite : elle est de nouveau due (constat 4)", () => {
    const reglement = { mode: "virement", delai_jours: 30, regle_millimes: 60000, livree_le: "2026-12-25T09:00:00Z", echeance: "2027-01-24" } as unknown as Commande["reglement"];
    const mixte = lit("retour_annule", { statut: "livree", total_millimes: 107000, reglement }, { detail: [{ montant_millimes: 53000, deduit_millimes: 47000, mode: "virement" }] });
    expect(mixte).toContain("que 47,000 TND étaient déduits de ce que vous nous devez, et que 53,000 TND vous étaient rendus.");
    expect(mixte).toContain("Ces 47,000 TND sont de nouveau à régler");
    expect(mixte).not.toContain("Vous n'avez rien à faire");
    // Rien de déduit : rien à faire. Une commande sans règlement lu : « comme convenu », sans date inventée.
    expect(lit("retour_annule", { statut: "livree" }, { detail: [{ montant_millimes: 53000, mode: "virement" }] })).toContain("Vous n'avez rien à faire. Un doute ?");
    expect(lit("retour_annule", { statut: "livree" }, { detail: [{ deduit_millimes: 47000, mode: "deduit" }] })).toContain("Ces 47,000 TND sont de nouveau à régler, comme convenu.");
    expect(lit("retour_annule", { statut: "livree" }, { detail: [{ montant_millimes: 5000, deduit_millimes: 47000, mode: "avoir", code: "AV-7K2" }] })).toContain("un avoir de 5,000 TND. Son code, AV-7K2, ne marche plus.");
  });
  test("acheteur sans compte : le suivi par numéro, jamais un compte vide (constat 5)", () => {
    for (const evenement of ["recue", "confirmee", "expediee", "livree", "refusee"] as const) {
      const sans = lit(evenement, { compte: false }, {}, { ...liens, avis: true });
      expect(sans).toContain("Suivre ma commande : https://maymar.tn/suivi");
      expect(sans).toContain("gardez son numéro, CMD-2026-00042");
      expect(sans).not.toContain("/compte");
    }
    // Saisie par l'équipe pour un client qui a son compte : son compte. Une base d'avant ne le dit pas : la règle d'avant.
    expect(lit("recue", { compte: true, origine: "manuelle" })).toContain("Voir ma commande : https://maymar.tn/compte");
    expect(lit("recue")).toContain("https://maymar.tn/compte");
    expect(lit("recue", { origine: "manuelle" })).toContain("https://maymar.tn/suivi");
  });
  test("sans compte, une demande de SAV qui avance : pas de bouton vers « Mes demandes »", () => {
    const sav = (compte: boolean | undefined) => lit("sav", { statut: "livree", compte }, { detail: [{ sav: "SAV-00001", piece: "Disjoncteur 16 A", statut: "en_cours", avant: "nouvelle", issue: null }] });
    expect(sav(true)).toContain("/compte#mes-sav");
    expect(sav(undefined)).toContain("/compte#mes-sav");
    expect(sav(false)).not.toContain("/compte");
  });
  test("quelqu'un d'autre reçoit : le livreur l'appelle, et c'est à lui qu'elle est remise (constat 9)", () => {
    expect(lit("expediee", { autre_recoit: true, autre_appele: true })).toContain("Il appellera la personne qui reçoit avant de passer.");
    expect(courrielCommande(maymar, du("expediee", { autre_appele: true }), liens).html).toContain("Le livreur appellera la personne qui reçoit avant de passer.");
    // Sans son numéro, le livreur appelle bien l'acheteur.
    expect(lit("expediee", { autre_recoit: true })).toContain("Il vous appellera avant de passer.");
    expect(lit("expediee", { echange_de: "CMD-2026-00007", autre_appele: true })).toContain("Il appellera la personne qui reçoit avant de passer.");
    expect(lit("livree", { autre_recoit: true })).toContain("a été remise à la personne que vous aviez indiquée.");
    expect(lit("livree")).toContain("vous a été remise.");
    expect(lit("annulee", { annulation: enRoute, autre_recoit: true })).toContain("la personne qui reçoit doit le refuser : prévenez-la.");
    // Un échange suit la commande d'où il vient : la pièce va à la même personne.
    const echange = { echange_de: "CMD-2026-00007" };
    expect(lit("livree", { ...echange, autre_recoit: true })).toContain("La nouvelle pièce a été remise à la personne que vous aviez indiquée, à la place de celle de votre commande CMD-2026-00007.");
    expect(courrielCommande(maymar, du("livree", { ...echange, autre_recoit: true }), liens).html).not.toContain("vous a été remise");
    expect(lit("livree", echange)).toContain("La nouvelle pièce vous a été remise,");
  });
  test("annulée à sa demande, et le colis perdu : plus rien à refuser", () => {
    const demande = { par: "demande", partie: true, cause: "plus_voulue", motif: null } as const;
    expect(lit("annulee", { annulation: demande })).toContain("refusez-le");
    expect(lit("annulee", { annulation: demande, colis_perdu: true })).not.toContain("refusez-le");
  });
});

test("la facture faite dans la boutique s'ouvre depuis l'e-mail, par son lien", () => {
  const facture = { societe: null, numero: "F-2026-0007", remise_le: null, documents: [{ genre: "facture", numero: "F-2026-0007", jeton: "f".repeat(32), annulee: false, le: "2026-10-12" }] };
  const { texte } = courrielCommande(maymar, du("livree", { facture } as unknown as Partial<Commande>), liens);
  expect(texte).toContain("F-2026-0007");
  expect(texte).toContain("f".repeat(32));
});
