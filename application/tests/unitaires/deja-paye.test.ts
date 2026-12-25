import { afterAll, describe, expect, test } from "bun:test";
import type { CommandeSuivie } from "@/lib/commande";
import { messageFacture } from "@/lib/gestion/factures";
import { messageConfirmation, messagePrete } from "@/lib/gestion/libelles";
import { messageDejaPaye, messageReglement } from "@/lib/gestion/reglements";
import { phraseRecu } from "@/lib/gestion/recu";
import { phrasePaiement, type ContenuFacture } from "@/lib/factures";
import { fr } from "@/lib/i18n/fr";
import { commentReglee, direReglement, libelleMoyen, ouEnEstSaCommande, parMoyen, type ReglementConvenu } from "@/lib/reglement";

/* « Il a déjà payé » (…_il_a_deja_paye ; alpha, Nadia N113, clients N074) : une commande à payer à la remise, réglée
   avant. Ce que lisent le client, la facture, le reçu et l'équipe ; et le cadeau qu'il veut payer lui-même. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const avant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { pageDeFin } = await import("@/lib/page-de-fin");
const { quiRegle, rappelJePaie } = await import("@/lib/suites");
afterAll(() => {
  for (const k of ENV) if (avant[k] === undefined) delete process.env[k];
});

const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const prix = (m: number) => `${(m / 1000).toFixed(3).replace(".", ",")} TND`;
const paye = (plus: Partial<ReglementConvenu> = {}): ReglementConvenu =>
  ({ moyen: "virement", delai: 0, echeance_le: null, regle_millimes: 40_000, reste_millimes: 0, avance: true, a_rendre_millimes: 0, regle_le: "2027-03-01", regle_par: "virement", reference: "VIR 4471", ...plus });

describe("payée avant la remise, en mots", () => {
  test("quand et comment ; la référence, pour la facture et l'équipe", () => {
    expect(commentReglee(paye())).toBe("par virement, le 1er mars 2027");
    expect(commentReglee(paye(), true)).toBe("par virement, le 1er mars 2027 (VIR 4471)");
    expect(commentReglee(paye({ regle_par: "especes", reference: null }), true)).toBe("en espèces, le 1er mars 2027");
    // Payée en deux fois, de deux façons : le dernier jour, sans choisir un moyen.
    expect(commentReglee(paye({ regle_par: null, reference: null }), true)).toBe("le 1er mars 2027");
    // Tout est rendu : plus de jour.
    expect(commentReglee(paye({ regle_par: undefined, regle_le: undefined }))).toBe("");
    // Un client professionnel : ses mots d'avant, sans jour.
    expect(commentReglee({ moyen: "cheque", delai: 30, echeance_le: null, regle_millimes: 1 }, true)).toBe("par chèque");
    expect([libelleMoyen("carte"), parMoyen("carte")]).toEqual(["Carte", "par carte"]);
  });
  test("sa commande : réglée, ou ce qui manque se paie à la boutique, jamais au livreur", () => {
    expect(ouEnEstSaCommande(paye(), 40_000, prix)).toBe("réglée par virement, le 1er mars 2027");
    expect(direReglement(paye())).toBe("à la boutique");
    expect(ouEnEstSaCommande(paye({ reste_millimes: 15_000 }), 55_000, prix)).toBe("reste 15,000 TND à régler à la boutique");
  });
  test("la facture et le reçu disent le jour, le moyen et la référence", () => {
    const facture = { contenu: { commande: { numero: "DAR-1", mode_livraison: "domicile", sur_place: false }, taux: [], lignes: [],
      paiement: { mode: "echeance", paye: true, paye_par: null, reference: null, reglement: paye(), par_avoir_millimes: 0, avoir: null } } as unknown as ContenuFacture, total_millimes: 40_000, timbre_millimes: 0 };
    expect(clair(phrasePaiement(facture)!)).toBe("Réglée par virement, le 1er mars 2027 (VIR 4471).");
    expect(clair(phraseRecu({ total_millimes: 40_000, par_avoir_millimes: 0, mode_paiement: "echeance", statut_paiement: "paye", sur_place: false, mode_livraison: "domicile", reglement: paye() } as unknown as Parameters<typeof phraseRecu>[0], null, "1er mars 2027")))
      .toBe("Réglé par virement, le 1er mars 2027 (VIR 4471).");
    expect(clair(messageFacture({ genre: "facture", annulee_par: null, numero: "FA-2027-0001", commande: "DAR-1", total_millimes: 40_000, reglement: paye() } as unknown as Parameters<typeof messageFacture>[0], "Dar Ayadi", "https://x.tn/f")))
      .toContain("(40,000 TND, déjà payée)");
  });
  test("les messages prêts ne redemandent pas l'argent", () => {
    const c = { prenom: "Karim", boutique: "Dar Ayadi", numero: "DAR-1", totalMillimes: 40_000, articles: 1, ville: "Tunis" };
    expect(clair(messageConfirmation({ ...c, plusTard: { reste_millimes: 0, comment: "à la boutique" } }))).toContain("(1 article, rien à régler)");
    const magasin = { adresse: "3 rue de Rome", ville: "Tunis", horaires: null };
    expect(clair(messagePrete({ ...c, plusTard: { reste_millimes: 0, comptant: true, par: "" }, magasin }))).toContain("Rien à régler en la retirant");
    // Devenue plus chère depuis : ce qui manque, sans moyen convenu.
    expect(clair(messagePrete({ ...c, plusTard: { reste_millimes: 15_000, comptant: true, par: "" }, magasin }))).toContain("À régler en la retirant : 15,000 TND");
    expect(clair(messagePrete({ ...c, plusTard: { reste_millimes: 15_000, comptant: true, par: "par chèque" }, magasin }))).toContain("À régler en la retirant, par chèque : 15,000 TND");
  });
  test("un refus de la base se lit", () => {
    expect(messageReglement("en_ligne", "")).toContain("se paie en ligne");
    expect(messageReglement("echeance_avance", "")).toContain("« Règlement »");
    expect(messageReglement("change", "La somme a changé : 55,000 TND à payer maintenant. Relisez la commande")).toBe("La somme a changé : 55,000 TND à payer maintenant. Relisez la commande.");
  });
});

test("les refus de ce geste : la carte, jamais la traite ; et qui encaisse n'est pas que la direction", () => {
  expect(messageDejaPaye("moyen", "Rien à rendre sur une carte : il n'avait pas payé par carte")).toBe("Rien à rendre sur une carte : il n'avait pas payé par carte.");
  expect(messageDejaPaye("deja", "La commande DAR-1 : il n'y a plus rien à payer")).toBe("La commande DAR-1 : il n'y a plus rien à payer.");
  expect(messageDejaPaye("role", "Action réservée à l'équipe de la boutique (proprietaire, admin)")).toBe("Ce geste est à qui a noté ce paiement, ou à la direction.");
  expect(messageDejaPaye("echeance", "")).toContain("« Règlement »");
  expect(messageDejaPaye("lieu", "")).toContain("caisse");
  // Une page renvoyée après coup : le paiement a été défait depuis.
  expect(messageDejaPaye("defait", "Ce paiement avait été noté, puis défait. Rechargez la page pour en noter un autre")).toContain("puis défait");
});

describe("un cadeau, et « c'est moi qui paie »", () => {
  const x = { rappel: true, auCompte: false };
  const suivie = (plus: Partial<CommandeSuivie> = {}): CommandeSuivie =>
    ({ numero: "DAR-1", statut: "recue", cree_le: "2027-03-01T09:00:00Z", mode_paiement: "cod", mode_livraison: "domicile", total_millimes: 40_000, contact: { nom: "Karim Ayadi" }, livraison: { nom: "Rim Ayadi", telephone: "24555666" }, lignes: [], cadeau: true, ...plus }) as unknown as CommandeSuivie;
  const etapes = (c: CommandeSuivie) => pageDeFin(c, null, x as Parameters<typeof pageDeFin>[2]).suite.map((e) => [e.titre, clair(e.texte)]);
  test("la page de fin dit comment payer, et que la porte ne paiera pas", () => {
    const dit = etapes(suivie({ cadeau_je_paie: true }));
    expect(dit).toContainEqual(["Votre paiement", "Vous payez 40,000 TND avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen."]);
    expect(dit.at(-1)![1]).toBe("Une fois votre paiement reçu, le livreur remet le colis sans rien demander.");
    expect(etapes(suivie()).map(([t]) => t)).not.toContain("Votre paiement");
    // Confirmée, l'appel est passé : on ne lui dit plus de l'attendre.
    expect(etapes(suivie({ cadeau_je_paie: true, statut: "confirmee" }))).toContainEqual(["Votre paiement", "Vous payez 40,000 TND avant l'envoi : à la boutique, ou comme convenu avec elle. Rien de convenu ? Appelez-la."]);
  });
  test("livrée, à régler plus tard : la page de fin dit la date, comme le compte et l'e-mail", () => {
    const fin = (reglement: object | null) => clair(pageDeFin(suivie({ statut: "livree", etat: { statut: "livree", mode_livraison: "domicile" }, reglement } as never), null, x as Parameters<typeof pageDeFin>[2]).etat ?? "");
    expect(fin({ moyen: "virement", delai: 30, echeance_le: "2027-04-02" })).toBe("Livrée. Merci de votre confiance. 40,000 TND à régler par virement, avant le 2 avril 2027.");
    expect(fin(null)).toBe("Livrée. Merci de votre confiance.");
    // Avant la livraison, le même « avant le » : elle disait « le 2 avril » quand le suivi disait « avant le 2 avril ».
    expect(etapes(suivie({ statut: "confirmee", reglement: { moyen: "virement", delai: null, echeance_le: "2027-04-02" } } as never)).at(-1)![1]).toBe("Vous réglez 40,000 TND à la boutique, par virement, avant le 2 avril 2027.");
  });
  test("au suivi, au compte et dans ses e-mails : ce qu'il lui reste à faire, et ce qui arrive sinon", () => {
    const dit = (statut: string, plus: object = {}) => { const r = rappelJePaie({ statut, total_millimes: 40_000, je_paie: true, ...plus }); return r && clair(r); };
    expect(dit("recue")).toBe("Vous payez 40,000 TND avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen.");
    expect(dit("confirmee", { autre_recoit: true })).toEndWith("Rien de convenu ? Appelez-la. Sans votre paiement, le livreur le demande à la personne qui reçoit.");
    expect(dit("confirmee")).toEndWith("Sinon, vous réglez au livreur.");
    // Payée, partie, ou jamais cochée : la base ne le dit pas (private.dit_a_l_acheteur), l'écran non plus.
    expect(dit("confirmee", { je_paie: false })).toBeNull();
    expect(rappelJePaie({ total_millimes: 40_000 })).toBeNull();
  });
  test("à la remise : le suivi et le compte disent qui règle, comme l'e-mail et le SMS", () => {
    const qui = (c: object) => quiRegle({ mode_livraison: "domicile", a_la_remise: true, ...c });
    expect(qui({})).toBe("à régler au livreur");
    expect(qui({ autre_recoit: true })).toBe("à régler par la personne qui reçoit");
    expect(qui({ mode_livraison: "retrait" })).toBe("à régler au retrait");
    expect(qui({ a_la_remise: false, autre_recoit: true })).toBeNull();
  });
  test("dans le tunnel : la somme quand on la connaît", () => {
    expect(fr.cadeau.jePaieComment("40,000 TND")).toStartWith("Vous payez 40,000 TND avant l'envoi : passez à la boutique, ou attendez son appel");
    expect(fr.cadeau.jePaieComment(null)).toStartWith("Vous payez votre commande avant l'envoi");
  });
});
