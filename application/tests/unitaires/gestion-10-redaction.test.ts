import { beforeEach, describe, expect, mock, test } from "bun:test";

/* La rédaction assistée : les faits envoyés au modèle de Workers AI, le
   nettoyage de ce qu'il rend, le brouillon d'essai en local. La liaison AI
   n'existe que dans un Worker : « cloudflare:workers » est remplacé par un
   double dont `env.AI` est un faux modèle que chaque test règle. */

const envCf: Record<string, unknown> = {};
mock.module("cloudflare:workers", () => ({ env: envCf }));

const { CONSIGNES, MODELE_REDACTION, brouillonEssai, demande, nettoie, rediger } = await import("@/lib/gestion/redaction");
type Faits = Parameters<typeof demande>[0];

let appels: { modele: string; entree: Record<string, unknown> }[] = [];
function modele(rend: () => unknown) {
  envCf.AI = {
    run: async (m: string, entree: Record<string, unknown>) => {
      appels.push({ modele: m, entree });
      return rend();
    },
  };
}
beforeEach(() => {
  appels = [];
  delete envCf.AI;
});

const VALISE: Faits = {
  nom: "Valise rigide 4 roues",
  rayon: "Valises",
  marque: "Delsey",
  declinaisons: [{ axe: "Taille", valeurs: ["Cabine 55 cm", "Moyenne 65 cm"] }, { axe: "Couleur", valeurs: [] }],
  caracteristiques: [{ libelle: "Poids", valeur: "3,2 kg" }, { libelle: "Matière", valeur: "Polycarbonate" }],
  notes: "  Roues silencieuses, serrure TSA  ",
};
const NU: Faits = { nom: "Sac", rayon: null, marque: null, declinaisons: [], caracteristiques: [], notes: "" };
const LONG = "Cette valise rigide accompagne vos voyages courts. Elle passe en cabine et roule sans bruit.";

describe("les consignes du modèle", () => {
  test("le modèle de Workers AI choisi pour le français", () => {
    expect(MODELE_REDACTION).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  });

  test("les règles du ton des boutiques : vouvoiement, ni point d'exclamation, ni superlatif, ni prix, rien d'inventé", () => {
    expect(CONSIGNES).toContain("au vouvoiement");
    expect(CONSIGNES).toContain("aucun point d'exclamation");
    expect(CONSIGNES).toContain("aucun prix");
    expect(CONSIGNES).toContain("n'inventez rien");
    expect(CONSIGNES).toContain("entre 60 et 150 mots");
    expect(CONSIGNES.split("\n").length).toBeGreaterThan(5);
  });
});

describe("demande — les faits, un par ligne", () => {
  test("le nom, le rayon, la marque, les déclinaisons proposées, les caractéristiques, puis les notes", () => {
    expect(demande(VALISE)).toBe([
      "Produit : Valise rigide 4 roues",
      "Rayon : Valises",
      "Marque : Delsey",
      "Taille proposées : Cabine 55 cm, Moyenne 65 cm",
      "Poids : 3,2 kg",
      "Matière : Polycarbonate",
      "Notes du commerçant : Roues silencieuses, serrure TSA",
    ].join("\n"));
  });

  test("un axe sans valeur n'est pas mentionné", () => {
    expect(demande(VALISE)).not.toContain("Couleur");
  });

  test("sans rayon, marque, déclinaison ni notes : le nom seul", () => {
    expect(demande(NU)).toBe("Produit : Sac");
  });

  test("des notes faites d'espaces ne comptent pas", () => {
    expect(demande({ ...NU, notes: "   \n  " })).toBe("Produit : Sac");
  });
});

describe("nettoie — le texte rendu, propre", () => {
  test("le préfixe « Description : » est retiré", () => {
    expect(nettoie("Description : Une valise légère.")).toBe("Une valise légère.");
    expect(nettoie("DESCRIPTION:Une valise légère.")).toBe("Une valise légère.");
  });

  test("le gras (** et __) et les titres (#) disparaissent", () => {
    expect(nettoie("## Valise\nUne **valise** __légère__.")).toBe("Valise\nUne valise légère.");
  });

  test("les puces « • » et « * » deviennent des tirets", () => {
    expect(nettoie("Points forts.\n• Quatre roues\n* Serrure TSA\n- Poignée")).toBe("Points forts.\n- Quatre roues\n- Serrure TSA\n- Poignée");
  });

  test("aucun point d'exclamation : il devient un point", () => {
    expect(nettoie("Partez léger ! Elle vous suit partout !!")).toBe("Partez léger. Elle vous suit partout.");
  });

  test("les points de suspension et les points doublés se réduisent à un point", () => {
    expect(nettoie("Une valise... légère.. et solide.")).toBe("Une valise. légère. et solide.");
  });

  test("les fins de ligne Windows deviennent des fins de ligne simples ; plus de deux lignes vides se réduisent", () => {
    expect(nettoie("Premier.\r\n\r\n\r\n\r\nSecond.\rTroisième.")).toBe("Premier.\n\nSecond.\nTroisième.");
  });

  test("les espaces en fin de ligne disparaissent", () => {
    expect(nettoie("Ligne une.   \nLigne deux.\t\n")).toBe("Ligne une.\nLigne deux.");
  });

  test("les guillemets d'enveloppe sont retirés (droits, chevrons, anglais)", () => {
    expect(nettoie('"Une valise légère."')).toBe("Une valise légère.");
    expect(nettoie("« Une valise légère. »")).toBe("Une valise légère.");
    expect(nettoie("“Une valise légère.”")).toBe("Une valise légère.");
  });

  test("un texte trop long est coupé à 2 000 caractères", () => {
    const long = "Une phrase courte. ".repeat(200);
    const propre = nettoie(long);
    expect(propre.length).toBeLessThanOrEqual(2000);
    expect(long.startsWith(propre)).toBe(true);
  });

  test("un texte déjà propre est rendu tel quel (idempotence)", () => {
    const propre = "Une valise rigide pour la cabine.\n\n- Taille : Cabine 55 cm\n- Poids : 3,2 kg";
    expect(nettoie(propre)).toBe(propre);
    expect(nettoie(nettoie("## Titre\n**Gras** !"))).toBe(nettoie("## Titre\n**Gras** !"));
  });

  test("un texte vide reste vide", () => {
    expect(nettoie("")).toBe("");
    expect(nettoie("   \n\n  ")).toBe("");
  });

  test("un guillemet qui ouvre le texte sans l'envelopper n'est pas retiré (« Cabine » est une valise… garde son « Cabine »)", () => {
    // Avant : nettoie("« Cabine » est une valise légère.") rendait « Cabine » est une valise légère. sans son chevron ouvrant :
    // « Cabine » est une valise légère. → Cabine » est une valise légère.
    expect(nettoie("« Cabine » est une valise légère.")).toBe("« Cabine » est une valise légère.");
    expect(nettoie('"Cabine" est une valise légère.')).toBe('"Cabine" est une valise légère.');
    expect(nettoie("“Cabine” est une valise légère.")).toBe("“Cabine” est une valise légère.");
  });

  test("un guillemet qui ferme le texte sans l'envelopper n'est pas retiré (… la gamme « Voyage » garde son chevron fermant)", () => {
    expect(nettoie("Une valise de la gamme « Voyage »")).toBe("Une valise de la gamme « Voyage »");
    expect(nettoie('Une valise de la gamme "Voyage"')).toBe('Une valise de la gamme "Voyage"');
    // Un nom cité à chaque bout n'est pas une enveloppe non plus.
    expect(nettoie("« Cabine » ou « Voyage »")).toBe("« Cabine » ou « Voyage »");
  });

  test("une enveloppe autour d'un texte qui cite un nom est retirée, la citation reste", () => {
    expect(nettoie("« « Cabine » est une valise légère. »")).toBe("« Cabine » est une valise légère.");
    expect(nettoie("“La gamme « Voyage » voyage léger.”")).toBe("La gamme « Voyage » voyage léger.");
  });

  test("le guillemet qu'une réponse coupée laisse seul à un bout est retiré", () => {
    expect(nettoie("« Une valise légère, pour")).toBe("Une valise légère, pour");
    expect(nettoie("Une valise légère. »")).toBe("Une valise légère.");
    expect(nettoie('"')).toBe("");
  });
});

describe("brouillonEssai — en local, les faits seuls mis en phrases", () => {
  test("une tête (nom, marque, rayon, notes), puis la liste des déclinaisons et caractéristiques", () => {
    expect(brouillonEssai(VALISE)).toBe([
      "[Brouillon d'essai, sans modèle de langue : en local, la rédaction n'existe qu'en ligne.]",
      "Valise rigide 4 roues, de Delsey, au rayon valises. Roues silencieuses, serrure TSA.",
      "- Taille : Cabine 55 cm, Moyenne 65 cm\n- Poids : 3,2 kg\n- Matière : Polycarbonate",
    ].join("\n\n"));
  });

  test("il dit qu'il est un brouillon d'essai", () => {
    expect(brouillonEssai(NU)).toStartWith("[Brouillon d'essai");
  });

  test("sans marque, rayon, notes ni liste : le nom seul, sans liste vide", () => {
    expect(brouillonEssai(NU)).toBe("[Brouillon d'essai, sans modèle de langue : en local, la rédaction n'existe qu'en ligne.]\n\nSac.");
  });

  test("des notes déjà terminées par un point n'en prennent pas un second", () => {
    expect(brouillonEssai({ ...NU, notes: "Cuir de Kairouan." })).toContain("Sac. Cuir de Kairouan.");
    expect(brouillonEssai({ ...NU, notes: "Cuir de Kairouan." })).not.toContain("..");
  });

  test("la marque seule, ou le rayon seul (mis en minuscules)", () => {
    expect(brouillonEssai({ ...NU, marque: "Samsonite" })).toContain("\n\nSac, de Samsonite.");
    expect(brouillonEssai({ ...NU, rayon: "Sacs de Voyage" })).toContain("\n\nSac, au rayon sacs de voyage.");
  });
});

describe("rediger — le brouillon du modèle, ou celui d'essai en local", () => {
  test("le modèle reçoit les consignes et les faits ; son texte revient nettoyé", async () => {
    modele(() => ({ response: `Description : ${LONG} Partez léger !` }));
    const r = await rediger(VALISE, false);
    expect(r).toEqual({ texte: `${LONG} Partez léger.`, essai: false });
    expect(appels).toHaveLength(1);
    expect(appels[0].modele).toBe(MODELE_REDACTION);
    expect(appels[0].entree).toEqual({
      messages: [{ role: "system", content: CONSIGNES }, { role: "user", content: demande(VALISE) }],
      max_tokens: 420,
      temperature: 0.4,
    });
  });

  test("un modèle qui rend directement une chaîne est lu aussi", async () => {
    modele(() => LONG);
    expect(await rediger(VALISE, false)).toEqual({ texte: LONG, essai: false });
  });

  test("même en local, le modèle a la priorité quand la liaison existe", async () => {
    modele(() => ({ response: LONG }));
    expect(await rediger(VALISE, true)).toEqual({ texte: LONG, essai: false });
  });

  test("un texte de moins de 40 caractères n'est pas utilisable : erreur en ligne", async () => {
    modele(() => ({ response: "Une valise." }));
    await expect(rediger(VALISE, false)).rejects.toThrow("Rédaction : le modèle n'a rien rendu d'utilisable");
  });

  test("une réponse sans texte (objet vide, null) n'est pas utilisable", async () => {
    modele(() => ({}));
    await expect(rediger(VALISE, false)).rejects.toThrow("le modèle n'a rien rendu d'utilisable");
    modele(() => null);
    await expect(rediger(VALISE, false)).rejects.toThrow("le modèle n'a rien rendu d'utilisable");
  });

  test("un texte court en local : le brouillon d'essai, dit tel", async () => {
    modele(() => ({ response: "Court." }));
    expect(await rediger(VALISE, true)).toEqual({ texte: brouillonEssai(VALISE), essai: true });
  });

  test("sans liaison AI, en ligne : une erreur qui dit ce qui manque", async () => {
    await expect(rediger(VALISE, false)).rejects.toThrow("Rédaction : la liaison AI manque au Worker (cloudflare.config.ts)");
  });

  test("sans liaison AI, en local : le brouillon d'essai", async () => {
    expect(await rediger(NU, true)).toEqual({ texte: brouillonEssai(NU), essai: true });
  });

  test("une panne du modèle remonte avec son message, préfixée de « Rédaction : »", async () => {
    modele(() => { throw new Error("quota dépassé"); });
    await expect(rediger(VALISE, false)).rejects.toThrow("Rédaction : quota dépassé");
  });

  test("une panne qui n'est pas une Error est dite telle quelle", async () => {
    envCf.AI = { run: () => Promise.reject("délai dépassé") };
    await expect(rediger(VALISE, false)).rejects.toThrow("Rédaction : délai dépassé");
  });

  test("une panne du modèle en local : le brouillon d'essai", async () => {
    modele(() => { throw new Error("hors ligne"); });
    expect(await rediger(VALISE, true)).toEqual({ texte: brouillonEssai(VALISE), essai: true });
  });
});
