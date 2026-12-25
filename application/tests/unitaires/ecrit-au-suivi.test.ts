import { afterAll, describe, expect, test } from "bun:test";
import type { CourrielDu } from "@/lib/courriels/commandes";
import type { Marque } from "@/lib/courriels/modele";
import { phraseAvant, type AvantDePartir } from "@/lib/gestion/avant-de-partir";
import { fr } from "@/lib/i18n/fr";
import { partieDuCompte, peutDirePasMoi, phraseAnnulee, phraseChangement, phraseDemande, redemandee, type DemandeDite, type GenreDemande } from "@/lib/suites";

/* Avec le numéro de commande de Ridha et son téléphone, quelqu'un a écrit « Finalement annulez tout » au suivi, sans se
   connecter. Son compte disait « vous avez écrit à la boutique », et ni l'e-mail ni la notification de la commerçante ne
   disaient d'où venait le mot (alpha, clients N079 ; Nadia N114). La voie se dit partout, et jamais « vous » au suivi. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { courrielCommande } = await import("@/lib/courriels/commandes");
const { texteMessage, detailMessage } = await import("@/lib/messages/commandes");
const { contenuNotification } = await import("@/lib/notifications");
afterAll(() => {
  for (const k of ENV) if (envAvant[k] === undefined) delete process.env[k];
});

const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const demande = (genre: GenreDemande, plus: Partial<DemandeDite> = {}): DemandeDite =>
  ({ genre, message: null, cree_le: "2027-03-01T09:00:00Z", traitee_le: null, issue: null, reponse: null, piece: "Coffret du Sahel", voulue: "Grand", echange: null, voie: "suivi", ...plus });
const dit = (genre: GenreDemande, plus: Partial<DemandeDite> = {}) => clair(phraseDemande(demande(genre, plus)));

describe("dans son compte : jamais « vous » pour ce qui s'est écrit au suivi", () => {
  test("un message : où il a été laissé, et quoi faire si ce n'est pas lui", () => {
    expect(dit("message")).toBe("Le 1er mars, un message a été laissé au suivi, sans se connecter. La boutique ne l'a pas encore lu. Si ce n'est pas vous, dites-le à la boutique.");
    expect(dit("message", { traitee_le: "2027-03-01T10:00:00Z" })).toBe("Le 1er mars, un message a été laissé au suivi, sans se connecter. Si ce n'est pas vous, dites-le à la boutique.");
    expect(dit("message", { voie: "compte" })).toBe("Le 1er mars, vous avez écrit à la boutique. Elle ne l'a pas encore lu.");
    // Une base d'avant ne dit pas la voie : comme avant.
    expect(dit("message", { voie: undefined })).toBe("Le 1er mars, vous avez écrit à la boutique. Elle ne l'a pas encore lu.");
  });
  test("« Je n'en veux plus », « Ce colis tarde », une annulation, une correction, un échange : pareil", () => {
    for (const genre of ["relance", "non_recue", "retard", "plus_voulue", "a_corriger", "a_annuler", "echange"] as const) {
      const p = dit(genre);
      expect(p).toContain("au suivi, sans se connecter");
      expect(p).toEndWith("Si ce n'est pas vous, dites-le à la boutique.");
      expect(p).not.toMatch(/vous avez (dit|écrit|demandé|relancé)/);
    }
    expect(dit("echange", { issue: "acceptee", traitee_le: "2027-03-01T10:00:00Z", echange: "CMD-2027-00090" })).toContain("suivez-le sous le numéro CMD-2027-00090");
    expect(dit("a_annuler", { issue: "acceptee", traitee_le: "2027-03-01T10:00:00Z" })).toContain("C'est fait.");
    expect(clair(phraseDemande(demande("relance"), "ici", false))).toContain("demander l'annulation");
  });
  test("il y a répondu depuis son compte : le message dit qu'une partie vient du suivi", () => {
    const message = "Finalement annulez tout, merci.\n(Depuis le compte) Ce n'est pas moi.";
    // Il vient de le dire : on ne lui redemande pas « si ce n'est pas vous ».
    expect(dit("message", { message })).toBe("Le 1er mars, vous avez écrit à la boutique. Une partie de ce message a été écrite au suivi, sans se connecter. La boutique ne l'a pas encore lu.");
    expect(dit("message", { message: "Livrez-moi le soir.\n(Au suivi, sans se connecter) Annulez tout." })).toEndWith("Si ce n'est pas vous, dites-le à la boutique.");
  });
  test("la boutique lit quelle partie vient de son compte", () => {
    expect(partieDuCompte({ message: "Annulez.\n(Depuis le compte) Ce n'est pas moi." })).toBe("apres");
    expect(partieDuCompte({ message: "Livrez-moi le soir.\n(Au suivi, sans se connecter) Annulez tout." })).toBe("avant");
    for (const message of [null, "Annulez.", "Annulez (Depuis le compte) tout."]) expect(partieDuCompte({ message })).toBeNull();
  });
  test("une adresse corrigée sur une demande du suivi : pas « à votre demande »", () => {
    const c = { le: "2027-03-01T09:00:00Z", quoi: "adresse" as const, par: "client", avant: "12 rue de Marseille", apres: "1 rue du Port" };
    expect(clair(phraseChangement({ ...c, au_suivi: true }))).toBe("L'adresse a été corrigée le 1er mars, sur une demande faite au suivi, sans se connecter. Avant : 12 rue de Marseille. Maintenant : 1 rue du Port.");
    expect(clair(phraseChangement(c))).toContain("à votre demande");
    expect(clair(phraseChangement({ ...c, quoi: "contact", avant: undefined, apres: undefined, au_suivi: true }))).toContain("sur une demande faite au suivi");
    expect(clair(phraseChangement({ ...c, quoi: "livraison", au_suivi: true }))).toContain("sur une demande faite au suivi");
    // Une base d'avant ne le dit pas : comme hier.
    expect(clair(phraseChangement({ ...c, quoi: "prix", au_suivi: true }))).toStartWith("La boutique a changé");
  });
  test("la boutique a écrit la première, ou il a corrigé lui-même : rien ne change", () => {
    expect(dit("boutique", { voie: null, traitee_le: "2027-03-01T09:00:00Z" })).toBe("Le 1er mars, la boutique vous a écrit.");
    expect(dit("correction", { voie: null, traitee_le: "2027-03-01T09:00:00Z" })).toBe("Le 1er mars, vous avez corrigé votre commande.");
  });
  test("« Ce n'est pas moi » : sous ce qui vient du suivi, une fois, et s'il peut encore écrire", () => {
    const s = { peut_dire: ["message"] as GenreDemande[] };
    expect(peutDirePasMoi(demande("message"), s)).toBe(true);
    expect(peutDirePasMoi(demande("message", { voie: "compte" }), s)).toBe(false);
    expect(peutDirePasMoi(demande("message", { message: "Annulez.\n(Depuis le compte) Ce n'est pas moi." }), s)).toBe(false);
    // On réécrit au suivi après lui, ou par-dessus ce qu'il avait écrit : il peut le redire.
    expect(peutDirePasMoi(demande("message", { message: "Annulez.\n(Depuis le compte) Ce n'est pas moi.\n(Au suivi, sans se connecter) Si, c'est moi." }), s)).toBe(true);
    expect(peutDirePasMoi(demande("message", { message: "Livrez-moi le soir.\n(Au suivi, sans se connecter) Annulez tout." }), s)).toBe(true);
    expect(peutDirePasMoi(demande("message"), { peut_dire: [] })).toBe(false);
    expect(peutDirePasMoi(demande("message"), {})).toBe(false);
    // Elle se retire : ce bouton-là suffit.
    expect(peutDirePasMoi(demande("plus_voulue", { retirable: true }), s)).toBe(false);
  });
});

describe("retirer ce qu'on a demandé (clients N082)", () => {
  test("retirée : dite une fois, sans « la boutique ne vous a pas répondu »", () => {
    const fait = { issue: "retiree" as const, traitee_le: "2027-03-01T10:00:00Z" };
    expect(dit("plus_voulue", { ...fait, voie: "compte" })).toBe("Le 1er mars, vous avez dit que vous n'en voulez plus. Cette demande a été retirée.");
    expect(dit("a_annuler", fait)).toBe("Le 1er mars, l'annulation a été demandée au suivi, sans se connecter. Cette demande a été retirée.");
  });
  test("chaque demande qui se retire a ses mots", () => {
    for (const genre of ["plus_voulue", "a_annuler", "a_corriger", "echange"]) expect(Object.keys(fr.suites.demande.retirer[genre] ?? {}).sort()).toEqual(["bouton", "confirme", "pasMoi"]);
  });
});

test("demandé puis retiré plusieurs fois le même jour : chaque geste sait le dire", () => {
  for (const refus of [fr.compte.annuler.refus, fr.corriger.refus, fr.suites.dire.refus]) expect((refus as Record<string, string>).change_avis).toContain("plusieurs fois aujourd'hui : appelez la boutique.");
});

describe("annulée sur une demande du suivi : ni « par vous », ni « à votre demande »", () => {
  const c = { annulee_le: "2027-03-01T09:00:00Z" } as Parameters<typeof phraseAnnulee>[0];
  test("dans son compte", () => {
    expect(clair(phraseAnnulee(c, { par: "demande", au_suivi: true }))).toBe("Annulée par la boutique le 1er mars, sur une demande faite au suivi, sans se connecter : rien ne vous sera livré ni demandé. Si ce n'est pas vous, dites-le-lui.");
    expect(clair(phraseAnnulee({ ...c, payee_en_ligne: true }, { par: "demande", au_suivi: true }))).toContain("sur une demande faite au suivi, sans se connecter : elle ne vous sera pas livrée. Si ce n'est pas vous");
    expect(clair(phraseAnnulee(c, { par: "demande", au_suivi: true, partie: true, cause: "plus_voulue" }))).toStartWith("La boutique l'a annulée le 1er mars, sur une demande faite au suivi");
    expect(clair(phraseAnnulee(c, { par: "demande", au_suivi: false }))).toContain("à votre demande");
  });
});

const maymar: Marque = {
  nom: "Maymar", site: "https://maymar.tn", logo: null,
  couleurs: { fond: "#FAF8F5", surface: "#FFFFFF", surface2: "#F2EEE8", filet: "#E7E2DA", encre: "#141414", encreDoux: "#5F5A53", accent: "#7A5A3A" },
  bouton: { fond: "#141414", texte: "#FFFFFF" }, angle: 0, titres: "serif", capitales: false, contact: null,
};
const du = (evenement: CourrielDu["evenement"], detail: CourrielDu["detail"], c: Partial<CourrielDu["commande"]> = {}, telephone: string | null = null): CourrielDu => ({
  id: 1, evenement, a: ["nadia@exemple.tn"], detail,
  boutique: { id: "id-maymar", slug: "maymar", nom: "Maymar", telephone } as CourrielDu["boutique"],
  commande: {
    numero: "CMD-2027-00055", statut: "confirmee", origine: "vitrine", mode_paiement: "cod", mode_livraison: "domicile", compte: true,
    contact_nom: "Ridha Mansour", contact_telephone: "21620123456",
    livraison: { ligne1: "12 rue de Marseille", ligne2: null, ville: "Tunis", gouvernorat: "Tunis", code_postal: "1000" },
    sous_total_millimes: 85000, frais_livraison_millimes: 8000, remise_millimes: 0, total_millimes: 93000,
    code_promo: null, transporteur: null, numero_suivi: null, cree_le: "2027-02-27T14:06:00Z", ...c,
  },
  lignes: [{ nom: "Coffret du Sahel", detail: null, quantite: 1, total_millimes: 85000, lot: null, precommande: false }],
});
const liens = { site: "https://maymar.tn", console: "https://app.skanecom.tn" };
const lu = (e: CourrielDu) => { const c = courrielCommande(maymar, e, liens); return { sujet: clair(c.sujet), texte: clair(c.texte), html: c.html }; };

describe("l'e-mail de la commerçante dit d'où vient le mot", () => {
  test("écrit au suivi : à vérifier au téléphone, et le bouton mène à la demande", () => {
    const c = lu(du("equipe_demande", [{ genre: "message", message: "Finalement annulez tout, merci.", voie: "suivi" }]));
    expect(c.texte).toContain("Écrit au suivi, sans se connecter : d'autres peuvent connaître ce numéro de commande et ce téléphone. Appelez le numéro de la commande avant de vous y fier.");
    expect(c.texte).toContain("Finalement annulez tout, merci.");
    expect(c.texte).not.toContain("il lit votre réponse");
    expect(c.html).toContain("Voir la demande");
  });
  test("depuis son compte, ou d'une base d'avant : comme hier", () => {
    for (const voie of ["compte", undefined]) {
      const c = lu(du("equipe_demande", [{ genre: "message", message: "Appelez-moi.", voie }]));
      expect(c.texte).toContain("Répondez-lui depuis la commande");
      expect(c.texte).not.toContain("sans se connecter");
    }
  });
  test("une correction demandée au suivi garde ses mots : l'appeler avant de l'appliquer", () => {
    expect(lu(du("equipe_demande", [{ genre: "a_corriger", message: "1 rue du Port", voie: "suivi" }])).texte).toContain("avant de l'appliquer");
  });
  test("la notification aussi", () => {
    const de = (sujet: string, voie?: string) => clair(contenuNotification({ genre: "demande", boutique: { slug: "maymar", nom: "Maymar" }, faits: { numero: "CMD-1", sujet, voie } }).texte);
    expect(de("message", "suivi")).toContain("Écrit sans se connecter : vérifiez avec lui");
    expect(de("message", "compte")).toContain("À lire sur sa commande");
    expect(de("a_annuler", "suivi")).toContain("Appelez le client avant de l'appliquer");
  });
});

describe("l'e-mail du client", () => {
  test("prévenu tout de suite : ce qu'on a demandé, jamais les mots", () => {
    const c = lu(du("demande_suivi", [{ genre: "message", message: "Finalement annulez tout, merci." }], {}, "20555666"));
    expect(c.sujet).toBe("Une demande sur votre commande CMD-2027-00055 — Maymar");
    expect(c.texte).toContain("sans se connecter, quelqu'un qui a le numéro de votre commande CMD-2027-00055 et votre téléphone nous a laissé un message.");
    expect(c.texte).toContain("Ce n'est pas vous ? Appelez-nous au +216 20 555 666, ou connectez-vous pour nous l'écrire");
    expect(c.texte).not.toContain("annulez tout");
    expect(c.html).toContain("https://maymar.tn/compte");
  });
  test("sans compte ni téléphone de la boutique : le suivi ; deux demandes, dites une fois chacune", () => {
    const c = lu(du("demande_suivi", [{ genre: "retard" }, { genre: "retard" }, { genre: "a_annuler" }, { genre: "autre" }], { compte: false }));
    expect(c.texte.match(/le colis tarde/g)).toHaveLength(1);
    expect(c.texte).toContain("a demandé de l'annuler");
    expect(c.texte).toContain("nous a écrit");
    expect(c.texte).toContain("Ce n'est pas vous ? Écrivez-le-nous depuis le suivi");
    expect(lu(du("demande_suivi", [{ genre: "retard" }])).texte).toContain("Connectez-vous pour nous l'écrire");
    expect(lu(du("demande_suivi", [{ genre: "retard" }], { compte: false }, "20555666")).texte).toContain("ou écrivez-le-nous depuis le suivi");
  });
  test("la réponse ne dit plus « Vous nous disiez » à qui n'a rien écrit", () => {
    const c = lu(du("reponse", [{ genre: "message", message: "Annulez tout.", reponse: "C'est annulé.", voie: "suivi" }]));
    expect(c.texte).toContain("Écrit au suivi, sans se connecter");
    expect(c.texte).toContain("Si ce message n'est pas de vous, dites-le-nous tout de suite.");
    expect(c.texte).not.toContain("Vous nous disiez");
    expect(lu(du("reponse", [{ genre: "message", message: "Annulez tout.", reponse: "C'est annulé.", voie: "compte" }])).texte).toContain("Vous nous disiez");
  });
  test("annulée sur cette demande : ni « à votre demande », ni silence", () => {
    const annulee = (plus: object, c: object = {}) => lu(du("annulee", null, { statut: "annulee", annulation: { par: "demande", ...plus }, ...c })).texte;
    expect(annulee({ au_suivi: true })).toContain("sur une demande faite au suivi, sans se connecter : rien ne vous sera livré ni demandé. Si ce n'est pas vous, dites-le-nous tout de suite.");
    expect(annulee({ au_suivi: true }, { payee_en_ligne: true })).toContain("elle ne vous sera pas livrée. Si ce n'est pas vous");
    expect(annulee({})).toContain("À votre demande");
  });
});

test("le SMS : que cela a eu lieu, et où le dire", () => {
  const m = (telephone: string | null) => ({ id: 1, evenement: "demande_suivi" as const, canal: "sms" as const, a: "+21620123456", boutique: { id: "b", slug: "maymar", nom: "Maymar", hote: "maymar.tn", telephone },
    commande: { numero: "CMD-2027-00055", contact_nom: "Ridha Mansour", total_millimes: 93000, mode_paiement: "cod", mode_livraison: "domicile", transporteur: null, numero_suivi: null } });
  const s = clair(texteMessage(m("20555666")));
  expect(s).toBe("Maymar : demande reçue sur votre commande CMD-2027-00055, sans se connecter. Pas vous ? Appelez le +216 20 555 666.");
  expect(clair(texteMessage(m(null)))).toEndWith("Pas vous ? Répondez-nous.");
  expect(clair(detailMessage(m("20555666")))).toBe("+216 20 555 666");
  // Deux SMS accentués, même avec un long nom de boutique.
  expect(texteMessage({ ...m("20555666"), boutique: { ...m("20555666").boutique, nom: "La Maison du Coffret du Sahel" } }).length).toBeLessThanOrEqual(134);
});

test("avant d'expédier : écrit au suivi, on ne dit pas que c'est lui", () => {
  const x = (genre: AvantDePartir["genre"], voie: AvantDePartir["voie"] = "suivi"): AvantDePartir =>
    ({ numero: "CMD-1", nom: "Ridha Mansour", cle: "1", genre, voie, message: "…", le: "2027-03-01T09:00:00Z", appele_le: null, repondu_le: null, au_livreur: false });
  const p = (genre: AvantDePartir["genre"], voie?: AvantDePartir["voie"]) => clair(phraseAvant(x(genre, voie), new Date("2027-03-01T12:00:00Z")));
  expect(p("message")).toBe("Au suivi, sans se connecter, on vous a écrit, et personne n'a répondu : appelez Ridha avant.");
  expect(p("a_annuler")).toContain("on demande d'annuler cette commande");
  expect(p("a_corriger")).toContain("rien n'est encore changé");
  expect(p("plus_voulue")).toContain("on dit ne plus en vouloir");
  expect(p("plus_voulue", "compte")).toBe("Ridha n'en veut plus : appelez-le, ou annulez.");
  expect(p("message", "compte")).toBe("Ridha vous a écrit, et personne ne lui a répondu.");
  expect(p("appel")).toStartWith("Ridha a demandé qu'on l'appelle.");
});

test("retirée, puis redemandée : la fiche ne dit plus « ne corrigez rien » sous la correction qui attend", () => {
  const avant = { genre: "a_corriger" as const, cree_le: "2027-03-01T10:00:00.5+00:00" }, apres = { genre: "a_corriger" as const, cree_le: "2027-03-01T10:04:00+00:00" };
  expect(redemandee(avant, [apres, avant])).toBe(true);
  expect(redemandee(apres, [apres, avant])).toBe(false);
  expect(redemandee(avant, [avant, { genre: "a_annuler", cree_le: "2027-03-02T10:00:00+00:00" }])).toBe(false);
});
