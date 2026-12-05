import { describe, expect, test } from "bun:test";
import { ICONES_APPLICATION, reponseIcone, type JeuIcones } from "@/lib/gestion/icones-application";
import { dimensionsImage, typeImage } from "@/lib/gestion/fichiers";

/* Les icônes des deux applications installables (backoffice, console) :
   des PNG écrits en base64 dans le code, servis par `reponseIcone`. On
   vérifie qu'ils sont bien des PNG, de la taille qu'ils annoncent — un
   écran d'accueil de téléphone refuse une icône mal formée sans rien dire. */

const octets = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const requete = (t?: string) => new Request(`https://gestion.skanecom.tn/icone${t === undefined ? "" : `?t=${encodeURIComponent(t)}`}`);

describe("ICONES_APPLICATION — les jeux du backoffice et de la console", () => {
  test("chaque application a ses quatre icônes : 192, 512, masque et apple", () => {
    for (const jeu of [ICONES_APPLICATION.gestion, ICONES_APPLICATION.console]) {
      expect(Object.keys(jeu).sort()).toEqual(["192", "512", "apple", "masque"]);
    }
  });

  test("les tailles annoncées : 192 px, 512 px, 512 px pour le masque, 180 px pour Apple", () => {
    for (const jeu of [ICONES_APPLICATION.gestion, ICONES_APPLICATION.console]) {
      expect(jeu["192"].taille).toBe(192);
      expect(jeu["512"].taille).toBe(512);
      expect(jeu.masque.taille).toBe(512);
      expect(jeu.apple.taille).toBe(180);
    }
  });

  test("chaque icône est un vrai PNG carré, de la taille qu'elle annonce", () => {
    for (const [app, jeu] of Object.entries(ICONES_APPLICATION)) {
      for (const [cle, icone] of Object.entries(jeu)) {
        const o = octets(icone.png);
        expect({ app, cle, type: typeImage(o)?.type }).toEqual({ app, cle, type: "image/png" });
        expect({ app, cle, dims: dimensionsImage(o) }).toEqual({ app, cle, dims: { largeur: icone.taille, hauteur: icone.taille } });
      }
    }
  });

  test("le backoffice et la console ont des icônes différentes (l'encre du logo, le bleu de la console)", () => {
    for (const cle of ["192", "512", "masque", "apple"]) {
      expect(ICONES_APPLICATION.gestion[cle].png).not.toBe(ICONES_APPLICATION.console[cle].png);
    }
  });
});

describe("reponseIcone — l'icône demandée par ?t=", () => {
  test("sans ?t=, l'icône de 192 px", async () => {
    const r = reponseIcone(ICONES_APPLICATION.gestion, requete());
    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(octets(ICONES_APPLICATION.gestion["192"].png));
  });

  test("?t=512, ?t=masque, ?t=apple rendent chacune leur PNG", async () => {
    for (const t of ["512", "masque", "apple"]) {
      const r = reponseIcone(ICONES_APPLICATION.console, requete(t));
      expect(r.status).toBe(200);
      const o = new Uint8Array(await r.arrayBuffer());
      expect(o).toEqual(octets(ICONES_APPLICATION.console[t].png));
      expect(dimensionsImage(o)).toEqual({ largeur: ICONES_APPLICATION.console[t].taille, hauteur: ICONES_APPLICATION.console[t].taille });
    }
  });

  test("servie en image/png, gardée une semaine en cache", () => {
    const r = reponseIcone(ICONES_APPLICATION.gestion, requete("apple"));
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("public, max-age=604800");
  });

  test("une taille inconnue (?t=64, ?t=vide) répond 404, sans corps", async () => {
    for (const t of ["64", "", "APPLE", "__proto__x"]) {
      const r = reponseIcone(ICONES_APPLICATION.gestion, requete(t));
      expect(r.status).toBe(404);
      expect(await r.text()).toBe("");
    }
  });

  test("fonctionne avec n'importe quel jeu (un PNG d'un pixel en base64)", async () => {
    const jeu: JeuIcones = { "192": { taille: 1, png: "iVBORw0KGgo=" } };
    const r = reponseIcone(jeu, requete("192"));
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});
