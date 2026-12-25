import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ResumeCommande } from "@/components/Compte";
import { consigneDeDepart, notesARelire, noteLue, quiEcrit, surLEtiquette, versBordereaux } from "@/lib/gestion/cadeau";
import { messagesTournee, type ColisTournee } from "@/lib/gestion/tournee";
import { fr } from "@/lib/i18n/fr";
import { Cadeau } from "@/app/%5Fconsole/gestion/[slug]/commandes/[numero]/Cadeau";

/* Un cadeau : ce que lit la personne qui reçoit, et ce que lit le livreur (alpha, Nadia N106). */

const colis = (x: Partial<ColisTournee>): ColisTournee => ({
  numero: "CHE-2027-00032", nom: "Rim Ayadi", telephone: "+21655100200", ligne1: "4 rue des Orangers", ligne2: null, code_postal: "2070", ville: "La Marsa",
  gouvernorat: "Tunis", note_client: null, statut_paiement: "en_attente", total: 30_500, ...x,
});
const lu = (t: string) => t.replace(/[\u00a0\u202f]/g, " ");
const LE = new Date("2027-02-08T08:00:00Z");

describe("ce qui se lit sur le colis", () => {
  const karim = { note_client: "C'est un cadeau pour ma soeur,\n ne lui dites pas le prix" };

  test("la note du client s'imprime, sauf si l'équipe l'ôte ou dit autre chose au livreur", () => {
    expect(noteLue(karim)).toBe("C'est un cadeau pour ma soeur, ne lui dites pas le prix");
    expect(noteLue({ ...karim, note_au_livreur: false })).toBeNull();
    expect(noteLue({ ...karim, consigne: "Sonner deux fois." })).toBeNull();
    expect(noteLue({ note_client: "   " })).toBeNull();
    expect(noteLue({})).toBeNull();
  });

  test("l'étiquette d'un cadeau ne porte ni la note, ni la consigne", () => {
    expect(surLEtiquette({ ...karim, cadeau: true })).toEqual({ consigne: null, note: null });
    expect(surLEtiquette({ ...karim, consigne: "Ne dites pas le prix.", cadeau: true })).toEqual({ consigne: null, note: null });
    expect(surLEtiquette({ ...karim, consigne: "Sonner." })).toEqual({ consigne: "Sonner.", note: null });
    expect(surLEtiquette({ note_client: "2e étage" })).toEqual({ consigne: null, note: "2e étage" });
  });

  test("avant d'imprimer, on relit les notes : pas celles des cadeaux, ni celles qu'une consigne remplace", () => {
    const toutes = [{ n: 1, ...karim }, { n: 2, ...karim, note_au_livreur: false }, { n: 3, ...karim, cadeau: true }, { n: 4, ...karim, consigne: "x" }, { n: 5 }];
    expect(notesARelire(toutes).map((x) => x.n)).toEqual([1, 2]);
  });

  test("« Dire quelque chose au livreur » part de ce qu'il lit déjà, jamais d'une note gardée pour la boutique", () => {
    expect(consigneDeDepart(karim)).toBe(karim.note_client);
    expect(consigneDeDepart({ ...karim, note_au_livreur: false })).toBe("");
    expect(consigneDeDepart({ ...karim, consigne: "Sonner.", note_au_livreur: false })).toBe("Sonner.");
    expect(consigneDeDepart({ note_client: null, consigne: null })).toBe("");
  });

  test("la note est de qui a commandé, pas de la personne qui reçoit", () => {
    expect(quiEcrit({ nom: "Rim Ayadi", commande_par: { nom: "Karim Ayadi", telephone: "+21698100200" } })).toBe("Karim Ayadi");
    expect(quiEcrit({ nom: "Karim Ayadi", commande_par: null })).toBe("Karim Ayadi");
    expect(quiEcrit({})).toBe("");
  });
});

describe("ce que lit le livreur", () => {
  test("le montant est sur sa tournée, avec « ne pas parler du prix »", () => {
    const m = lu(messagesTournee("Chez Nadia", [colis({ cadeau: true, commande_par: { nom: "Karim Ayadi", telephone: "+21698100200" } })], LE)[0]);
    expect(m).toContain("À encaisser : 30,500 TND\nCadeau : ne pas parler du prix, demander seulement cette somme.");
    expect(m).toContain("Commandé par Karim Ayadi");
  });

  test("payé d'avance : rien à demander, rien à dire", () => {
    const m = lu(messagesTournee("Chez Nadia", [colis({ cadeau: true, statut_paiement: "paye" })], LE)[0]);
    expect(m).toContain("Déjà payé : rien à encaisser\nCadeau : ne pas parler du prix.");
  });

  test("sans cadeau, pas un mot ; et une note ôtée ne lui arrive pas", () => {
    const [m] = messagesTournee("Chez Nadia", [colis({ note_client: "Merci pour l'autre jour", note_au_livreur: false })], LE);
    expect(m).not.toContain("Cadeau");
    expect(m).not.toContain("Merci pour l'autre jour");
  });
});

describe("revenir où l'on était", () => {
  test("la page des bordereaux garde ses réglages, et rien d'autre", () => {
    expect(versBordereaux("chez-nadia", null)).toBeNull();
    expect(versBordereaux("chez-nadia", "")).toBe("/gestion/chez-nadia/bordereaux");
    expect(versBordereaux("chez-nadia", "etape=a_preparer&vue=autre&x=//ailleurs.tn")).toBe("/gestion/chez-nadia/bordereaux?etape=a_preparer");
    expect(versBordereaux("chez-nadia", "n=CHE-2027-00032&n=<b>&lieu=3f0c1c1e-0000-4000-8000-000000000001")).toBe("/gestion/chez-nadia/bordereaux?n=CHE-2027-00032&lieu=3f0c1c1e-0000-4000-8000-000000000001");
    expect(versBordereaux("chez-nadia", "etape=autre&lieu=la-marsa")).toBe("/gestion/chez-nadia/bordereaux");
  });
});

/* La cliente choisit « à la remise » et fait livrer sa sœur : c'est la sœur qui paie (alpha, clients N074). */
describe("ce que lit qui commande pour une autre personne", () => {
  test("avant de commander : qui paiera, et combien", () => {
    expect(lu(fr.recoit.paie("30,500 TND"))).toBe("La personne qui reçoit paiera 30,500 TND au livreur.");
    expect(fr.recoit.paie(null)).toBe("La personne qui reçoit paiera le livreur.");
  });

  test("après : la même chose, et son mot tel qu'il l'a écrit", () => {
    expect(fr.recoit.suitePaie("30,500 TND")).toContain("règle 30,500 TND en espèces au livreur");
    expect(lu(fr.cadeau.merciMot("Joyeux Aïd Rim. Karim"))).toBe("Votre mot : « Joyeux Aïd Rim. Karim »");
  });
});

/* « C'est moi qui paie » et « Il a déjà payé », ensemble (alpha, clients N074, Nadia N113). */
describe("un cadeau que l'acheteur paie lui-même", () => {
  const carte = (x: Partial<Parameters<typeof Cadeau>[0]>) => lu(renderToStaticMarkup(createElement(Cadeau, { action: "/a", cadeau: true, mot: null, jePaie: null, aEncaisser: true, recu: "/r", parLivreur: true, parti: false, peutChanger: true, ...x })).replaceAll("&#x27;", "'"));

  test("la fiche : le livreur n'a un montant à lire que s'il encaisse", () => {
    expect(carte({})).toContain("Le livreur lit le montant sur sa tournée.");
    const payee = carte({ aEncaisser: false });
    expect(payee).toContain("Le livreur n'a rien à demander.");
    expect(payee).not.toContain("montant sur sa tournée");
    expect(carte({ cadeau: false })).toContain("Le livreur aura le montant sur sa tournée.");
    expect(carte({ cadeau: false, aEncaisser: false })).not.toContain("montant sur sa tournée");
  });

  test("la fiche ne suppose pas que c'est un homme", () => {
    expect(carte({ jePaie: "Sonia" })).toContain("Sonia l'a coché et veut payer avant l'envoi");
  });

  test("« Mes commandes » et le suivi lui rappellent qu'il paie avant l'envoi, comme la page de fin et l'e-mail", () => {
    const c = { numero: "CHE-2027-00069", cree_le: "2027-03-01T08:00:00Z", statut: "recue", mode_livraison: "domicile", mode_paiement: "cod", total_millimes: 30_500, lignes: [], autre_recoit: true } as unknown as Parameters<typeof ResumeCommande>[0]["c"];
    const page = (x: object) => lu(renderToStaticMarkup(createElement(ResumeCommande, { c: { ...c, ...x } })).replaceAll("&#x27;", "'"));
    expect(page({ je_paie: true })).toContain("Vous payez 30,500 TND avant l'envoi");
    expect(page({})).not.toContain("avant l'envoi");
  });
});
