import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  COOKIE_COMMANDE,
  COORDONNEES_VISIBLES_MS,
  NUMERO_DEMANDE,
  NUMERO_DEVIS,
  SAISIE_CODE,
  DEMANDE_VAUT_MS,
  chiffresTelephone,
  demandeGardee,
  gardeDemande,
  manqueGratuite,
  oublieAcheteur,
  cleDeCommande,
  codeGarde,
  commandeADire,
  commandeDite,
  commandeEstNotee,
  commandePasseeRecente,
  ecouteCommandePassee,
  coordonneesDiscretes,
  estFixe,
  gardeCode,
  gardeSaisie,
  gouvernoratDeVille,
  cleVille,
  villeAilleurs,
  lieu,
  noteCommandePassee,
  oublieCleDeCommande,
  prenomDe,
  raisonDe,
  saisieGardee,
  telephoneDiscret,
  telephoneLisible,
  exempleNumero,
  envoiSansReponse,
  noteEnvoi,
  oublieEnvoi,
  normaliseCode,
} from "@/lib/commande";
import { GOUVERNORATS_SECOURS } from "@/lib/gouvernorats";

/* Un sessionStorage d'onglet, factice (Map), et un qui refuse tout
   (navigation privée, stockage bloqué). */
type Stockage = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
function stockageFactice(): Stockage & { donnees: Map<string, string> } {
  const donnees = new Map<string, string>();
  return {
    donnees,
    getItem: (k) => (donnees.has(k) ? donnees.get(k)! : null),
    setItem: (k, v) => void donnees.set(k, String(v)),
    removeItem: (k) => void donnees.delete(k),
  };
}
const stockageRefuse: Stockage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const g = globalThis as unknown as { window?: unknown };
const fenetreAvant = Object.getOwnPropertyDescriptor(globalThis, "window");
let session = stockageFactice();
/* localStorage : à part, comme dans le navigateur, et le même pour tous les onglets. */
let appareil = stockageFactice();
function poseSession(s: Stockage, a: Stockage = appareil) {
  g.window = { sessionStorage: s, localStorage: a };
}

beforeAll(() => poseSession(session));
afterAll(() => {
  if (fenetreAvant) Object.defineProperty(globalThis, "window", fenetreAvant);
  else delete g.window;
});

describe("raisonDe : l'indice d'une erreur SQL devient une raison connue", () => {
  test("chaque raison de la base est reconnue telle quelle", () => {
    for (const r of ["boutique", "cle", "panier", "contact", "adresse", "compte", "stock", "total", "en_attente", "bloque", "paiement", "conditions", "retrait", "devis", "expire", "deja", "module", "code", "facturation"] as const) {
      expect(raisonDe(r)).toBe(r);
    }
  });
  test("un indice inconnu, vide, null ou undefined devient « inconnue »", () => {
    expect(raisonDe("n_importe_quoi")).toBe("inconnue");
    expect(raisonDe("")).toBe("inconnue");
    expect(raisonDe(null)).toBe("inconnue");
    expect(raisonDe(undefined)).toBe("inconnue");
  });
  test("la casse compte : « STOCK » n'est pas une raison de la base", () => {
    expect(raisonDe("STOCK")).toBe("inconnue");
  });
  test("« reseau » est une raison de la vitrine, jamais lue dans un indice de la base", () => {
    expect(raisonDe("reseau")).toBe("inconnue");
  });
});

describe("les formes fixes du tunnel", () => {
  test("le cookie de la dernière commande s'appelle skanecom_commande", () => {
    expect(COOKIE_COMMANDE).toBe("skanecom_commande");
  });
  test("un code promo se tape en lettres, chiffres, espace, tiret ou souligné, 40 au plus", () => {
    expect(SAISIE_CODE.test("ETE2026")).toBe(true);
    expect(SAISIE_CODE.test("bienvenue-10")).toBe(true);
    expect(SAISIE_CODE.test("NOEL 2026_X")).toBe(true);
    expect(SAISIE_CODE.test("A".repeat(40))).toBe(true);
    expect(SAISIE_CODE.test("A".repeat(41))).toBe(false);
    expect(SAISIE_CODE.test("")).toBe(false);
    expect(SAISIE_CODE.test("ÉTÉ")).toBe(false);
    expect(SAISIE_CODE.test("<script>")).toBe(false);
  });
  test("un numéro de devis s'écrit DEV- suivi d'au moins cinq chiffres", () => {
    expect(NUMERO_DEVIS.test("DEV-00012")).toBe(true);
    expect(NUMERO_DEVIS.test("DEV-123456")).toBe(true);
    expect(NUMERO_DEVIS.test("DEV-1234")).toBe(false);
    expect(NUMERO_DEVIS.test("dev-00012")).toBe(false);
    expect(NUMERO_DEVIS.test("DEV-00012x")).toBe(false);
  });
  test("un numéro de demande : au moins cinq chiffres, jamais cinq exactement (facture simple relue, 24/12)", () => {
    for (const oui of ["DEM-00001", "DEM-99999", "DEM-100000"]) expect(NUMERO_DEMANDE.test(oui)).toBe(true);
    for (const non of ["DEM-12", "<script>", "DEM-00001<b>", ""]) expect(NUMERO_DEMANDE.test(non)).toBe(false);
  });
});

describe("chiffresTelephone : les 8 chiffres d'un numéro tunisien saisi", () => {
  test("« 20 123 456 » donne 20123456", () => {
    expect(chiffresTelephone("20 123 456")).toBe("20123456");
  });
  test("l'indicatif +216, 00216 ou 216 est retiré", () => {
    expect(chiffresTelephone("+216 20 123 456")).toBe("20123456");
    expect(chiffresTelephone("0021620123456")).toBe("20123456");
    expect(chiffresTelephone("00 216 20 123 456")).toBe("20123456");
    expect(chiffresTelephone("21620123456")).toBe("20123456");
  });
  test("tirets, points, parenthèses et espaces sont ignorés", () => {
    expect(chiffresTelephone("(+216) 98-765.432")).toBe("98765432");
    expect(chiffresTelephone("  55 123 456  ")).toBe("55123456");
  });
  test("les chiffres d'un clavier arabe ou persan sont compris", () => {
    expect(chiffresTelephone("٢٠ ١٢٣ ٤٥٦")).toBe("20123456");
    expect(chiffresTelephone("+٢١٦ ٩٨ ٧٦٥ ٤٣٢")).toBe("98765432");
    expect(chiffresTelephone("۵۵۱۲۳۴۵۶")).toBe("55123456");
  });
  test("les premiers chiffres acceptés : 2 à 5, 7 et 9 ; jamais 0, 1, 6 ou 8", () => {
    for (const d of ["2", "3", "4", "5", "7", "9"]) expect(chiffresTelephone(`${d}1234567`)).toBe(`${d}1234567`);
    for (const d of ["0", "1", "6", "8"]) expect(chiffresTelephone(`${d}1234567`)).toBeNull();
  });
  test("sept ou neuf chiffres ne font pas un numéro", () => {
    expect(chiffresTelephone("2012345")).toBeNull();
    expect(chiffresTelephone("201234567")).toBeNull();
    expect(chiffresTelephone("+216 2012345")).toBeNull();
  });
  test("un numéro étranger est refusé", () => {
    expect(chiffresTelephone("+33 6 12 34 56 78")).toBeNull();
    expect(chiffresTelephone("+213 5 12 34 56 78")).toBeNull();
  });
  test("une saisie vide ou sans chiffres rend null", () => {
    expect(chiffresTelephone("")).toBeNull();
    expect(chiffresTelephone("   ")).toBeNull();
    expect(chiffresTelephone("mon numéro")).toBeNull();
  });
});

describe("normaliseCode : un code tel que la base le lit (private.code_saisi)", () => {
  test("un avoir tapé avec une espace, sans tiret ou en minuscules est le même code", () => {
    for (const saisi of ["AVOIR-9EEFF9B1BF", "avoir 9eeff9b1bf", " Avoir – 9eeff 9b1bf ", "AVOIR9EEFF9B1BF"]) expect(normaliseCode(saisi)).toBe("AVOIR-9EEFF9B1BF");
  });
  test("un code de la boutique qui commence pareil reste le sien", () => {
    expect(normaliseCode(" avoir10 ")).toBe("AVOIR10");
  });
});

describe("estFixe : un fixe (7x) ne reçoit pas de SMS", () => {
  test("71 234 567 est un fixe", () => {
    expect(estFixe("71234567")).toBe(true);
    expect(estFixe("79000000")).toBe(true);
  });
  test("un portable n'est pas un fixe", () => {
    expect(estFixe("20123456")).toBe(false);
    expect(estFixe("98765432")).toBe(false);
  });
  test("il faut les huit chiffres", () => {
    expect(estFixe("7123456")).toBe(false);
    expect(estFixe("712345678")).toBe(false);
  });
});

describe("telephoneLisible : « +216 20 123 456 »", () => {
  test("les trois écritures d'un même numéro s'affichent pareil", () => {
    expect(telephoneLisible("21620123456")).toBe("+216 20 123 456");
    expect(telephoneLisible("+21620123456")).toBe("+216 20 123 456");
    expect(telephoneLisible("20123456")).toBe("+216 20 123 456");
  });
  test("un numéro déjà espacé reste lisible", () => {
    expect(telephoneLisible("+216 71 234 567")).toBe("+216 71 234 567");
  });
  test("ce qui n'est pas un numéro tunisien est rendu tel quel", () => {
    expect(telephoneLisible("123")).toBe("123");
    expect(telephoneLisible("+33612345678")).toBe("+33612345678");
    expect(telephoneLisible("")).toBe("");
  });
});

describe("telephoneDiscret : le numéro sans ce qui permet d'appeler", () => {
  test("seuls les deux derniers chiffres restent : « +216 •• ••• •78 »", () => {
    expect(telephoneDiscret("+21620123478")).toBe("+216 •• ••• •78");
    expect(telephoneDiscret("20 123 478")).toBe("+216 •• ••• •78");
  });
  test("un numéro de moins de quatre chiffres ne montre rien", () => {
    expect(telephoneDiscret("123")).toBe("••");
    expect(telephoneDiscret("")).toBe("••");
  });
  test("aucun autre chiffre du numéro ne paraît", () => {
    const d = telephoneDiscret("+21698765432");
    expect(d).not.toContain("98");
    expect(d).not.toContain("765");
    expect(d.endsWith("32")).toBe(true);
  });
});

describe("coordonneesDiscretes : les coordonnées de la page de fin, un jour seulement", () => {
  const creee = "2026-10-01T10:00:00.000Z";
  const t0 = Date.parse(creee);
  test("le délai est de vingt-quatre heures", () => {
    expect(COORDONNEES_VISIBLES_MS).toBe(86_400_000);
  });
  test("visibles juste après la commande", () => {
    expect(coordonneesDiscretes(creee, t0 + 60_000)).toBe(false);
  });
  test("encore visibles à vingt-quatre heures pile", () => {
    expect(coordonneesDiscretes(creee, t0 + COORDONNEES_VISIBLES_MS)).toBe(false);
  });
  test("masquées une milliseconde au-delà", () => {
    expect(coordonneesDiscretes(creee, t0 + COORDONNEES_VISIBLES_MS + 1)).toBe(true);
  });
  test("une date illisible ne masque rien", () => {
    expect(coordonneesDiscretes("pas une date", t0)).toBe(false);
    expect(coordonneesDiscretes("", t0)).toBe(false);
  });
  test("une date future (horloge décalée) ne masque rien", () => {
    expect(coordonneesDiscretes(creee, t0 - 3_600_000)).toBe(false);
  });
  test("sans « maintenant », l'heure courante sert", () => {
    expect(coordonneesDiscretes("2000-01-01T00:00:00Z")).toBe(true);
    expect(coordonneesDiscretes(new Date().toISOString())).toBe(false);
  });
});

describe("lieu : la ville et son gouvernorat, sans redite", () => {
  test("« Sfax » plutôt que « Sfax, Sfax »", () => {
    expect(lieu("Sfax", "Sfax")).toBe("Sfax");
  });
  test("la comparaison ignore la casse, les accents et les espaces autour", () => {
    expect(lieu("  sfax ", "Sfax")).toBe("sfax");
    expect(lieu("Gabes", "Gabès")).toBe("Gabes");
    expect(lieu("BÉJA", "Béja")).toBe("BÉJA");
  });
  test("« La Marsa, Tunis » quand la ville n'a pas le nom du gouvernorat", () => {
    expect(lieu("La Marsa", "Tunis")).toBe("La Marsa, Tunis");
    expect(lieu(" Djerba ", "Médenine")).toBe("Djerba, Médenine");
  });
  test("l'un des deux manque : l'autre seul", () => {
    expect(lieu(null, "Tunis")).toBe("Tunis");
    expect(lieu("La Marsa", null)).toBe("La Marsa");
    expect(lieu(" Nabeul ", null)).toBe("Nabeul");
  });
  test("aucun des deux : une chaîne vide", () => {
    expect(lieu(null, null)).toBe("");
  });
});

describe("prenomDe : le premier mot du nom, pour « Merci, Amel. »", () => {
  test("le premier mot", () => {
    expect(prenomDe("Amel Ben Salah")).toBe("Amel");
  });
  test("les espaces autour et répétés sont ignorés", () => {
    expect(prenomDe("   Mohamed   Ali  ")).toBe("Mohamed");
    expect(prenomDe("Sami\tTrabelsi")).toBe("Sami");
  });
  test("un nom d'un seul mot reste entier", () => {
    expect(prenomDe("Skander")).toBe("Skander");
  });
  test("les noms composés au trait d'union restent entiers", () => {
    expect(prenomDe("Marie-Claire Haddad")).toBe("Marie-Claire");
  });
});

describe("cleDeCommande : la clé d'idempotence du panier en cours", () => {
  beforeEach(() => {
    session = stockageFactice();
    appareil = stockageFactice();
    poseSession(session);
  });
  afterEach(() => setSystemTime());
  test("la clé s'écrit cmd- suivi de 32 chiffres hexadécimaux", () => {
    expect(cleDeCommande("maison", "e1")).toMatch(/^cmd-[0-9a-f]{32}$/);
  });
  test("le même panier garde la même clé, même après un rechargement, même d'un autre onglet (alpha, clients N058)", () => {
    const a = cleDeCommande("maison", "empreinte-1");
    expect(cleDeCommande("maison", "empreinte-1")).toBe(a);
    poseSession(stockageFactice());
    expect(cleDeCommande("maison", "empreinte-1")).toBe(a);
  });
  test("un panier changé reçoit une nouvelle clé, qui remplace l'ancienne", () => {
    const a = cleDeCommande("maison", "empreinte-1");
    const b = cleDeCommande("maison", "empreinte-2");
    expect(b).not.toBe(a);
    expect(cleDeCommande("maison", "empreinte-2")).toBe(b);
    expect(cleDeCommande("maison", "empreinte-1")).not.toBe(a);
  });
  test("passé un jour, une nouvelle clé : la même liste, recommandée demain, est une nouvelle commande", () => {
    setSystemTime(new Date("2027-01-18T08:00:00Z"));
    const a = cleDeCommande("maison", "e");
    setSystemTime(new Date("2027-01-19T07:59:00Z"));
    expect(cleDeCommande("maison", "e")).toBe(a);
    setSystemTime(new Date("2027-01-19T08:00:00Z"));
    expect(cleDeCommande("maison", "e")).not.toBe(a);
  });
  test("ni le numéro ni l'adresse ne restent sur l'appareil : un résumé", () => {
    cleDeCommande("maison", "[…]§+21620111222§TUN|La Marsa|27 rue Ibn El Jazzar");
    const garde = appareil.donnees.get("skanecom.commande.maison")!;
    expect(garde).not.toContain("20111222");
    expect(garde).not.toContain("Jazzar");
    expect(JSON.parse(garde).empreinte).toMatch(/^[0-9a-f]{1,8}-[0-9a-f]{1,8}$/);
  });
  test("chaque boutique a sa clé", () => {
    const a = cleDeCommande("maison", "e");
    const b = cleDeCommande("autre", "e");
    expect(b).not.toBe(a);
    expect(appareil.donnees.has("skanecom.commande.maison")).toBe(true);
    expect(appareil.donnees.has("skanecom.commande.autre")).toBe(true);
  });
  test("une valeur gardée illisible est remplacée sans erreur", () => {
    appareil.donnees.set("skanecom.commande.maison", "{pas du json");
    const a = cleDeCommande("maison", "e");
    expect(a).toMatch(/^cmd-/);
    expect(JSON.parse(appareil.donnees.get("skanecom.commande.maison")!)).toMatchObject({ cle: a });
  });
  test("une clé gardée qui n'est pas une chaîne n'est pas reprise", () => {
    const a = cleDeCommande("maison", "e");
    const garde = JSON.parse(appareil.donnees.get("skanecom.commande.maison")!);
    for (const x of [{ ...garde, cle: 42 }, { ...garde, le: "hier" }]) {
      appareil.donnees.set("skanecom.commande.maison", JSON.stringify(x));
      const b = cleDeCommande("maison", "e");
      expect(b).toMatch(/^cmd-[0-9a-f]{32}$/);
      expect(b).not.toBe(a);
    }
  });
  test("stockage refusé : une clé quand même, sans exception", () => {
    poseSession(stockageRefuse, stockageRefuse);
    expect(cleDeCommande("maison", "e")).toMatch(/^cmd-[0-9a-f]{32}$/);
  });
  test("deux clés neuves ne se ressemblent pas", () => {
    const cles = new Set(Array.from({ length: 50 }, (_, i) => cleDeCommande(`b${i}`, "e")));
    expect(cles.size).toBe(50);
  });
});

describe("codeGarde / gardeCode : le code promo gardé le temps de l'onglet", () => {
  beforeEach(() => {
    session = stockageFactice();
    poseSession(session);
  });
  test("un code gardé se relit", () => {
    gardeCode("maison", "ETE2026");
    expect(codeGarde("maison")).toBe("ETE2026");
  });
  test("sans code gardé : null", () => {
    expect(codeGarde("maison")).toBeNull();
  });
  test("gardeCode(null) oublie le code", () => {
    gardeCode("maison", "ETE2026");
    gardeCode("maison", null);
    expect(codeGarde("maison")).toBeNull();
    expect(session.donnees.size).toBe(0);
  });
  test("un code vide oublie aussi", () => {
    gardeCode("maison", "ETE2026");
    gardeCode("maison", "");
    expect(codeGarde("maison")).toBeNull();
  });
  test("un code gardé trafiqué (hors de la forme permise) n'est pas relu", () => {
    session.donnees.set("skanecom.code.maison", "<img src=x>");
    expect(codeGarde("maison")).toBeNull();
  });
  test("chaque boutique garde son code", () => {
    gardeCode("maison", "A1");
    gardeCode("autre", "B2");
    expect(codeGarde("maison")).toBe("A1");
    expect(codeGarde("autre")).toBe("B2");
  });
  test("stockage refusé : ni exception, ni code", () => {
    poseSession(stockageRefuse);
    expect(() => gardeCode("maison", "A1")).not.toThrow();
    expect(() => gardeCode("maison", null)).not.toThrow();
    expect(codeGarde("maison")).toBeNull();
  });
});

describe("noteCommandePassee / commandePasseeRecente : la commande qui vient de passer", () => {
  beforeEach(() => {
    session = stockageFactice();
    appareil = stockageFactice();
    poseSession(session);
  });
  afterEach(() => setSystemTime());
  test("relue tout de suite après", () => {
    setSystemTime(new Date("2026-10-01T10:00:00Z"));
    noteCommandePassee("maison", "CMD-00042");
    expect(commandePasseeRecente("maison")).toBe("CMD-00042");
  });
  test("encore relue à trente minutes pile", () => {
    setSystemTime(new Date("2026-10-01T10:00:00Z"));
    noteCommandePassee("maison", "CMD-00042");
    setSystemTime(new Date("2026-10-01T10:30:00Z"));
    expect(commandePasseeRecente("maison")).toBe("CMD-00042");
  });
  test("oubliée au-delà d'une demi-heure", () => {
    setSystemTime(new Date("2026-10-01T10:00:00Z"));
    noteCommandePassee("maison", "CMD-00042");
    setSystemTime(new Date("2026-10-01T10:30:01Z"));
    expect(commandePasseeRecente("maison")).toBeNull();
  });
  test("rien de noté : null", () => {
    expect(commandePasseeRecente("maison")).toBeNull();
  });
  test("une note trafiquée (numéro ou date d'un autre type) est ignorée", () => {
    appareil.donnees.set("skanecom.commande-passee.maison", JSON.stringify({ numero: 42, le: Date.now() }));
    expect(commandePasseeRecente("maison")).toBeNull();
    appareil.donnees.set("skanecom.commande-passee.maison", JSON.stringify({ numero: "CMD-1", le: "hier" }));
    expect(commandePasseeRecente("maison")).toBeNull();
    appareil.donnees.set("skanecom.commande-passee.maison", "pas du json");
    expect(commandePasseeRecente("maison")).toBeNull();
  });
  test("stockage refusé : ni exception, ni commande", () => {
    poseSession(stockageRefuse, stockageRefuse);
    expect(() => { noteCommandePassee("maison", "CMD-1"); commandeDite("maison"); }).not.toThrow();
    expect(commandePasseeRecente("maison")).toBeNull();
    expect(commandeADire("maison")).toBeNull();
  });
  test("dite sur toutes les pages et tous les onglets, jusqu'à la page de fin ou la croix (alpha, clients N058)", () => {
    noteCommandePassee("maison", "CHE-2027-00032");
    poseSession(stockageFactice());
    expect(commandeADire("maison")).toBe("CHE-2027-00032");
    expect(commandeADire("autre")).toBeNull();
    commandeDite("maison");
    expect(commandeADire("maison")).toBeNull();
    expect(commandePasseeRecente("maison")).toBe("CHE-2027-00032");
    commandeDite("autre");
    expect(appareil.donnees.has("skanecom.commande-passee.autre")).toBe(false);
    // La page de fin s'est ouverte : elle l'a dit.
    noteCommandePassee("maison", "CHE-2027-00033", { vue: true });
    expect(commandeADire("maison")).toBeNull();
    expect([commandeEstNotee("maison", "CHE-2027-00033"), commandeEstNotee("maison", "CHE-2027-00032")]).toEqual([true, false]);
  });
  test("un achat express se dit aussi, sans faire croire que le panier est devenu cette commande", () => {
    noteCommandePassee("maison", "CMD-2", { aPart: true });
    expect(commandeADire("maison")).toBe("CMD-2");
    expect(commandePasseeRecente("maison")).toBeNull();
  });
  test("chaque page l'apprend aussitôt, ici comme depuis un autre onglet", () => {
    const cible = new EventTarget();
    g.window = Object.assign(cible, { sessionStorage: session, localStorage: appareil });
    let relues = 0;
    const arrete = ecouteCommandePassee(() => { relues += 1; });
    noteCommandePassee("maison", "CMD-3");
    commandeDite("maison");
    cible.dispatchEvent(new Event("storage"));
    expect(relues).toBe(3);
    arrete();
    noteCommandePassee("maison", "CMD-4");
    expect(relues).toBe(3);
  });
});

describe("saisieGardee / gardeSaisie : la saisie du tunnel gardée le temps de l'onglet", () => {
  beforeEach(() => {
    session = stockageFactice();
    poseSession(session);
  });
  test("une saisie gardée se relit", () => {
    gardeSaisie("maison", { telephone: "20123456", ville: "Sfax" });
    expect(saisieGardee("maison")).toEqual({ telephone: "20123456", ville: "Sfax" });
  });
  test("une saisie toute vide (ou d'espaces) n'est pas gardée, et efface l'ancienne", () => {
    gardeSaisie("maison", { ville: "Sfax" });
    gardeSaisie("maison", { ville: "  ", telephone: "" });
    expect(saisieGardee("maison")).toEqual({});
    expect(session.donnees.size).toBe(0);
  });
  test("un seul champ rempli suffit à garder la saisie entière", () => {
    gardeSaisie("maison", { ville: "", telephone: "20123456" });
    expect(saisieGardee("maison")).toEqual({ ville: "", telephone: "20123456" });
  });
  test("à la relecture, un champ qui n'est pas du texte est écarté", () => {
    session.donnees.set("skanecom.saisie.maison", JSON.stringify({ ville: "Sfax", age: 3, liste: ["x"], rien: null }));
    expect(saisieGardee("maison")).toEqual({ ville: "Sfax" });
  });
  test("à la relecture, un champ est coupé à 500 caractères", () => {
    session.donnees.set("skanecom.saisie.maison", JSON.stringify({ note: "é".repeat(800) }));
    expect(saisieGardee("maison").note).toHaveLength(500);
  });
  test("rien de gardé, du JSON illisible ou autre chose qu'un objet : {}", () => {
    expect(saisieGardee("maison")).toEqual({});
    session.donnees.set("skanecom.saisie.maison", "{cassé");
    expect(saisieGardee("maison")).toEqual({});
    session.donnees.set("skanecom.saisie.maison", JSON.stringify("texte"));
    expect(saisieGardee("maison")).toEqual({});
  });
  test("oublieCleDeCommande oublie la clé et la saisie, pas le code ni les autres boutiques", () => {
    cleDeCommande("maison", "e");
    gardeSaisie("maison", { ville: "Sfax" });
    gardeCode("maison", "ETE");
    gardeSaisie("autre", { ville: "Sousse" });
    oublieCleDeCommande("maison");
    expect(appareil.donnees.has("skanecom.commande.maison")).toBe(false);
    expect(saisieGardee("maison")).toEqual({});
    expect(codeGarde("maison")).toBe("ETE");
    expect(saisieGardee("autre")).toEqual({ ville: "Sousse" });
  });
  test("stockage refusé : ni exception, et une saisie vide", () => {
    poseSession(stockageRefuse);
    expect(() => gardeSaisie("maison", { ville: "Sfax" })).not.toThrow();
    expect(() => oublieCleDeCommande("maison")).not.toThrow();
    expect(saisieGardee("maison")).toEqual({});
  });
});

describe("demandeGardee / gardeDemande : le code demandé, le temps de lire le SMS (N016)", () => {
  beforeEach(() => {
    session = stockageFactice();
    poseSession(session);
  });
  const demande = { canal: "sms" as const, valeur: "+21620123456", le: 1_000_000 };
  test("revenu sur la page : le même numéro, et depuis combien de temps — jamais le code", () => {
    gardeDemande("maison", demande);
    expect(demandeGardee("maison", 1_012_500)).toEqual({ ...demande, age: 12 });
    expect(demandeGardee("autre", 1_012_500)).toBeNull();
  });
  test("passé dix minutes, ou avant d'avoir été demandée (l'horloge a bougé) : rien", () => {
    gardeDemande("maison", demande);
    expect(demandeGardee("maison", 1_000_000 + DEMANDE_VAUT_MS)).toBeNull();
    expect(demandeGardee("maison", 999_999)).toBeNull();
    expect(demandeGardee("maison")).toBeNull();
  });
  test("le code accepté, ou le numéro modifié : oubliée ; illisible ou trafiquée : rien", () => {
    gardeDemande("maison", demande);
    gardeDemande("maison", null);
    expect(demandeGardee("maison", 1_000_001)).toBeNull();
    for (const x of ["{cassé", "null", JSON.stringify({ canal: "pigeon", valeur: "x", le: 1 }), JSON.stringify({ canal: "sms", valeur: 3, le: 1 }), JSON.stringify({ canal: "email", valeur: "a@b.tn" })]) {
      session.donnees.set("skanecom.code-demande.maison", x);
      expect(demandeGardee("maison", 2)).toBeNull();
    }
  });
  test("« Se déconnecter » : rien ne reste de l'acheteur dans l'onglet (N026), et un stockage fermé ne gêne pas", () => {
    gardeDemande("maison", demande);
    gardeSaisie("maison", { ville: "Sfax" });
    gardeCode("maison", "ETE");
    noteCommandePassee("maison", "MAY-1");
    cleDeCommande("maison", "e");
    gardeSaisie("autre", { ville: "Sousse" });
    oublieAcheteur("maison");
    expect([...session.donnees.keys()]).toEqual(["skanecom.saisie.autre"]);
    expect([...appareil.donnees.keys()].filter((k) => k.endsWith(".maison"))).toEqual([]);
    poseSession(stockageRefuse);
    expect(() => { gardeDemande("maison", demande); gardeDemande("maison", null); oublieAcheteur("maison"); }).not.toThrow();
    expect(demandeGardee("maison")).toBeNull();
  });
});

describe("l'envoi sans réponse : la clé seule, un jour, sur l'appareil (alpha, clients N058)", () => {
  const cle = `cmd-${"0123456789abcdef".repeat(2)}`;
  beforeEach(() => { session = stockageFactice(); appareil = stockageFactice(); poseSession(session); });
  afterEach(() => setSystemTime());
  test("noté puis relu, même dans un autre onglet ; rien d'autre que la clé, l'heure et l'express", () => {
    noteEnvoi("maison", cle, false);
    poseSession(stockageFactice());
    expect(envoiSansReponse("maison")).toMatchObject({ cle, express: false });
    expect(envoiSansReponse("autre")).toBeNull();
    expect(Object.keys(JSON.parse(appareil.donnees.get("skanecom.envoi.maison")!)).sort()).toEqual(["cle", "express", "le"]);
    noteEnvoi("maison", cle, true);
    expect(envoiSansReponse("maison")?.express).toBe(true);
  });
  test("passé un jour, il ne vaut plus ; une heure d'avance non plus", () => {
    setSystemTime(new Date("2027-01-04T10:00:00Z"));
    noteEnvoi("maison", cle, false);
    setSystemTime(new Date("2027-01-05T09:59:00Z"));
    expect(envoiSansReponse("maison")).not.toBeNull();
    setSystemTime(new Date("2027-01-05T10:00:00Z"));
    expect(envoiSansReponse("maison")).toBeNull();
    setSystemTime(new Date("2027-01-04T09:00:00Z"));
    expect(envoiSansReponse("maison")).toBeNull();
  });
  test("oublié à la réponse, à la page de fin et à la déconnexion", () => {
    for (const oublie of [oublieEnvoi, oublieCleDeCommande, oublieAcheteur]) {
      noteEnvoi("maison", cle, false);
      oublie("maison");
      expect(envoiSansReponse("maison")).toBeNull();
    }
  });
  test("une valeur étrangère ou un stockage bloqué : rien, sans erreur", () => {
    for (const v of ["", "null", "{", "[]", '{"cle":"x","le":1}', JSON.stringify({ cle: "cmd-court", le: Date.now() })]) {
      appareil.donnees.set("skanecom.envoi.maison", v);
      expect(envoiSansReponse("maison")).toBeNull();
    }
    poseSession(stockageRefuse, stockageRefuse);
    expect(() => { noteEnvoi("maison", cle, false); oublieEnvoi("maison"); }).not.toThrow();
    expect(envoiSansReponse("maison")).toBeNull();
  });
});

describe("cleVille : la même question ne se pose qu'une fois (clients N082)", () => {
  test("« Monastir » ou « monastir  », c'est la même ; un autre gouvernorat, une autre question", () => {
    expect(cleVille("Monastir", "tunis")).toBe(cleVille(" monastir ", "tunis"));
    expect(cleVille("Monastir", "tunis")).not.toBe(cleVille("Monastir", "sousse"));
  });
});

describe("villeAilleurs : « Kairouan » avec Tunis (clients N055)", () => {
  const tous = GOUVERNORATS_SECOURS;
  test("la ville est connue ailleurs : le bon gouvernorat est rendu", () => {
    expect(villeAilleurs("Kairouan", "tunis", tous)?.nom).toBe("Kairouan");
    expect(villeAilleurs("Djerba", "sfax", tous)?.code).toBe("medenine");
    expect(villeAilleurs("La Marsa", "ariana", tous)?.code).toBe("tunis");
  });
  test("rien à dire : même gouvernorat, ville inconnue, gouvernorat pas encore choisi", () => {
    expect(villeAilleurs("Kairouan", "kairouan", tous)).toBeNull();
    expect(villeAilleurs("Oued Zarga", "tunis", tous)).toBeNull();
    expect(villeAilleurs("Kairouan", "", tous)).toBeNull();
  });
  test("« Tunis » écrit depuis la banlieue passe", () => {
    for (const g of ["ariana", "ben-arous", "manouba"]) expect(villeAilleurs("Tunis", g, tous)).toBeNull();
    expect(villeAilleurs("Tunis", "sfax", tous)?.code).toBe("tunis");
  });
});

describe("gouvernoratDeVille : la ville tapée dit son gouvernorat", () => {
  const tous = GOUVERNORATS_SECOURS;
  test("une ville qui porte le nom de son gouvernorat", () => {
    expect(gouvernoratDeVille("Sfax", tous)).toBe("sfax");
    expect(gouvernoratDeVille("Tunis", tous)).toBe("tunis");
  });
  test("accents, casse, tirets et espaces ne comptent pas", () => {
    expect(gouvernoratDeVille("  MÉDENINE ", tous)).toBe("medenine");
    expect(gouvernoratDeVille("gabes", tous)).toBe("gabes");
    expect(gouvernoratDeVille("Ben-Arous", tous)).toBe("ben-arous");
    expect(gouvernoratDeVille("ben arous", tous)).toBe("ben-arous");
    expect(gouvernoratDeVille("Sidi   Bouzid", tous)).toBe("sidi-bouzid");
  });
  test("le code du gouvernorat est compris aussi : « Kef »", () => {
    expect(gouvernoratDeVille("Kef", tous)).toBe("kef");
    expect(gouvernoratDeVille("Le Kef", tous)).toBe("kef");
    expect(gouvernoratDeVille("El Kef", tous)).toBe("kef");
  });
  test("les villes courantes qui n'ont pas le nom de leur gouvernorat", () => {
    expect(gouvernoratDeVille("Djerba", tous)).toBe("medenine");
    expect(gouvernoratDeVille("Houmt Souk", tous)).toBe("medenine");
    expect(gouvernoratDeVille("Zarzis", tous)).toBe("medenine");
    expect(gouvernoratDeVille("La Marsa", tous)).toBe("tunis");
    expect(gouvernoratDeVille("Hammamet", tous)).toBe("nabeul");
    expect(gouvernoratDeVille("Ennasr", tous)).toBe("ariana");
    expect(gouvernoratDeVille("El Mourouj", tous)).toBe("ben-arous");
    expect(gouvernoratDeVille("Douar Hicher", tous)).toBe("manouba");
    expect(gouvernoratDeVille("Hammam Sousse", tous)).toBe("sousse");
    expect(gouvernoratDeVille("Ksar Hellal", tous)).toBe("monastir");
    expect(gouvernoratDeVille("El Jem", tous)).toBe("mahdia");
    expect(gouvernoratDeVille("Sakiet Ezzit", tous)).toBe("sfax");
    expect(gouvernoratDeVille("Mareth", tous)).toBe("gabes");
    expect(gouvernoratDeVille("Menzel Bourguiba", tous)).toBe("bizerte");
    expect(gouvernoratDeVille("Nefta", tous)).toBe("tozeur");
    expect(gouvernoratDeVille("Douz", tous)).toBe("kebili");
    expect(gouvernoratDeVille("Metlaoui", tous)).toBe("gafsa");
  });
  test("les accents, apostrophes et tirets d'une ville sont pliés : « Sidi Bou Saïd », « Hammam-Lif », « Kalaat el-Andalous »", () => {
    expect(gouvernoratDeVille("Sidi Bou Saïd", tous)).toBe("tunis");
    expect(gouvernoratDeVille("Hammam-Lif", tous)).toBe("ben-arous");
    expect(gouvernoratDeVille("Kalaat el-Andalous", tous)).toBe("ariana");
    expect(gouvernoratDeVille("Radès", tous)).toBe("ben-arous");
    expect(gouvernoratDeVille("la.goulette", tous)).toBe("tunis");
  });
  test("une ville partagée entre deux gouvernorats (El Menzah) ne présélectionne rien", () => {
    expect(gouvernoratDeVille("El Menzah", tous)).toBeNull();
  });
  test("une ville inconnue ne présélectionne rien", () => {
    expect(gouvernoratDeVille("Paris", tous)).toBeNull();
  });
  test("moins de trois lettres : rien", () => {
    expect(gouvernoratDeVille("", tous)).toBeNull();
    expect(gouvernoratDeVille("Sf", tous)).toBeNull();
    expect(gouvernoratDeVille("  a  ", tous)).toBeNull();
  });
  test("un gouvernorat absent de la liste servie n'est jamais rendu", () => {
    const sansMedenine = tous.filter((x) => x.code !== "medenine");
    expect(gouvernoratDeVille("Djerba", sansMedenine)).toBeNull();
    expect(gouvernoratDeVille("Djerba", [])).toBeNull();
  });
  test("une ville n'est jamais prise pour un préfixe : « Sfaxien » n'est pas Sfax", () => {
    expect(gouvernoratDeVille("Sfaxien", tous)).toBeNull();
  });
});

test("exempleNumero : comme les vrais numéros de la boutique (N036)", () => {
  expect(exempleNumero("may", "maymar", 2026)).toBe("MAY-2026-00012");
  expect(exempleNumero("", "chez-nadia", 2026)).toBe("CHE-2026-00012");
  expect(exempleNumero(undefined, "a-1-b", 2027)).toBe("A1B-2027-00012");
});

test("manqueGratuite : dit seulement quand on y est presque (N024)", () => {
  const d = (sous: number, frais: number | null = 7000, seuil: number | null = 150_000) => manqueGratuite({ frais_livraison_millimes: frais, seuil_gratuite_millimes: seuil, sous_total_millimes: sous });
  expect(d(147_000)).toBe(3000);
  expect(d(112_500)).toBe(37_500);
  expect(d(112_499)).toBeNull();
  expect(d(150_000)).toBeNull();
  expect(d(147_000, 0)).toBeNull();
  expect(d(147_000, null)).toBeNull();
  expect(d(147_000, 7000, null)).toBeNull();
});
