import { describe, expect, test } from "bun:test";
import {
  ACCENTS, AMBIANCES, FONDS, REGLAGES_BASCULES, REGLAGES_EDITEUR,
  avecAccent, contenuDe, contenuRecu, encrePour, memeContenu, paletteDerivee, photosDe, problemesReglages,
  motLisible, rapportLisible, reglagesLus, sectionsDeStructure, verdicts, versBase,
  type ContenuApparence, type Mode, type Palette,
} from "@/lib/apparence";
import { contraste, estHex } from "@/lib/couleur";
import { MAX_SECTIONS, versBase as accueilVersBase, type SectionBrute } from "@/lib/gestion/accueil";
import { JETONS_COULEUR, STRUCTURES, definitionDe } from "@/lib/theme";

/** Un générateur pseudo-aléatoire à graine : les mêmes couleurs à chaque passage. */
function hasard(graine: number) {
  let x = graine >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}
const hexAuHasard = (h: () => number) => `#${Array.from({ length: 3 }, () => Math.floor(h() * 256).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** Les contrastes que la palette dérivée promet (WCAG 2.2 AA). */
function verifiePromesses(p: Palette) {
  expect(contraste(p.encre_doux, p.fond)).toBeGreaterThanOrEqual(4.5);
  expect(contraste(p.contour_champ, p.surface)).toBeGreaterThanOrEqual(3);
  expect(contraste(p.accent_clair, p.encre)).toBeGreaterThanOrEqual(4.5);
  expect(contraste(p.succes, p.fond)).toBeGreaterThanOrEqual(4.5);
  expect(contraste(p.erreur, p.fond)).toBeGreaterThanOrEqual(4.5);
  expect(contraste(p.alerte, p.fond)).toBeGreaterThanOrEqual(4.5);
}

describe("reglagesLus — les réglages de l'en-tête et du pied, chacun de son type", () => {
  test("rien de lisible : aucun réglage", () => {
    expect(reglagesLus(null)).toEqual({});
    expect(reglagesLus(undefined)).toEqual({});
    expect(reglagesLus("vitrine.annonce")).toEqual({});
    expect(reglagesLus(42)).toEqual({});
  });

  test("complets : les neuf réglages de l'éditeur, textes vides et bascules éteintes par défaut (les conseils au menu compris)", () => {
    expect(reglagesLus(null, true)).toEqual({
      "vitrine.annonce": "", "vitrine.annonce_jusquau": "", "contact.instagram": "", "contact.facebook": "", "contact.tiktok": "", "contact.horaires": "",
      "vitrine.whatsapp_flottant": false, "vitrine.signature_pied": false, "vitrine.conseils_menu": false,
    });
  });

  test("seules les clés de l'éditeur sont gardées : une clé inconnue ne part pas vers la base", () => {
    expect(reglagesLus({ "vitrine.annonce": "Soldes d'hiver", "paiement.konnect_actif": true, "autre": "x" })).toEqual({ "vitrine.annonce": "Soldes d'hiver" });
  });

  test("un texte doit être une chaîne, une bascule un booléen : « true » en texte n'allume rien", () => {
    expect(reglagesLus({
      "vitrine.whatsapp_flottant": "true", "vitrine.signature_pied": 1, "contact.instagram": 42, "contact.horaires": null,
    })).toEqual({});
  });

  test("une bascule booléenne est gardée, éteinte comme allumée", () => {
    expect(reglagesLus({ "vitrine.whatsapp_flottant": true, "vitrine.signature_pied": false })).toEqual({ "vitrine.whatsapp_flottant": true, "vitrine.signature_pied": false });
  });

  test("complets : ce qui est lu passe par-dessus les défauts, le reste garde son défaut", () => {
    const r = reglagesLus({ "contact.instagram": "@maison.selma", "vitrine.signature_pied": true }, true);
    expect(r["contact.instagram"]).toBe("@maison.selma");
    expect(r["vitrine.signature_pied"]).toBe(true);
    expect(r["vitrine.annonce"]).toBe("");
    expect(r["vitrine.whatsapp_flottant"]).toBe(false);
  });

  test("les bascules sont des réglages de l'éditeur", () => {
    for (const b of REGLAGES_BASCULES) expect(REGLAGES_EDITEUR as readonly string[]).toContain(b);
  });
});

describe("problemesReglages — les règles de la base, dites sous le champ avant l'envoi", () => {
  test("rien à dire quand il n'y a rien, ou que tout est vide", () => {
    expect(problemesReglages(undefined)).toEqual({});
    expect(problemesReglages({})).toEqual({});
    expect(problemesReglages(reglagesLus(null, true))).toEqual({});
  });

  test("une annonce de 140 caractères passe, 141 non", () => {
    expect(problemesReglages({ "vitrine.annonce": "a".repeat(140) })).toEqual({});
    expect(problemesReglages({ "vitrine.annonce": "a".repeat(141) })["vitrine.annonce"]).toBe("140 caractères au plus.");
  });

  test("les espaces autour de l'annonce ne comptent pas (la base les ôte aussi)", () => {
    expect(problemesReglages({ "vitrine.annonce": `   ${"a".repeat(140)}   ` })).toEqual({});
  });

  test("les lettres accentuées comptent pour un caractère chacune", () => {
    expect(problemesReglages({ "vitrine.annonce": "é".repeat(140) })).toEqual({});
  });

  test("un emoji compte pour un caractère, comme en base (char_length) : 140 passent, 141 non", () => {
    expect(problemesReglages({ "vitrine.annonce": `${"a".repeat(139)}🚚` })).toEqual({});
    expect(problemesReglages({ "vitrine.annonce": `${"a".repeat(140)}🚚` })["vitrine.annonce"]).toBe("140 caractères au plus.");
    expect(problemesReglages({ "contact.horaires": `${"a".repeat(159)}🕘` })).toEqual({});
    expect(problemesReglages({ "contact.horaires": `${"a".repeat(160)}🕘` })["contact.horaires"]).toBe("160 caractères au plus.");
  });

  test("des horaires de 160 caractères passent, 161 non", () => {
    expect(problemesReglages({ "contact.horaires": "h".repeat(160) })).toEqual({});
    expect(problemesReglages({ "contact.horaires": "h".repeat(161) })["contact.horaires"]).toBe("160 caractères au plus.");
  });

  test("Instagram : le compte, avec ou sans @, ou l'adresse https du profil", () => {
    for (const ok of ["@maison.selma", "maison.selma", "maison_selma", "https://instagram.com/maison.selma", "https://www.instagram.com/maison.selma/", "HTTPS://WWW.INSTAGRAM.COM/Maison.Selma"]) {
      expect(problemesReglages({ "contact.instagram": ok })).toEqual({});
    }
  });

  test("Instagram : une adresse http, un autre site, un espace ou un compte de 31 caractères sont refusés", () => {
    for (const ko of ["http://instagram.com/maison", "https://evil.tn/instagram.com/maison", "@maison selma", "a".repeat(31), "maison-selma", "https://instagram.com/maison/photos"]) {
      expect(problemesReglages({ "contact.instagram": ko })["contact.instagram"]).toContain("@maison.selma");
    }
  });

  test("Instagram : un compte de 30 caractères passe", () => {
    expect(problemesReglages({ "contact.instagram": `@${"a".repeat(30)}` })).toEqual({});
  });

  test("TikTok : le compte, ou l'adresse du profil avec son @", () => {
    for (const ok of ["@maison.selma", "maison.selma", "https://tiktok.com/@maison.selma", "https://www.tiktok.com/@maison.selma/"]) {
      expect(problemesReglages({ "contact.tiktok": ok })).toEqual({});
    }
  });

  test("TikTok : une adresse de profil sans @ est refusée, avec l'aide qui le montre", () => {
    expect(problemesReglages({ "contact.tiktok": "https://tiktok.com/maison.selma" })["contact.tiktok"]).toBe("Le compte (« @maison.selma ») ou l'adresse du profil (https://tiktok.com/@…).");
  });

  test("Facebook : le nom de la page, ou son adresse (sous-domaine m. compris)", () => {
    for (const ok of ["maison.selma", "maison-selma", "MaisonSelma2026", "https://facebook.com/maison.selma", "https://www.facebook.com/maison.selma", "https://m.facebook.com/profile.php?id=100012345678"]) {
      expect(problemesReglages({ "contact.facebook": ok })).toEqual({});
    }
  });

  test("Facebook : un nom avec espace, un @, ou une adresse qui glisse du HTML est refusé", () => {
    for (const ko of ["maison selma", "@maison.selma", "https://facebook.com/<script>", "http://facebook.com/maison", "https://facebook.com.evil.tn/x"]) {
      expect(problemesReglages({ "contact.facebook": ko })["contact.facebook"]).toBe("Le nom de la page (facebook.com/…) ou son adresse.");
    }
  });

  test("plusieurs problèmes sont dits ensemble, chacun sous son champ", () => {
    const p = problemesReglages({ "vitrine.annonce": "x".repeat(200), "contact.instagram": "pas un compte!", "contact.tiktok": "@ok", "contact.facebook": "ok" });
    expect(Object.keys(p).sort()).toEqual(["contact.instagram", "vitrine.annonce"]);
  });
});

describe("contenuDe — le contenu effectif d'un thème lu en base", () => {
  test("rien de lisible : le gabarit éditorial, ses couleurs, ses polices, son style", () => {
    for (const brut of [null, undefined, "editorial", 12, {}]) {
      const c = contenuDe(brut);
      const def = definitionDe("editorial");
      expect(c.code).toBe("editorial");
      expect(c.couleurs).toEqual(def.couleurs);
      expect(c.polices).toEqual(def.polices);
      expect(c.style).toEqual(def.style);
      expect("sections" in c).toBe(false);
      expect("reglages" in c).toBe(false);
    }
  });

  test("la structure est gardée, un ancien nom mène à sa structure d'aujourd'hui", () => {
    expect(contenuDe({ code: "bento" }).code).toBe("bento");
    expect(contenuDe({ code: "monoproduit" }).code).toBe("monoproduit");
    expect(contenuDe({ code: "catalogue_technique" }).code).toBe("technique");
    expect(contenuDe({ code: "inconnu" }).code).toBe("editorial");
  });

  test("les couleurs propres passent par-dessus le gabarit, en majuscules", () => {
    const c = contenuDe({ code: "technique", couleurs: { accent: "#ff5500", fond: "#fafafa" } });
    expect(c.couleurs.accent).toBe("#FF5500");
    expect(c.couleurs.fond).toBe("#FAFAFA");
    expect(c.couleurs.encre).toBe(definitionDe("technique").couleurs.encre);
  });

  test("une couleur illisible (nom, #RGB court, nombre) laisse celle du gabarit", () => {
    const def = definitionDe("editorial").couleurs;
    const c = contenuDe({ couleurs: { accent: "red", fond: "#FFF", encre: 0x141414, inconnu: "#000000" } });
    expect(c.couleurs).toEqual(def);
  });

  test("les treize jetons de couleur sont toujours là, tous en #RRGGBB", () => {
    const c = contenuDe({ couleurs: { accent: "#abcdef" } });
    expect(Object.keys(c.couleurs).sort()).toEqual([...JETONS_COULEUR].sort());
    for (const j of JETONS_COULEUR) expect(estHex(c.couleurs[j])).toBe(true);
  });

  test("une police de titres connue est gardée ; une police de titres seule ne vaut pas pour le texte courant", () => {
    const c = contenuDe({ polices: { titres: "bodoni-moda", texte: "bodoni-moda" } });
    expect(c.polices.titres).toBe("bodoni-moda");
    expect(c.polices.texte).toBe(definitionDe("editorial").polices.texte);
  });

  test("une police inconnue laisse celle du gabarit", () => {
    const c = contenuDe({ code: "technique", polices: { titres: "comic-sans", texte: 3 } });
    expect(c.polices).toEqual(definitionDe("technique").polices);
  });

  test("le style est relu réglage par réglage : une valeur hors liste garde le choix du gabarit", () => {
    const c = contenuDe({ style: { coins: "ronds", mode: "fluo", boutons: "pilule" } });
    expect(c.style.coins).toBe("ronds");
    expect(c.style.boutons).toBe("pilule");
    expect(c.style.mode).toBe(definitionDe("editorial").style.mode);
  });

  test("les sections connues sont gardées, chacune avec une clé locale ; l'inconnu est écarté", () => {
    const c = contenuDe({ sections: [{ type: "hero" }, { type: "inconnue" }, null, "texte", { type: 3 }, { type: "selection", nombre: 4 }] });
    expect(c.sections).toEqual([
      { type: "hero", cle: "s0" },
      { type: "selection", nombre: 4, cle: "s1" },
    ] as SectionBrute[]);
  });

  test("des sections qui ne sont pas une liste se lisent « celles de la structure » (null)", () => {
    expect(contenuDe({ sections: "hero" }).sections).toBeNull();
    expect(contenuDe({ sections: null }).sections).toBeNull();
    expect(contenuDe({ sections: { type: "hero" } }).sections).toBeNull();
  });

  test("une liste vide de sections reste une liste vide", () => {
    expect(contenuDe({ sections: [] }).sections).toEqual([]);
  });

  test("les réglages changés sont gardés seuls, et seulement s'il y en a", () => {
    expect(contenuDe({ reglages: { "vitrine.annonce": "Nouvelle collection", bidon: 1 } }).reglages).toEqual({ "vitrine.annonce": "Nouvelle collection" });
    expect("reglages" in contenuDe({ reglages: { bidon: 1 } })).toBe(false);
  });
});

describe("versBase — ce que la base reçoit", () => {
  test("le contenu tel quel : la structure, les treize couleurs, les deux polices, tout le style", () => {
    const c = contenuDe({ code: "bento" });
    const b = versBase(c);
    expect(Object.keys(b)).toEqual(["code", "couleurs", "polices", "style"]);
    expect(b.code).toBe("bento");
    expect(b.couleurs).toEqual(c.couleurs);
    expect(b.style).toEqual(c.style);
  });

  test("les objets envoyés sont des copies : les modifier ne touche pas le contenu de l'écran", () => {
    const c = contenuDe({});
    const b = versBase(c) as { couleurs: Palette };
    b.couleurs.accent = "#000000";
    expect(c.couleurs.accent).toBe(definitionDe("editorial").couleurs.accent);
  });

  test("sans sections, rien ; avec null, null (« celles de la structure »)", () => {
    expect("sections" in versBase(contenuDe({}))).toBe(false);
    expect(versBase({ ...contenuDe({}), sections: null }).sections).toBeNull();
  });

  test("les sections partent sans leur clé locale, les textes nettoyés", () => {
    const c: ContenuApparence = { ...contenuDe({}), sections: [{ cle: "s0", type: "hero", textes: { titre_fr: "  Bienvenue  ", sous_titre_fr: "" } }] };
    expect(versBase(c).sections).toEqual([{ type: "hero", textes: { titre_fr: "Bienvenue" } }]);
  });

  test("un accueil illisible part comme une liste vide (la route, elle, le refuse : contenuRecu)", () => {
    const c: ContenuApparence = { ...contenuDe({}), sections: [{ cle: "s0", type: "hero", lien: "//ailleurs.tn" }] };
    expect(versBase(c).sections).toEqual([]);
  });

  test("les réglages ne partent que s'il y en a", () => {
    expect("reglages" in versBase({ ...contenuDe({}), reglages: {} })).toBe(false);
    expect(versBase({ ...contenuDe({}), reglages: { "vitrine.signature_pied": true } }).reglages).toEqual({ "vitrine.signature_pied": true });
  });

  test("relire ce qu'on envoie redonne le même contenu (aller-retour sans perte)", () => {
    const c = contenuDe({ code: "technique", couleurs: { accent: "#123456" }, polices: { titres: "syne" }, style: { coins: "ronds" }, reglages: { "contact.tiktok": "@atelier" } });
    expect(contenuDe(versBase(c))).toEqual(c);
  });
});

describe("memeContenu — deux contenus qui partiraient pareil vers la base", () => {
  test("deux lectures du même thème sont le même contenu", () => {
    expect(memeContenu(contenuDe({ code: "bento" }), contenuDe({ code: "bento" }))).toBe(true);
  });

  test("une couleur saisie en minuscules est la même qu'en majuscules", () => {
    expect(memeContenu(contenuDe({ couleurs: { accent: "#abcdef" } }), contenuDe({ couleurs: { accent: "#ABCDEF" } }))).toBe(true);
  });

  test("seules les clés locales des sections diffèrent : même contenu", () => {
    const base = contenuDe({});
    expect(memeContenu({ ...base, sections: [{ cle: "a", type: "hero" }] }, { ...base, sections: [{ cle: "b", type: "hero" }] })).toBe(true);
  });

  test("un accent changé, une structure changée, un réglage changé : contenus différents", () => {
    const base = contenuDe({});
    expect(memeContenu(base, contenuDe({ couleurs: { accent: "#000001" } }))).toBe(false);
    expect(memeContenu(base, contenuDe({ code: "technique" }))).toBe(false);
    expect(memeContenu(base, { ...base, reglages: { "vitrine.annonce": "Soldes" } })).toBe(false);
  });
});

describe("sectionsDeStructure — l'accueil par défaut d'une structure, dans la forme de la base", () => {
  test("l'éditorial : ouverture, rayons, sélection de 8, récit, engagements", () => {
    expect(sectionsDeStructure("editorial")).toEqual([
      { type: "hero", textes: {}, cle: "d-editorial-0" },
      { type: "rayons", textes: {}, cle: "d-editorial-1" },
      { type: "selection", textes: {}, nombre: 8, cle: "d-editorial-2" },
      { type: "editorial", textes: {}, cle: "d-editorial-3" },
      { type: "engagements", textes: {}, cle: "d-editorial-4" },
    ] as SectionBrute[]);
  });

  test("le technique : une sélection de 10, sans récit", () => {
    const s = sectionsDeStructure("technique");
    expect(s.map((x) => x.type)).toEqual(["hero", "rayons", "selection", "engagements"]);
    expect(s[2].nombre).toBe(10);
  });

  test("les clés locales portent la structure : deux structures ne se mélangent pas", () => {
    expect(sectionsDeStructure("bento").map((s) => s.cle)).toEqual(sectionsDeStructure("bento").map((_, i) => `d-bento-${i}`));
  });

  test("l'accueil par défaut de chaque structure passe les contrôles de la base", () => {
    for (const code of STRUCTURES) {
      const s = sectionsDeStructure(code);
      expect(s.length).toBeGreaterThan(0);
      expect(s.length).toBeLessThanOrEqual(MAX_SECTIONS);
      expect(accueilVersBase(s)).not.toBeNull();
    }
  });
});

describe("contenuRecu — le contenu reçu de l'écran, relu pour la base", () => {
  test("sans sections : l'accueil publié reste (aucune clé « sections »)", () => {
    const r = contenuRecu({ code: "bento", couleurs: { accent: "#AA0000" } });
    expect(r).not.toBeNull();
    expect("sections" in r!).toBe(false);
    expect(r!.code).toBe("bento");
  });

  test("rien de lisible : le contenu par défaut", () => {
    expect(contenuRecu(null)).toEqual(versBase(contenuDe({})));
  });

  test("sections null : retour à l'accueil de la structure, dit explicitement", () => {
    expect(contenuRecu({ sections: null })!.sections).toBeNull();
  });

  test("une liste vide, une valeur qui n'est pas une liste ou plus de douze sections : refusé (null)", () => {
    expect(contenuRecu({ sections: [] })).toBeNull();
    expect(contenuRecu({ sections: "hero" })).toBeNull();
    expect(contenuRecu({ sections: Array.from({ length: MAX_SECTIONS + 1 }, () => ({ type: "texte" })) })).toBeNull();
  });

  test("douze sections passent", () => {
    const r = contenuRecu({ sections: Array.from({ length: MAX_SECTIONS }, () => ({ type: "texte" })) });
    expect(r!.sections).toHaveLength(MAX_SECTIONS);
  });

  test("une section illisible refuse tout l'accueil plutôt que de revenir sans le dire à celui de la structure", () => {
    expect(contenuRecu({ sections: [{ type: "hero" }, { type: "hero", lien: "//ailleurs.tn" }] })).toBeNull();
    expect(contenuRecu({ sections: [{ type: "inconnue" }] })).toBeNull();
    expect(contenuRecu({ sections: [{ type: "selection", nombre: 30 }] })).toBeNull();
  });

  test("un accueil lisible part sans clés locales, avec le reste du contenu", () => {
    const r = contenuRecu({ code: "technique", sections: [{ cle: "s0", type: "selection", nombre: 6, tri: "nouveautes" }], reglages: { "vitrine.annonce": "Arrivage" } });
    expect(r).toEqual({ ...versBase(contenuDe({ code: "technique" })), reglages: { "vitrine.annonce": "Arrivage" }, sections: [{ type: "selection", nombre: 6, tri: "nouveautes" }] });
  });
});

describe("photosDe — les photos qu'emploie l'accueil", () => {
  test("sans sections, aucune photo", () => {
    expect(photosDe(contenuDe({}))).toEqual([]);
    expect(photosDe({ ...contenuDe({}), sections: null })).toEqual([]);
  });

  test("chaque photo et son recadrage portrait, dans l'ordre des sections ; une section sans photo ne compte pas", () => {
    const c: ContenuApparence = {
      ...contenuDe({}),
      sections: [
        { type: "hero", image: { chemin: "maymar/accueil/a.jpg", chemin_portrait: "maymar/accueil/a-p.jpg" } },
        { type: "rayons" },
        { type: "editorial", image: { chemin: "maymar/accueil/b.jpg" } },
      ],
    };
    expect(photosDe(c)).toEqual(["maymar/accueil/a.jpg", "maymar/accueil/a-p.jpg", "maymar/accueil/b.jpg"]);
  });

  test("un recadrage portrait vide n'est pas une photo", () => {
    const c: ContenuApparence = { ...contenuDe({}), sections: [{ type: "hero", image: { chemin: "x/a.jpg", chemin_portrait: "" } }] };
    expect(photosDe(c)).toEqual(["x/a.jpg"]);
  });
});

describe("paletteDerivee — les treize couleurs d'après le fond, le texte et l'accent", () => {
  test("le fond, l'encre et l'accent choisis sont gardés tels quels", () => {
    const p = paletteDerivee("#FAF8F5", "#141414", "#7A5A3A", "clair");
    expect([p.fond, p.encre, p.accent]).toEqual(["#FAF8F5", "#141414", "#7A5A3A"]);
  });

  test("en mode clair, la surface est blanche ; en mode sombre, un peu plus claire que le fond", () => {
    expect(paletteDerivee("#FAF8F5", "#141414", "#7A5A3A", "clair").surface).toBe("#FFFFFF");
    const s = paletteDerivee("#121212", "#F2EFEA", "#C9A882", "sombre");
    expect(s.surface).not.toBe("#FFFFFF");
    expect(contraste(s.surface, "#000000")).toBeGreaterThan(contraste(s.fond, "#000000"));
  });

  test("chaque ambiance proposée donne treize couleurs #RRGGBB qui tiennent les contrastes promis", () => {
    for (const a of AMBIANCES) {
      const p = paletteDerivee(a.fond, a.encre, a.accent, a.mode);
      expect(Object.keys(p).sort()).toEqual([...JETONS_COULEUR].sort());
      for (const j of JETONS_COULEUR) expect(estHex(p[j])).toBe(true);
      verifiePromesses(p);
    }
  });

  test("les contrastes promis tiennent pour n'importe quel fond, texte et accent (300 tirages)", () => {
    const h = hasard(20261205);
    for (let i = 0; i < 300; i++) {
      const mode: Mode = h() < 0.5 ? "clair" : "sombre";
      verifiePromesses(paletteDerivee(hexAuHasard(h), hexAuHasard(h), hexAuHasard(h), mode));
    }
  });

  test("le calcul est stable : la même entrée donne la même palette", () => {
    expect(paletteDerivee("#F7F1EA", "#22180F", "#B4553A", "clair")).toEqual(paletteDerivee("#F7F1EA", "#22180F", "#B4553A", "clair"));
  });
});

describe("avecAccent — changer l'accent sans toucher au reste", () => {
  test("seuls l'accent et son pendant sur l'encre changent", () => {
    const p = paletteDerivee("#FAF8F5", "#141414", "#7A5A3A", "clair");
    const q = avecAccent(p, "#2C4A7A");
    for (const j of JETONS_COULEUR) if (j !== "accent" && j !== "accent_clair") expect(q[j]).toBe(p[j]);
    expect(q.accent).toBe("#2C4A7A");
    expect(contraste(q.accent_clair, q.encre)).toBeGreaterThanOrEqual(4.5);
  });

  test("une couleur réglée à la main n'est pas recalculée", () => {
    const p = { ...paletteDerivee("#FAF8F5", "#141414", "#7A5A3A", "clair"), filet: "#123456" };
    expect(avecAccent(p, "#A4506F").filet).toBe("#123456");
  });

  test("pour chaque fond et chaque accent proposés, avecAccent donne le même pendant que la palette dérivée", () => {
    for (const mode of ["clair", "sombre"] as Mode[]) {
      const encre = encrePour(mode, "#141414");
      for (const f of FONDS[mode]) {
        const depart = paletteDerivee(f.hex, encre, ACCENTS[0].hex, mode);
        for (const a of ACCENTS) expect(avecAccent(depart, a.hex)).toEqual(paletteDerivee(f.hex, encre, a.hex, mode));
      }
    }
  });
});

describe("les choix proposés (ambiances, fonds, accents)", () => {
  test("chaque ambiance a un identifiant unique, un nom, et des couleurs #RRGGBB", () => {
    expect(new Set(AMBIANCES.map((a) => a.id)).size).toBe(AMBIANCES.length);
    for (const a of AMBIANCES) {
      expect(a.nom.length).toBeGreaterThan(0);
      for (const c of [a.fond, a.encre, a.accent]) expect(estHex(c)).toBe(true);
    }
  });

  test("le texte de chaque ambiance se lit sur son fond (4,5:1 au moins)", () => {
    for (const a of AMBIANCES) expect(contraste(a.encre, a.fond)).toBeGreaterThanOrEqual(4.5);
  });

  test("une ambiance sombre a un fond foncé et une encre claire, une claire l'inverse", () => {
    for (const a of AMBIANCES) expect(encrePour(a.mode, a.encre)).toBe(a.encre);
  });

  test("les fonds proposés en clair sont clairs, ceux du sombre sont foncés", () => {
    for (const f of FONDS.clair) expect(contraste(f.hex, "#000000")).toBeGreaterThan(contraste(f.hex, "#FFFFFF"));
    for (const f of FONDS.sombre) expect(contraste(f.hex, "#FFFFFF")).toBeGreaterThan(contraste(f.hex, "#000000"));
  });

  test("les accents proposés sont des #RRGGBB, sans doublon", () => {
    expect(new Set(ACCENTS.map((a) => a.hex)).size).toBe(ACCENTS.length);
    for (const a of ACCENTS) expect(estHex(a.hex)).toBe(true);
  });
});

describe("encrePour — le texte qui va avec un mode", () => {
  test("en sombre, une encre foncée devient la craie ; une encre claire reste", () => {
    expect(encrePour("sombre", "#141414")).toBe("#F2EFEA");
    expect(encrePour("sombre", "#EEF1EA")).toBe("#EEF1EA");
  });

  test("en clair, une encre claire devient l'encre foncée ; une encre foncée reste", () => {
    expect(encrePour("clair", "#F2EFEA")).toBe("#141414");
    expect(encrePour("clair", "#22180F")).toBe("#22180F");
  });

  test("changer deux fois de mode ramène une encre de la palette proposée", () => {
    expect(encrePour("clair", encrePour("sombre", "#141414"))).toBe("#141414");
  });
});

describe("motLisible — un contraste, en mots", () => {
  test("très bien, bien, mal", () => {
    expect(motLisible({ rapport: 16.7, seuil: 4.5 })).toBe("se lit très bien");
    expect(motLisible({ rapport: 4.5, seuil: 4.5 })).toBe("se lit bien");
    expect(motLisible({ rapport: 2.9, seuil: 3 })).toBe("se lit mal");
  });
});

describe("verdicts et rapportLisible — les contrastes que l'écran annonce", () => {
  test("trois verdicts : le texte (4,5), le texte secondaire (4,5), l'accent sur le fond (3)", () => {
    const v = verdicts(definitionDe("editorial").couleurs);
    expect(v.map((x) => [x.cle, x.seuil])).toEqual([["texte", 4.5], ["doux", 4.5], ["accent", 3]]);
    expect(v.map((x) => x.libelle)).toEqual(["Le texte", "Le texte secondaire", "La couleur de la marque"]);
  });

  test("le gabarit éditorial est lisible partout : 17,3:1, 6,4:1, 5,9:1", () => {
    expect(verdicts(definitionDe("editorial").couleurs).map((x) => rapportLisible(x.rapport))).toEqual(["17,3:1", "6,4:1", "5,9:1"]);
  });

  test("le jaune du gabarit technique ne se lit pas en texte sur son fond (1,5:1) : l'écran le signale", () => {
    const accent = verdicts(definitionDe("technique").couleurs)[2];
    expect(accent.rapport).toBeLessThan(accent.seuil);
    expect(rapportLisible(accent.rapport)).toBe("1,5:1");
  });

  test("les rapports s'écrivent à la française : « 4,5:1 », « 3:1 », « 21:1 »", () => {
    expect(rapportLisible(4.5)).toBe("4,5:1");
    expect(rapportLisible(3)).toBe("3:1");
    expect(rapportLisible(21)).toBe("21:1");
    expect(rapportLisible(1)).toBe("1:1");
  });

  test("le rapport est tronqué, jamais arrondi vers le haut : 4,49 s'écrit « 4,4:1 », pas « 4,5:1 » qui passerait pour conforme", () => {
    expect(rapportLisible(4.4999)).toBe("4,4:1");
    expect(rapportLisible(2.99)).toBe("2,9:1");
    expect(rapportLisible(12.345)).toBe("12,3:1");
  });

  test("un rapport sous le seuil ne s'écrit jamais comme le seuil", () => {
    const h = hasard(7);
    for (let i = 0; i < 200; i++) {
      const r = 1 + h() * 20;
      const seuil = h() < 0.5 ? 3 : 4.5;
      if (r < seuil) expect(rapportLisible(r)).not.toBe(rapportLisible(seuil));
    }
  });
});
