import { describe, expect, test } from "bun:test";
import { ENTETE_CACHE_PUBLIC, avecCachePublic, politiquePublique } from "@/lib/cache-public";

// vinext a remplacé la politique de la route : c'est ce qui arrive au Worker.
const PRIVE = "private, no-cache, no-store, max-age=0, must-revalidate";
const recue = (politique: string | null, entetes: Record<string, string> = {}, status = 200) => {
  const h = new Headers({ "cache-control": PRIVE, ...entetes });
  if (politique !== null) h.set(ENTETE_CACHE_PUBLIC, politique);
  return new Response(status === 204 ? null : "corps", { status, headers: h });
};
const demande = (url = "https://mode.example.tn/robots.txt", init: RequestInit = {}) => new Request(url, init);

describe("avecCachePublic — les en-têtes d'une route publique", () => {
  test("la politique va dans Cache-Control et dans l'en-tête que lit le Worker, les autres en-têtes restent", () => {
    expect(avecCachePublic("public, max-age=3600", { "content-type": "text/plain" })).toEqual({
      "content-type": "text/plain", "cache-control": "public, max-age=3600", [ENTETE_CACHE_PUBLIC]: "public, max-age=3600",
    });
  });
});

describe("politiquePublique — la politique de la route remise par le Worker", () => {
  test("une route publique lue : sa politique remplace celle de vinext, l'en-tête interne ne sort pas", async () => {
    const r = politiquePublique(demande(), recue("public, max-age=3600", { "content-type": "text/plain" }));
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(r.headers.has(ENTETE_CACHE_PUBLIC)).toBe(false);
    expect(r.headers.get("content-type")).toBe("text/plain");
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("corps");
  });

  test("une réponse sans l'en-tête passe telle quelle (même objet)", () => {
    const r = recue(null);
    expect(politiquePublique(demande(), r)).toBe(r);
  });

  test("un renvoi (302) et une réponse vide (204) gardent leur statut et leur adresse", () => {
    const renvoi = politiquePublique(demande(), recue("public, max-age=300", { location: "https://fichiers.example/x.webp" }, 302));
    expect([renvoi.status, renvoi.headers.get("location"), renvoi.headers.get("cache-control")]).toEqual([302, "https://fichiers.example/x.webp", "public, max-age=300"]);
    const vide = politiquePublique(demande(), recue("public, max-age=86400", {}, 204));
    expect([vide.status, vide.headers.get("cache-control")]).toEqual([204, "public, max-age=86400"]);
  });

  test("HEAD compte comme une lecture", () => {
    expect(politiquePublique(demande(undefined, { method: "HEAD" }), recue("public, max-age=3600")).headers.get("cache-control")).toBe("public, max-age=3600");
  });

  test("jamais pendant l'aperçu d'un brouillon (paramètre ou cookie) : la réponse reste privée", () => {
    expect(politiquePublique(demande("https://mode.example.tn/robots.txt?apercu=abc.3"), recue("public, max-age=3600")).headers.get("cache-control")).toBe(PRIVE);
    const avecCookie = demande(undefined, { headers: { cookie: "autre=1; skanecom_apercu=abc.3" } });
    expect(politiquePublique(avecCookie, recue("public, max-age=3600")).headers.get("cache-control")).toBe(PRIVE);
  });

  test("un cookie qui ressemble au cookie d'aperçu sans l'être ne compte pas", () => {
    const r = politiquePublique(demande(undefined, { headers: { cookie: "x_skanecom_apercu=1" } }), recue("public, max-age=3600"));
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  test("jamais pour une réponse qui pose un cookie, ni pour un envoi (POST)", () => {
    expect(politiquePublique(demande(), recue("public, max-age=3600", { "set-cookie": "s=1" })).headers.get("cache-control")).toBe(PRIVE);
    expect(politiquePublique(demande(undefined, { method: "POST" }), recue("public, max-age=3600")).headers.get("cache-control")).toBe(PRIVE);
  });

  test("une politique qui n'est pas « public » n'est jamais recopiée, mais l'en-tête interne est retiré", () => {
    const r = politiquePublique(demande(), recue("private, max-age=60"));
    expect(r.headers.get("cache-control")).toBe(PRIVE);
    expect(r.headers.has(ENTETE_CACHE_PUBLIC)).toBe(false);
  });
});
