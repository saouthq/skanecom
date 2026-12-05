import { describe, expect, test } from "bun:test";
import { memeOrigine } from "@/lib/origine";

/* Un formulaire qui écrit n'est accepté que s'il vient d'une page du même
   site : l'en-tête Origin doit désigner l'hôte de la requête. */

const requete = (entetes: Record<string, string>) => new Request("https://maymar.tn/commande", { method: "POST", headers: entetes });

describe("memeOrigine", () => {
  test("une requête venue d'une page du même site est acceptée", () => {
    expect(memeOrigine(requete({ origin: "https://maymar.tn", host: "maymar.tn" }))).toBe(true);
  });

  test("le port compte : localhost:3001 n'est pas localhost:3000", () => {
    expect(memeOrigine(requete({ origin: "http://localhost:3001", host: "localhost:3001" }))).toBe(true);
    expect(memeOrigine(requete({ origin: "http://localhost:3000", host: "localhost:3001" }))).toBe(false);
  });

  test("le port par défaut écrit dans l'origine est le même hôte", () => {
    expect(memeOrigine(requete({ origin: "https://maymar.tn:443", host: "maymar.tn" }))).toBe(true);
  });

  test("un site tiers ne peut pas poster à la place de la boutique", () => {
    expect(memeOrigine(requete({ origin: "https://pirate.example", host: "maymar.tn" }))).toBe(false);
  });

  test("un sous-domaine ou un domaine voisin n'est pas le même site", () => {
    expect(memeOrigine(requete({ origin: "https://www.maymar.tn", host: "maymar.tn" }))).toBe(false);
    expect(memeOrigine(requete({ origin: "https://maymar.tn.pirate.example", host: "maymar.tn" }))).toBe(false);
  });

  test("le protocole ne change pas l'hôte (seul l'hôte est comparé)", () => {
    expect(memeOrigine(requete({ origin: "http://maymar.tn", host: "maymar.tn" }))).toBe(true);
  });

  test("sans en-tête Origin, refusé", () => {
    expect(memeOrigine(requete({ host: "maymar.tn" }))).toBe(false);
  });

  test("sans en-tête Host, refusé", () => {
    expect(memeOrigine(requete({ origin: "https://maymar.tn" }))).toBe(false);
  });

  test("une origine opaque (« null », cadre isolé) ou illisible est refusée sans lever", () => {
    expect(memeOrigine(requete({ origin: "null", host: "maymar.tn" }))).toBe(false);
    expect(memeOrigine(requete({ origin: "pas une adresse", host: "maymar.tn" }))).toBe(false);
  });
});
