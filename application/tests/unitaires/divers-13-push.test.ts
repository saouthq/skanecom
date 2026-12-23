import { afterEach, describe, expect, mock, test } from "bun:test";
import { chiffre, deBase64Url, enBase64Url, envoiePush, paireNeuve, servicePush, signatureVapid } from "@/lib/push";

/* L'exemple du RFC 8291 (§5 et annexe A) : mêmes clés, même sel, même message → mêmes octets. */
const RFC = {
  message: "When I grow up, I want to be a watermelon",
  ephemere: { publique: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", privee: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" },
  appareil: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
  sel: "DGv6ra1nlYgDCS1FRnbzlw",
  corps: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const ADRESSE = "https://fcm.googleapis.com/fcm/send/abc:def";
const vraiFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = vraiFetch; });

describe("le chiffrement (RFC 8291)", () => {
  test("l'exemple du RFC, octet pour octet", async () => {
    expect(enBase64Url(await chiffre(RFC.message, RFC.appareil, RFC.ephemere, deBase64Url(RFC.sel)))).toBe(RFC.corps);
  });
  test("deux envois du même message ne se ressemblent pas", async () => {
    const [a, b] = await Promise.all([chiffre("x", RFC.appareil), chiffre("x", RFC.appareil)]);
    expect(enBase64Url(a)).not.toBe(enBase64Url(b));
    expect(a.length).toBe(86 + 1 + 1 + 16);
  });
});

test("une paire neuve : 65 octets et 32 octets", async () => {
  const p = await paireNeuve();
  expect(deBase64Url(p.publique).length).toBe(65);
  expect(p.publique).toMatch(/^[A-Za-z0-9_-]{87}$/);
  expect(p.privee).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

test("la signature de la plateforme se vérifie, pour ce service et douze heures", async () => {
  const cles = await paireNeuve();
  const s = await signatureVapid(ADRESSE, cles, "https://gestion.skanecom.com", Date.UTC(2026, 11, 28));
  const [, jeton, cle] = /^vapid t=([^,]+), k=(.+)$/.exec(s)!;
  expect(cle).toBe(cles.publique);
  const [tete, corps, signature] = jeton.split(".");
  const lu = JSON.parse(new TextDecoder().decode(deBase64Url(corps)));
  expect(lu).toEqual({ aud: "https://fcm.googleapis.com", exp: Date.UTC(2026, 11, 28) / 1000 + 43200, sub: "https://gestion.skanecom.com" });
  const publique = await crypto.subtle.importKey("raw", deBase64Url(cles.publique), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publique, deBase64Url(signature), new TextEncoder().encode(`${tete}.${corps}`))).toBe(true);
});

test("on n'écrit qu'aux services des navigateurs", () => {
  for (const x of [ADRESSE, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Qx", "https://wns2-par02p.notify.windows.com/w/?token=x"]) expect(servicePush(x)).toBe(true);
  for (const x of ["", "pas une adresse", "http://fcm.googleapis.com/x", "https://exemple.tn/x", "https://fcm.googleapis.com.exemple.tn/x", "https://fcm.googleapis.com:8443/x", "https://moi@fcm.googleapis.com/x", "https://127.0.0.1/x"]) expect(servicePush(x)).toBe(false);
});

describe("l'envoi", () => {
  const appareil = { endpoint: ADRESSE, ...RFC.appareil };
  const repond = (statut: number) => { const f = mock(async () => new Response(null, { status: statut })); globalThis.fetch = f as unknown as typeof fetch; return f; };
  test("parti, disparu, raté", async () => {
    const cles = await paireNeuve();
    const f = repond(201);
    expect(await envoiePush(appareil, "x", cles, "https://a.tn")).toBe("parti");
    const [adresse, demande] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(adresse).toBe(ADRESSE);
    expect(demande.redirect).toBe("manual");
    expect(new Headers(demande.headers).get("content-encoding")).toBe("aes128gcm");
    repond(410); expect(await envoiePush(appareil, "x", cles, "https://a.tn")).toBe("disparu");
    repond(404); expect(await envoiePush(appareil, "x", cles, "https://a.tn")).toBe("disparu");
    repond(503); expect(await envoiePush(appareil, "x", cles, "https://a.tn")).toBe("rate");
    globalThis.fetch = (async () => { throw new Error("coupé"); }) as unknown as typeof fetch;
    expect(await envoiePush(appareil, "x", cles, "https://a.tn")).toBe("rate");
  });
  test("une adresse inconnue n'est jamais appelée", async () => {
    const f = repond(201);
    expect(await envoiePush({ ...appareil, endpoint: "https://exemple.tn/x" }, "x", RFC.ephemere, "https://a.tn")).toBe("disparu");
    expect(f).not.toHaveBeenCalled();
  });
  test("en local, le relais reçoit à la place du service", async () => {
    const f = repond(201);
    await envoiePush(appareil, "x", RFC.ephemere, "https://a.tn", "http://127.0.0.1:54321/push-dev");
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(`http://127.0.0.1:54321/push-dev?vers=${encodeURIComponent(ADRESSE)}`);
  });
});
