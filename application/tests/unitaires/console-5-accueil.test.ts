import { describe, expect, test } from "bun:test";
import {
  GROUPES_INFO,
  GROUPES_INFO_COURT,
  STATUTS_FILTRE,
  TRIS,
  compteAlertes,
  filtreBoutiques,
  lisFiltres,
  parametres,
  plat,
  rangeVigilances,
  trieBoutiques,
  type Filtres,
  type Reportee,
} from "@/lib/console/accueil";
import type { LignePilotage, Vigilance } from "@/lib/console/pilotage";

/* L'accueil de la console : les filtres lus dans l'adresse, la liste filtrée
   et triée, « À surveiller » rangé. Tout est pur : des boutiques fabriquées
   ici, aucune base. */

function ligne(p: Partial<LignePilotage> & { id: string; nom: string }): LignePilotage {
  return {
    slug: p.id,
    statut: "active",
    demonstration: false,
    creee_le: "2026-10-01T09:00:00Z",
    hote: null,
    marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
    mise_en_place: { faites: 5, total: 10, prochaine: null },
    commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
    jours: [0, 0, 0, 0, 0, 0, 0],
    produits: 0,
    publies: 0,
    equipe: 1,
    support: null,
    facturation: null,
    ...p,
  };
}

function signal(cle: string, niveau: Vigilance["niveau"], boutique: LignePilotage | null = null, type = cle.split(":")[1] ?? cle): Vigilance {
  return { cle, niveau, type, boutique, texte: `texte de ${cle}`, href: "/" };
}

const filtres = (p: Partial<Filtres> = {}): Filtres => ({ q: "", statut: "", formule: "", type: "", tri: "", ...p });

describe("plat — chercher sans accents ni majuscules", () => {
  test("« Élégance Tunisienne » se cherche comme « elegance tunisienne »", () => {
    expect(plat("Élégance Tunisienne")).toBe("elegance tunisienne");
  });
  test("les cédilles, trémas et circonflexes tombent aussi (« Ça Façonne Noël Hôtel »)", () => {
    expect(plat("Ça Façonne Noël Hôtel")).toBe("ca faconne noel hotel");
  });
  test("une chaîne vide reste vide, les espaces sont gardés", () => {
    expect(plat("")).toBe("");
    expect(plat("  Dar  Alia ")).toBe("  dar  alia ");
  });
});

describe("lisFiltres — les filtres lus dans l'adresse, bornés à ce qui existe", () => {
  test("une adresse sans paramètre donne les filtres par défaut (en activité, ce qui attend d'abord)", () => {
    expect(lisFiltres({}, [])).toEqual({ q: "", statut: "", formule: "", type: "", tri: "" });
  });

  test("la recherche est débarrassée de ses espaces de bord et coupée à 80 caractères", () => {
    expect(lisFiltres({ q: "   maymar  " }, []).q).toBe("maymar");
    expect(lisFiltres({ q: "a".repeat(200) }, []).q).toHaveLength(80);
  });

  test("un statut connu est gardé, un statut inventé retombe sur « En activité »", () => {
    expect(lisFiltres({ statut: "suspendue" }, []).statut).toBe("suspendue");
    expect(lisFiltres({ statut: "toutes" }, []).statut).toBe("toutes");
    expect(lisFiltres({ statut: "supprimee" }, []).statut).toBe("");
  });

  test("une formule n'est gardée que si elle existe, ou si c'est « sur-mesure »", () => {
    expect(lisFiltres({ formule: "essentiel" }, ["essentiel", "pro"]).formule).toBe("essentiel");
    expect(lisFiltres({ formule: "sur-mesure" }, []).formule).toBe("sur-mesure");
    expect(lisFiltres({ formule: "inconnue" }, ["essentiel"]).formule).toBe("");
    expect(lisFiltres({}, ["essentiel"]).formule).toBe("");
  });

  test("le type n'accepte que « clientes » ou « demos »", () => {
    expect(lisFiltres({ type: "clientes" }, []).type).toBe("clientes");
    expect(lisFiltres({ type: "demos" }, []).type).toBe("demos");
    expect(lisFiltres({ type: "toutes" }, []).type).toBe("");
  });

  test("un tri connu est gardé, un tri inventé retombe sur « ce qui attend d'abord »", () => {
    for (const t of TRIS) expect(lisFiltres({ tri: t.cle }, []).tri).toBe(t.cle);
    expect(lisFiltres({ tri: "prix" }, []).tri).toBe("");
  });
});

describe("parametres — les filtres remis dans une adresse", () => {
  test("des filtres par défaut ne donnent aucune chaîne (pas de « ? » seul)", () => {
    expect(parametres(filtres())).toBe("");
  });

  test("seuls les filtres posés paraissent, dans l'ordre q, statut, formule, type, tri", () => {
    expect(parametres(filtres({ tri: "nom", q: "dar", type: "demos" }))).toBe("?q=dar&type=demos&tri=nom");
  });

  test("les espaces et accents de la recherche sont encodés", () => {
    expect(parametres(filtres({ q: "dar élégance" }))).toBe("?q=dar+%C3%A9l%C3%A9gance");
  });

  test("les paramètres de la vue (export…) passent devant les filtres", () => {
    expect(parametres(filtres({ statut: "fermee" }), { vue: "export" })).toBe("?vue=export&statut=fermee");
    expect(parametres(filtres(), { vue: "tuiles" })).toBe("?vue=tuiles");
  });

  test("lisFiltres puis parametres puis lisFiltres retrouve les mêmes filtres (aller-retour)", () => {
    const f = lisFiltres({ q: "Maymar", statut: "active", formule: "pro", type: "clientes", tri: "recentes" }, ["pro"]);
    const relus = lisFiltres(Object.fromEntries(new URLSearchParams(parametres(f))), ["pro"]);
    expect(relus).toEqual(f);
  });
});

describe("filtreBoutiques — la liste filtrée", () => {
  const maymar = ligne({ id: "maymar", nom: "Maymar Valises", hote: "maymar.tn" });
  const dar = ligne({ id: "dar-alia", nom: "Dar Alia", statut: "en_preparation" });
  const fermee = ligne({ id: "ancienne", nom: "Ancienne Échoppe", statut: "fermee" });
  const demo = ligne({ id: "phone-house", nom: "Phone House Tunis", demonstration: true, hote: "phone.skanecom.com" });
  const suspendue = ligne({ id: "selma", nom: "Selma", statut: "suspendue" });
  const toutes = [maymar, dar, fermee, demo, suspendue];
  const formules = new Map<string, string | null>([["maymar", "pro"], ["dar-alia", null], ["phone-house", "essentiel"]]);
  const ids = (l: LignePilotage[]) => l.map((b) => b.id);

  test("par défaut, les boutiques fermées sont mises à part", () => {
    expect(ids(filtreBoutiques(toutes, filtres(), formules))).toEqual(["maymar", "dar-alia", "phone-house", "selma"]);
  });

  test("« Tout statut » montre aussi les fermées", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ statut: "toutes" }), formules))).toHaveLength(5);
  });

  test("un statut précis ne garde que lui", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ statut: "fermee" }), formules))).toEqual(["ancienne"]);
    expect(ids(filtreBoutiques(toutes, filtres({ statut: "suspendue" }), formules))).toEqual(["selma"]);
  });

  test("« demos » ne garde que les démonstrations, « clientes » les écarte", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ type: "demos" }), formules))).toEqual(["phone-house"]);
    expect(ids(filtreBoutiques(toutes, filtres({ type: "clientes" }), formules))).toEqual(["maymar", "dar-alia", "selma"]);
  });

  test("« sur-mesure » garde les boutiques sans formule (absente de la table comprise)", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ formule: "sur-mesure" }), formules))).toEqual(["dar-alia", "selma"]);
  });

  test("une formule précise ne garde que ses boutiques", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ formule: "pro" }), formules))).toEqual(["maymar"]);
  });

  test("la recherche ignore accents et majuscules, et lit le nom, l'identifiant et l'adresse", () => {
    expect(ids(filtreBoutiques(toutes, filtres({ q: "VALISES" }), formules))).toEqual(["maymar"]);
    expect(ids(filtreBoutiques(toutes, filtres({ q: "dar-al" }), formules))).toEqual(["dar-alia"]);
    expect(ids(filtreBoutiques(toutes, filtres({ q: "maymar.tn" }), formules))).toEqual(["maymar"]);
    expect(ids(filtreBoutiques(toutes, filtres({ q: "échoppe", statut: "toutes" }), formules))).toEqual(["ancienne"]);
    expect(ids(filtreBoutiques(toutes, filtres({ q: "Echoppe", statut: "toutes" }), formules))).toEqual(["ancienne"]);
  });

  test("une recherche sans résultat rend une liste vide, une liste vide reste vide", () => {
    expect(filtreBoutiques(toutes, filtres({ q: "introuvable" }), formules)).toEqual([]);
    expect(filtreBoutiques([], filtres(), formules)).toEqual([]);
  });
});

describe("trieBoutiques — l'ordre des tuiles et de la liste", () => {
  const a = ligne({ id: "a", nom: "Zitouna", creee_le: "2026-09-01T00:00:00Z", commandes: { a_confirmer: 1, attente_depuis: null, semaine: 4, encaisse_semaine: 100_000 }, mise_en_place: { faites: 9, total: 10, prochaine: null } });
  const b = ligne({ id: "b", nom: "Élan", creee_le: "2026-11-15T00:00:00Z", commandes: { a_confirmer: 3, attente_depuis: null, semaine: 4, encaisse_semaine: 250_000 }, mise_en_place: { faites: 2, total: 10, prochaine: null } });
  const c = ligne({ id: "c", nom: "Dar Alia", creee_le: "2026-10-10T00:00:00Z", commandes: { a_confirmer: 0, attente_depuis: null, semaine: 12, encaisse_semaine: 50_000 }, mise_en_place: { faites: 5, total: 10, prochaine: null } });
  const d = ligne({ id: "d", nom: "Fès Cuir", creee_le: "2026-10-10T00:00:00Z", commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 }, mise_en_place: { faites: 0, total: 0, prochaine: null } });
  const liste = [a, b, c, d];
  const ids = (l: LignePilotage[]) => l.map((x) => x.id);

  test("par nom : l'ordre alphabétique français (« Élan » entre « Dar » et « Fès »)", () => {
    expect(trieBoutiques(liste, "nom", []).map((x) => x.nom)).toEqual(["Dar Alia", "Élan", "Fès Cuir", "Zitouna"]);
  });

  test("par commandes : les plus nombreuses sur 7 jours, à égalité le plus encaissé, puis le nom", () => {
    expect(ids(trieBoutiques(liste, "commandes", []))).toEqual(["c", "b", "a", "d"]);
  });

  test("les plus récentes d'abord ; à même date de création, l'ordre alphabétique", () => {
    expect(ids(trieBoutiques(liste, "recentes", []))).toEqual(["b", "c", "d", "a"]);
  });

  test("mise en place à finir : la moins avancée d'abord (un total de 0 compte pour 0 %)", () => {
    expect(ids(trieBoutiques(liste, "mise-en-place", []))).toEqual(["d", "b", "c", "a"]);
  });

  test("par défaut : le signal le plus grave d'abord, puis le plus de commandes à confirmer, puis le nom", () => {
    const signaux = [signal("c:info", "info", c), signal("a:attente", "attention", a), signal("d:panne", "urgent", d), signal("d:info", "info", d), signal("plateforme:envois", "attention", null)];
    expect(ids(trieBoutiques(liste, "", signaux))).toEqual(["d", "a", "c", "b"]);
  });

  test("sans signal, ce qui attend d'abord revient au nombre de commandes à confirmer", () => {
    expect(ids(trieBoutiques(liste, "", []))).toEqual(["b", "a", "c", "d"]);
  });

  test("un tri inconnu se comporte comme le tri par défaut", () => {
    expect(ids(trieBoutiques(liste, "nimporte", []))).toEqual(ids(trieBoutiques(liste, "", [])));
  });

  test("la liste d'origine n'est jamais réordonnée (une copie est triée)", () => {
    const copie = [...liste];
    trieBoutiques(liste, "nom", []);
    expect(liste).toEqual(copie);
  });
});

describe("rangeVigilances — « À surveiller » rangé", () => {
  const m = ligne({ id: "m", nom: "Maymar" });
  const s = ligne({ id: "s", nom: "Selma" });

  test("l'urgent et l'à-surveiller restent dans l'ordre reçu ; les informations se regroupent par genre", () => {
    const sig = [
      signal("m:attente", "urgent", m),
      signal("m:formule", "info", m),
      signal("s:support", "attention", s),
      signal("s:formule", "info", s),
      signal("s:preparation", "info", s),
    ];
    const r = rangeVigilances(sig, []);
    expect(r.pressants.map((v) => v.cle)).toEqual(["m:attente", "s:support"]);
    expect(r.infos.map((g) => g.type)).toEqual(["formule", "preparation"]);
    expect(r.infos[0]).toEqual({ type: "formule", titre: "Ouvertes sans formule : tout leur est ouvert", signaux: [sig[1], sig[3]] });
    expect(r.infos[1].titre).toBe("En préparation");
    expect(r.reportes).toEqual([]);
  });

  test("un signal reporté au même niveau se tait : il passe dans « reportés » avec sa date et son auteur", () => {
    const v = signal("m:attente", "attention", m);
    const rep: Reportee[] = [{ cle: "m:attente", niveau: "attention", jusqua: "2026-12-10", par: "luna@skanecom.com" }];
    const r = rangeVigilances([v], rep);
    expect(r.pressants).toEqual([]);
    expect(r.reportes).toEqual([{ ...v, jusqua: "2026-12-10", par: "luna@skanecom.com" }]);
  });

  test("un signal reporté qui s'est adouci (attention → info) reste tu", () => {
    const r = rangeVigilances([signal("m:quota-email", "info", m)], [{ cle: "m:quota-email", niveau: "attention", jusqua: "2026-12-10", par: null }]);
    expect(r.infos).toEqual([]);
    expect(r.reportes).toHaveLength(1);
    expect(r.reportes[0].par).toBeNull();
  });

  test("un signal reporté qui s'est aggravé (attention → urgent) revient dans ce qui presse", () => {
    const v = signal("m:attente", "urgent", m);
    const r = rangeVigilances([v], [{ cle: "m:attente", niveau: "attention", jusqua: "2026-12-10", par: null }]);
    expect(r.pressants).toEqual([v]);
    expect(r.reportes).toEqual([]);
  });

  test("une information reportée qui devient « à surveiller » revient aussi", () => {
    const r = rangeVigilances([signal("m:quota-sms", "attention", m)], [{ cle: "m:quota-sms", niveau: "info", jusqua: "2026-12-10", par: null }]);
    expect(r.pressants).toHaveLength(1);
  });

  test("un report d'un autre signal ne tait rien", () => {
    const r = rangeVigilances([signal("m:attente", "urgent", m)], [{ cle: "s:attente", niveau: "urgent", jusqua: "2026-12-10", par: null }]);
    expect(r.pressants).toHaveLength(1);
  });

  test("un genre d'information inconnu forme son groupe, sans titre", () => {
    const r = rangeVigilances([signal("m:nouveau-genre", "info", m)], []);
    expect(r.infos).toEqual([{ type: "nouveau-genre", titre: "", signaux: [signal("m:nouveau-genre", "info", m)] }]);
  });

  test("aucun signal : tout est vide", () => {
    expect(rangeVigilances([], [])).toEqual({ pressants: [], infos: [], reportes: [] });
  });
});

describe("compteAlertes — le compteur de la navigation", () => {
  test("il compte ce qui presse, et rougit s'il y a de l'urgent", () => {
    const a = ligne({ id: "a", nom: "A" }), b = ligne({ id: "b", nom: "B" });
    expect(compteAlertes([signal("a:x", "attention", a), signal("b:y", "urgent", b), signal("b:z", "attention", b)])).toEqual({ n: 2, urgent: true });
  });
  test("sans urgent, il reste neutre", () => {
    expect(compteAlertes([signal("a:x", "attention")])).toEqual({ n: 1, urgent: false });
  });
  test("rien ne presse : zéro, neutre", () => {
    expect(compteAlertes([])).toEqual({ n: 0, urgent: false });
  });
});

describe("les libellés de l'accueil", () => {
  test("le filtre par défaut est « En activité », et chaque clé de statut est unique", () => {
    expect(STATUTS_FILTRE[0]).toEqual({ cle: "", titre: "En activité" });
    expect(new Set(STATUTS_FILTRE.map((x) => x.cle)).size).toBe(STATUTS_FILTRE.length);
  });
  test("le tri par défaut est « Ce qui attend d'abord »", () => {
    expect(TRIS[0]).toEqual({ cle: "", titre: "Ce qui attend d'abord" });
  });
  test("chaque genre d'information a son titre long et son résumé court", () => {
    expect(Object.keys(GROUPES_INFO_COURT).sort()).toEqual(Object.keys(GROUPES_INFO).sort());
    for (const k of Object.keys(GROUPES_INFO)) {
      expect(GROUPES_INFO[k].length).toBeGreaterThan(0);
      expect(GROUPES_INFO_COURT[k].length).toBeGreaterThan(0);
    }
  });
});
