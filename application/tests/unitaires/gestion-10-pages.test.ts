import { afterAll, describe, expect, test } from "bun:test";
import type { Cadre, CadreBrut, Zone } from "@/lib/boutique";

/* Les pages de la boutique au backoffice : les modèles proposés à une
   boutique qui n'en a pas (composés de SES réglages, jamais inventés), les
   pages automatiques et leurs réglages, les refus de la base. Le cadre est
   le vrai (cadreDe), nourri d'une boutique de démonstration ; le client
   Supabase de lecture exige ses deux variables à l'import. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { cadreDe } = await import("@/lib/boutique");
const { PEUT_ECRIRE, cadreDeGestion, messagePage, modelesDePages, pagesAutomatiques, slugDe } = await import("@/lib/gestion/pages");
const { slugDe: slugDeForme } = await import("@/lib/pages-forme");

afterAll(() => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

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
const zone = (min: number, max: number): Zone => ({ nom_fr: "Grand Tunis", nom_ar: null, frais_millimes: 7000, delai_jours_min: min, delai_jours_max: max });
const AVEC_DELAI = { zones: [zone(2, 4)] };
const RETRAIT = { "retrait.adresse": "12 rue de la Liberté", "retrait.ville": "Sfax", "retrait.horaires": "Du lundi au samedi, 9 h – 19 h" };
const corps = (c: Cadre, cle: string) => modelesDePages(c).find((m) => m.cle === cle)!.corps;

describe("les questions : « une erreur dans ma commande, ou je veux l'annuler ? » suit les réglages (N014)", () => {
  const q = (reglages: Record<string, unknown>) => corps(cadreDe(brut(reglages)), "questions").split("### ").find((x) => x.startsWith("Une erreur"))!;
  test("d'origine : l'adresse se corrige, l'annulation se dit à l'appel de confirmation", () => {
    expect(q({})).toContain("Le nom, le téléphone et l'adresse se corrigent dans « Mes commandes »");
    expect(q({})).toContain("dites-le-nous quand nous vous appelons");
  });
  test("un téléphone : on appelle ; l'annulation en ligne allumée : elle s'annule là", () => {
    expect(q({ "contact.telephone": "71 234 567" })).toContain("Pour l'annuler, ou pour le reste, appelez-nous");
    const deux = q({ "contact.telephone": "71 234 567", "commande.annulation_client": true });
    expect(deux).toContain("Elle s'annule aussi dans « Mes commandes »");
    expect(deux).toContain("Pour le reste, appelez-nous");
  });
  test("correction éteinte, confirmation d'office, sans contact : rien n'est promis", () => {
    const c = corps(cadreDe(brut({ "commande.correction_client": false, "commande.mode_confirmation": "automatique" })), "questions");
    expect(c).not.toContain("Une erreur dans ma commande");
  });
});

describe("PEUT_ECRIRE et messagePage", () => {
  test("seuls le propriétaire et l'administrateur écrivent les pages", () => {
    expect(PEUT_ECRIRE).toEqual(["proprietaire", "admin"]);
    expect(messagePage("role", "x")).toBe("Seuls le propriétaire et l'administrateur écrivent les pages.");
  });

  test("une page modifiée entre-temps : recharger, après avoir copié son texte", () => {
    expect(messagePage("version", "x")).toContain("copiez d'abord votre texte, pour ne pas le perdre");
  });

  test("l'ordre des pages a changé : la liste à jour", () => {
    expect(messagePage("ordre", "x")).toBe("La liste des pages a changé entre-temps : la voici à jour, recommencez.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messagePage("slug", "Adresse déjà prise")).toBe("Adresse déjà prise");
    expect(messagePage(undefined, "Erreur")).toBe("Erreur");
  });

  test("slugDe est celui des pages de la vitrine (lib/pages-forme)", () => {
    expect(slugDe).toBe(slugDeForme);
  });
});

describe("cadreDeGestion — le cadre lu pour l'équipe (public.gestion_cadre)", () => {
  const sb = (reponse: { data: unknown; error: { message: string } | null }, appels: unknown[] = []) =>
    ({ rpc: async (nom: string, args: unknown) => { appels.push({ nom, args }); return reponse; } }) as never;

  test("appelle gestion_cadre pour la boutique et compose le cadre", async () => {
    const appels: unknown[] = [];
    const c = await cadreDeGestion(sb({ data: brut({ "livraison.frais_fixes_millimes": 7000 }), error: null }, appels), "b1");
    expect(appels).toEqual([{ nom: "gestion_cadre", args: { p_boutique_id: "b1" } }]);
    expect(c?.boutique.nom).toBe("Maymar");
    expect(c?.fraisMillimes).toBe(7000);
  });

  test("rien rendu (boutique inconnue) : null", async () => {
    expect(await cadreDeGestion(sb({ data: null, error: null }), "b1")).toBeNull();
  });

  test("une erreur de la base lève « Boutique illisible »", async () => {
    await expect(cadreDeGestion(sb({ data: null, error: { message: "permission denied" } }), "b1")).rejects.toThrow("Boutique illisible : permission denied");
  });
});

describe("modelesDePages — trois modèles, composés des réglages", () => {
  test("Questions fréquentes, Livraison et retours, À propos — avec leur adresse et leur genre", () => {
    const m = modelesDePages(cadreDe(brut()));
    expect(m.map((x) => [x.cle, x.slug, x.genre, x.titre])).toEqual([
      ["questions", "questions-frequentes", "questions", "Questions fréquentes"],
      ["livraison", "livraison-et-retours", "texte", "Livraison et retours"],
      ["a-propos", "a-propos", "texte", "À propos"],
    ]);
    for (const x of m) expect(x.resume.endsWith(".")).toBe(true);
  });

  test("les questions sont des titres « ### … ? », séparés d'une ligne vide", () => {
    const q = corps(cadreDe(brut({}, AVEC_DELAI)), "questions");
    const titres = q.split("\n").filter((l) => l.startsWith("###"));
    expect(titres.length).toBeGreaterThanOrEqual(5);
    for (const t of titres) expect(t).toMatch(/^### .+ \?$/);
    expect(q).not.toContain("\n\n\n");
  });

  test("paiement à la livraison et rappel : « Comment payer ? » et « Vous m'appelez avant d'expédier ? »", () => {
    const q = corps(cadreDe(brut({}, AVEC_DELAI)), "questions");
    expect(q).toContain("### Comment payer ?\nEn espèces, à la main du livreur. Aucune carte n'est demandée.");
    expect(q).toContain("### Vous m'appelez avant d'expédier ?\nUn appel confirme l'adresse et la disponibilité avant la préparation du colis.");
  });

  test("le délai et les frais viennent des zones et du tarif fixe", () => {
    const q = corps(cadreDe(brut({ "livraison.frais_fixes_millimes": 7000 }, AVEC_DELAI)), "questions");
    expect(q).toContain("### Quels sont les délais de livraison ?\nLivré en 2 à 4 jours ouvrés, partout en Tunisie. Toute la Tunisie — frais fixes de 7,000 TND.");
  });

  test("sans paiement à la livraison : ni « Comment payer ? », ni rappel, ni section Paiement", () => {
    const c = cadreDe(brut({ "paiement.cod_actif": false }, AVEC_DELAI));
    expect(corps(c, "questions")).not.toContain("Comment payer");
    expect(corps(c, "questions")).not.toContain("Vous m'appelez");
    expect(corps(c, "livraison")).not.toContain("## Paiement");
    expect(corps(c, "a-propos")).not.toContain("Paiement à la livraison");
  });

  test("confirmation automatique (sans appel) : pas de question sur l'appel", () => {
    const c = cadreDe(brut({ "commande.mode_confirmation": "automatique" }, AVEC_DELAI));
    expect(corps(c, "questions")).not.toContain("Vous m'appelez");
    expect(corps(c, "livraison")).not.toContain("Un appel confirme");
  });

  test("sans zone de délai : pas de question sur les délais, et « Partout en Tunisie. » en tête de la livraison", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000 }));
    expect(corps(c, "questions")).not.toContain("Quels sont les délais");
    expect(corps(c, "livraison")).toStartWith("## Livraison\n\nPartout en Tunisie. Toute la Tunisie — frais fixes de 7,000 TND.");
  });

  test("le refus au livreur et le suivi sans compte sont toujours là", () => {
    const q = corps(cadreDe(brut()), "questions");
    expect(q).toContain("### Puis-je refuser le colis ?\nSi l'article ne convient pas, refusez-le au livreur. Rien n'est dû.");
    expect(q).toContain("[Suivre ma commande](/suivi) — sans compte.");
  });

  test("la livraison offerte n'est redite que si le texte des frais ne la dit pas déjà", () => {
    const c = cadreDe(brut({ "livraison.frais_fixes_millimes": 7000, "livraison.seuil_gratuite_millimes": 300000 }, AVEC_DELAI));
    expect(corps(c, "questions")).toContain("frais fixes de 7,000 TND, offerts dès 300,000 TND d'achat.");
    expect(corps(c, "questions")).not.toContain("Livraison offerte dès");
    const sansTexteDeFrais: Cadre = { ...c, livraison: { ...c.livraison, frais: null } };
    expect(corps(sansTexteDeFrais, "questions")).toContain("Livré en 2 à 4 jours ouvrés, partout en Tunisie. Livraison offerte dès 300,000 TND d'achat.");
    expect(corps(sansTexteDeFrais, "livraison")).toContain("Livré en 2 à 4 jours ouvrés, partout en Tunisie. Livraison offerte dès 300,000 TND d'achat.");
  });

  test("la rétractation : dix jours ouvrables par défaut (loi n° 2000-83), frais de retour à la charge du client", () => {
    const q = corps(cadreDe(brut()), "questions");
    expect(q).toContain("### Puis-je retourner un article ?\nVous pouvez vous rétracter dans les 10 jours ouvrables qui suivent la réception (loi n° 2000-83)");
    expect(q).toContain("les frais de retour sont à votre charge.");
  });

  test("une rétractation plus longue et des retours offerts se lisent tels que réglés", () => {
    const c = cadreDe(brut({ "legal.retractation_jours": 14, "legal.retour_frais": "boutique" }));
    expect(corps(c, "livraison")).toContain("dans les 14 jours ouvrables");
    expect(corps(c, "livraison")).toContain("les frais de retour sont offerts par la boutique.");
  });

  test("moins de dix jours n'est pas légal : on en dit dix", () => {
    expect(corps(cadreDe(brut({ "legal.retractation_jours": 3 })), "questions")).toContain("dans les 10 jours ouvrables");
  });

  test("la politique de retour de la boutique précède la rétractation", () => {
    const c = cadreDe(brut({}, { theme: { textes: { politique_retour_fr: "Échange possible sous 30 jours" } } }));
    expect(corps(c, "questions")).toContain("### Puis-je retourner un article ?\nÉchange possible sous 30 jours. Vous pouvez vous rétracter");
    expect(corps(c, "livraison")).toContain("## Retours\nÉchange possible sous 30 jours. Vous pouvez vous rétracter");
  });

  test("des délais qui ne valent pas partout : zone par zone, jamais « partout en Tunisie » (N034)", () => {
    const zones = [{ nom_fr: "Sahel", nom_ar: null, frais_millimes: 5000, delai_jours_min: 1, delai_jours_max: 2, gouvernorats: ["Sousse", "Monastir", "Mahdia"] }];
    const c = cadreDe(brut({}, { zones, hors_zone: true }));
    const q = corps(c, "questions");
    expect(q).toContain("### Quels sont les délais de livraison ?\n- Sousse, Monastir, Mahdia : 1 à 2 jours ouvrés\n\nPour une autre région, demandez-nous.");
    expect(q).not.toContain("jours ouvrés, partout en Tunisie");
    expect(corps(c, "livraison")).toContain("## Livraison\n\n- Sousse, Monastir, Mahdia : 1 à 2 jours ouvrés\n\nPour une autre région, demandez-nous.");
    const complet = cadreDe(brut({ "livraison.delai_ailleurs": "2-4" }, { zones, hors_zone: true }));
    expect(corps(complet, "questions")).toContain("Livré en 1 à 4 jours ouvrés, partout en Tunisie.");
  });

  test("avec le retrait en magasin : la ville, l'adresse, le délai et les horaires", () => {
    const c = cadreDe(brut(RETRAIT, AVEC_DELAI, ["retrait_magasin"]));
    const q = corps(c, "questions");
    expect(q).toContain("### Puis-je retirer ma commande au magasin ?\nOui, gratuitement, au magasin de Sfax (12 rue de la Liberté) : ");
    expect(q).toContain("sous 24 heures. Horaires : Du lundi au samedi, 9 h – 19 h.");
    expect(corps(c, "livraison")).toContain("## Retrait en magasin\nGratuit, au magasin de Sfax (12 rue de la Liberté) : ");
  });

  test("un délai de retrait de 48 heures se dit en jours", () => {
    const c = cadreDe(brut({ ...RETRAIT, "retrait.delai_heures": 48 }, {}, ["retrait_magasin"]));
    expect(corps(c, "questions")).toContain("sous 2 jours.");
  });

  test("sans horaires, pas de « Horaires : »", () => {
    const c = cadreDe(brut({ "retrait.adresse": "12 rue de la Liberté", "retrait.ville": "Sfax" }, {}, ["retrait_magasin"]));
    expect(corps(c, "questions")).not.toContain("Horaires");
  });

  test("sans le module de retrait : ni question ni section sur le magasin", () => {
    const c = cadreDe(brut(RETRAIT));
    expect(corps(c, "questions")).not.toContain("magasin");
    expect(corps(c, "livraison")).not.toContain("Retrait en magasin");
  });

  test("« au magasin de Sfax (…) : prête sous 24 heures » — le délai suit un deux-points au milieu de la phrase, sans majuscule", () => {
    // Avant : « …au magasin de Sfax (12 rue de la Liberté) : Prête sous 24 heures. » (t.commande.pretSous, écrit pour
    // ouvrir une phrase, est collé après « : » ; partout ailleurs — Rassurances, Pied, Tunnel, merci — il suit un point).
    const c = cadreDe(brut(RETRAIT, {}, ["retrait_magasin"]));
    expect(corps(c, "questions")).toContain("(12 rue de la Liberté) : prête sous 24 heures.");
    expect(corps(c, "livraison")).toContain("(12 rue de la Liberté) : prête sous 24 heures.");
    const enJours = cadreDe(brut({ ...RETRAIT, "retrait.delai_heures": 48 }, {}, ["retrait_magasin"]));
    expect(corps(enJours, "questions")).toContain("(12 rue de la Liberté) : prête sous 2 jours.");
    expect(corps(enJours, "livraison")).toContain("(12 rue de la Liberté) : prête sous 2 jours.");
  });

  test("avec le SAV et une garantie de 12 mois : la question de la garantie, et l'engagement", () => {
    const c = cadreDe(brut({ "sav.garantie_mois": 12 }, {}, ["sav"]));
    expect(corps(c, "questions")).toContain("### Mes articles sont-ils garantis ?\nGarantie 12 mois. Un souci ? Signalez-le depuis « Mes commandes » : la boutique vous rappelle. Le détail : [Garantie et SAV](/garantie-et-sav).");
    expect(corps(c, "a-propos")).toContain("- Garantie 12 mois");
  });

  test("un SAV sans durée de garantie (0 mois) n'annonce pas de garantie", () => {
    const c = cadreDe(brut({}, {}, ["sav"]));
    expect(corps(c, "questions")).not.toContain("garantis");
    expect(corps(c, "a-propos")).not.toContain("Garantie");
  });

  test("À propos : un canevas à compléter, au nom de la boutique, sans résumé", () => {
    const a = corps(cadreDe(brut({}, AVEC_DELAI)), "a-propos");
    expect(a).toStartWith("Présentez Maymar en deux phrases : ce que vous vendez, et pourquoi on peut vous faire confiance.");
    expect(a).toContain("## Notre histoire\n\nRacontez ici comment tout a commencé");
    expect(a).toContain("## Nos engagements\n\n- Paiement à la livraison, partout en Tunisie\n- Livré en 2 à 4 jours ouvrés\n- Refus possible à la remise");
  });

  test("À propos : le résumé de la boutique, s'il existe, ouvre la page", () => {
    const c = cadreDe(brut({}, { theme: { textes: { resume_fr: "Maroquinerie de voyage à Sfax depuis 1998." } } }));
    expect(corps(c, "a-propos")).toStartWith("Maroquinerie de voyage à Sfax depuis 1998.\n\n## Notre histoire");
  });

  test("le détail renvoie aux conditions de vente", () => {
    expect(corps(cadreDe(brut()), "livraison")).toEndWith("Le détail : les [conditions de vente](/conditions-de-vente).");
  });
});

describe("pagesAutomatiques — les pages qu'on ne rédige pas, et où les régler", () => {
  test("une boutique simple : conditions, mentions, confidentialité, contact, suivi", () => {
    const c = cadreDe(brut({ "contact.telephone": "+216 71 234 567" }));
    const p = pagesAutomatiques(c, "maymar");
    expect(p.map((x) => x.chemin)).toEqual(["/conditions-de-vente", "/mentions-legales", "/confidentialite", "/contact", "/suivi"]);
  });

  test("les pages légales se règlent dans les informations légales ; le contact dans Contact ; le suivi nulle part", () => {
    const p = pagesAutomatiques(cadreDe(brut({ "contact.whatsapp": "21655666777" })), "maymar");
    const reglages = Object.fromEntries(p.map((x) => [x.titre, x.reglages]));
    expect(reglages).toEqual({
      "Conditions de vente": "/gestion/maymar/reglages/legal",
      "Mentions légales": "/gestion/maymar/reglages/legal",
      "Confidentialité": "/gestion/maymar/reglages/legal",
      Contact: "/gestion/maymar/reglages/contact",
      "Suivre ma commande": null,
    });
  });

  test("avec le SAV : la page Garantie et SAV, réglée dans le service client", () => {
    const p = pagesAutomatiques(cadreDe(brut({}, {}, ["sav"])), "dar-alia");
    expect(p.find((x) => x.chemin === "/garantie-et-sav")).toEqual({
      titre: "Garantie et SAV", chemin: "/garantie-et-sav", source: "La garantie annoncée et la marche à suivre pour un souci.", reglages: "/gestion/dar-alia/reglages/service#t-sav",
    });
  });

  test("sans aucun moyen de contact, pas de page Contact (elle serait vide)", () => {
    expect(pagesAutomatiques(cadreDe(brut()), "maymar").map((x) => x.chemin)).not.toContain("/contact");
  });

  test("un e-mail légal, une adresse ou un magasin suffisent à ouvrir la page Contact", () => {
    expect(pagesAutomatiques(cadreDe(brut({ "legal.email": "contact@maymar.tn" })), "maymar").map((x) => x.chemin)).toContain("/contact");
    expect(pagesAutomatiques(cadreDe(brut({ "legal.adresse": "Route de Tunis, Sfax" })), "maymar").map((x) => x.chemin)).toContain("/contact");
    expect(pagesAutomatiques(cadreDe(brut(RETRAIT, {}, ["retrait_magasin"])), "maymar").map((x) => x.chemin)).toContain("/contact");
  });

  test("sans cadre (illisible), la page Contact est montrée par prudence, sans SAV", () => {
    expect(pagesAutomatiques(null, "maymar").map((x) => x.chemin)).toEqual(["/conditions-de-vente", "/mentions-legales", "/confidentialite", "/contact", "/suivi"]);
  });

  test("chaque page dit d'où vient son texte, en une phrase", () => {
    for (const p of pagesAutomatiques(null, "maymar")) expect(p.source).toMatch(/\.$/);
  });
});
