import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { ECRANS_RESERVES } from "@/components/console/AvisReserve";
import { ROLES_EQUIPE } from "@/lib/console/equipe";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { COMPTES, DEXECUTION, EXPEDIER, FACTURER, LIVRER, NOMMER_FACTURE, REGLER, ecranFerme, lieuEnvoye, lieuxDuMembre, rolesProposes } from "@/lib/gestion/roles";
import type { Role } from "@/lib/console/session";

/* Ce que chaque rôle ouvre (…_droits_des_roles, …_preparation_restreinte_etendue). */

const ferme = (role: Role, chemin: string, restreint = false) => ecranFerme({ role, restreint }, `/gestion/quinc${chemin}`);

describe("les écrans d'un rôle", () => {
  test("les rôles d'origine gardent tout : chaque écran a sa propre garde", () => {
    for (const role of ["proprietaire", "admin", "confirmateur", "preparateur", "lecture"] as Role[]) {
      for (const c of ["", "/clients", "/reglages", "/paniers", "/un-ecran-de-demain"]) expect(ferme(role, c)).toBeNull();
    }
  });
  test("la comptabilité : les commandes, l'argent, les factures, les exports", () => {
    for (const c of ["", "?etape=toutes", "/", "/aujourdhui?reserve=stock", "/commandes/QS-1", "/commandes/QS-1/recu", "/encaissements", "/tableau?jours=30", "/skanfact", "/export/versements", "/assistance/12", "/compte#x"]) {
      expect(ferme("comptable", c)).toBeNull();
    }
    for (const c of ["clients", "devis", "produits", "stock", "bordereaux", "reglages", "apparence", "marges", "equipe"]) expect(ferme("comptable", `/${c}/x`)).toBe(c);
    expect(ferme("comptable", "/pages")).toBe("apparence");
  });
  test("le magasin : le comptoir, la préparation, le stock ; pas l'organisation du catalogue", () => {
    for (const c of ["", "/commandes/nouvelle", "/bordereaux", "/produits", "/produits?q=perceuse", "/produits/00000000-0000-4000-8003-000000000001", "/produits/00000000-0000-4000-8003-000000000001/action", "/produits/reception", "/produits/arrivages/nouveau", "/produits/code", "/stock/transfert"]) {
      expect(ferme("vendeur", c)).toBeNull();
    }
    for (const c of ["encaissements", "clients", "sav", "reglages"]) expect(ferme("vendeur", `/${c}`)).toBe(c);
    for (const c of ["prix", "rayons", "nouveau", "importer", "saisie", "referencement/propositions", "fournisseurs", "un-ecran-de-demain"]) expect(ferme("vendeur", `/produits/${c}`)).toBe("organisation");
  });
  test("la préparation limitée par la boutique : ses commandes, le catalogue, le stock, le SAV", () => {
    for (const c of ["", "/bordereaux", "/produits/rayons", "/stock", "/sav/SAV-1"]) expect(ferme("preparateur", c, true)).toBeNull();
    for (const c of ["paniers", "demandes", "avis", "promotions", "reglages", "clients", "devis", "reassort"]) expect(ferme("preparateur", `/${c}`, true)).toBe(c);
    // Ailleurs que dans la préparation, le réglage ne ferme rien.
    expect(ferme("confirmateur", "/paniers", true)).toBeNull();
  });
});

describe("aucun écran oublié", () => {
  // (le dossier s'appelle littéralement « %5Fconsole » : son chemin, pas son adresse)
  const ecrans = readdirSync(new URL("../../src/app/%5Fconsole/gestion/[slug]/", import.meta.url).pathname, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("[")).map((d) => d.name);
  // Les écrans de toute l'équipe : la coquille, l'assistance, son compte.
  const COMMUNS = ["aujourdhui", "commandes", "assistance", "compte", "annonces", "entree", "palette", "veille", "voir"];
  test("chaque écran du backoffice est rangé pour les rôles à liste, ouvert ou fermé", () => {
    expect(ecrans.length).toBeGreaterThan(30);
    const OUVERTS = { comptable: ["encaissements", "tableau", "skanfact", "export"], vendeur: ["bordereaux", "produits", "stock"], preparateur: ["bordereaux", "produits", "stock", "sav"] };
    for (const [role, siens] of Object.entries(OUVERTS)) {
      const ouverts = ecrans.filter((e) => ferme(role as Role, `/${e}`, true) === null);
      expect(ouverts.toSorted()).toEqual([...COMMUNS, ...siens].toSorted());
    }
  });
  test("chaque écran fermé a son nom et dit à qui le demander", () => {
    for (const role of ["comptable", "vendeur", "preparateur"] as Role[]) for (const e of [...ecrans, "produits/rayons"]) {
      const cle = ferme(role, `/${e}`, true);
      if (cle) expect(ECRANS_RESERVES[cle]?.qui).toBeTruthy();
    }
  });
  test("une adresse qui n'existe pas reste introuvable : rien n'y est « réservé »", () => {
    expect(ferme("vendeur", "/une-adresse-inconnue")).toBeNull();
  });
});

describe("les listes de rôles", () => {
  test("chaque rôle invité a son nom et sa phrase", () => {
    for (const r of ROLES_EQUIPE) {
      expect(LIBELLES_ROLE[r.code]).toBeTruthy();
      expect(r.aide.endsWith(".")).toBe(true);
    }
    expect(ROLES_EQUIPE).toHaveLength(7);
  });
  test("une boutique d'un seul lieu garde sa liste d'avant, sauf si quelqu'un porte déjà un de ces rôles", () => {
    const codes = (l: { code: string }[]) => l.map((r) => r.code);
    expect(codes(rolesProposes(false, ["proprietaire"]))).toEqual(["proprietaire", "admin", "confirmateur", "preparateur", "lecture"]);
    expect(codes(rolesProposes(false, ["comptable"]))).toEqual(["proprietaire", "admin", "confirmateur", "preparateur", "comptable", "lecture"]);
    expect(rolesProposes(true, [])).toHaveLength(7);
  });
  test("le magasin prépare et remet, la comptabilité règle et facture", () => {
    expect(EXPEDIER.includes("vendeur") && LIVRER.includes("vendeur") && FACTURER.includes("vendeur") && NOMMER_FACTURE.includes("vendeur")).toBe(true);
    expect(COMPTES.includes("comptable") && REGLER.includes("comptable") && FACTURER.includes("comptable") && NOMMER_FACTURE.includes("comptable")).toBe(true);
    expect(EXPEDIER.includes("comptable") || LIVRER.includes("comptable") || REGLER.includes("vendeur") || REGLER.includes("lecture")).toBe(false);
  });
});

describe("une personne, un lieu", () => {
  const lieux = [{ id: "s", nom: "Sfax" }, { id: "g", nom: "Gabès" }];
  test("elle ne bouge le stock que du sien ; sans lieu, de tous", () => {
    expect(lieuxDuMembre({ lieu_id: "g" }, lieux)).toEqual([lieux[1]]);
    expect(lieuxDuMembre({ lieu_id: null }, lieux)).toBe(lieux);
    expect(lieuxDuMembre({}, lieux)).toBe(lieux);
  });
  test("le lieu envoyé : rien dans le formulaire, on n'y touche pas ; vide, tous les lieux", () => {
    const f = new FormData();
    expect(lieuEnvoye(f)).toBeNull();
    f.set("lieu", " ");
    expect(lieuEnvoye(f)).toBe("");
    f.set("lieu", "g");
    expect(lieuEnvoye(f)).toBe("g");
  });
  test("la direction, la comptabilité et la lecture suivent toute la boutique", () => {
    expect(DEXECUTION).toEqual(["confirmateur", "preparateur", "vendeur"]);
  });
});
