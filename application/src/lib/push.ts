/* ============================================================================
   LE WEB PUSH — une notification qui arrive l'application fermée. Le
   navigateur de la personne donne une adresse d'envoi (chez Google, Mozilla,
   Apple ou Microsoft) et une clé ; on y dépose un message que lui seul sait
   ouvrir : chiffré de bout en bout (RFC 8291, « aes128gcm »), signé par la
   paire de clés de la plateforme (VAPID, RFC 8292). Le service qui le
   transporte n'en lit rien.

   Écrit avec la cryptographie du Worker (WebCrypto), sans bibliothèque ;
   vérifié sur l'exemple chiffré du RFC (tests/unitaires/divers-13-push).
   ========================================================================== */

export type ClesPush = { publique: string; privee: string };
export type AppareilPush = { endpoint: string; p256dh: string; auth: string };

const texte = new TextEncoder();

export function enBase64Url(o: Uint8Array): string {
  let s = "";
  for (const x of o) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function deBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const brut = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

const joint = (...morceaux: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const sortie = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
  let i = 0;
  for (const m of morceaux) { sortie.set(m, i); i += m.length; }
  return sortie;
};

/** Les services d'envoi des navigateurs, et eux seuls (la base revérifie : private.adresse_push). */
export function servicePush(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username
    && /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname);
}

/** Une clé P-256, de ses morceaux « x, y » (la publique, 65 octets) et « d » (la privée). */
function enJwk(publique: string, privee?: string): JsonWebKey {
  const o = deBase64Url(publique);
  return { kty: "EC", crv: "P-256", x: enBase64Url(o.slice(1, 33)), y: enBase64Url(o.slice(33, 65)), ...(privee ? { d: privee } : {}) };
}

/** Une paire neuve, celle de la plateforme ou celle d'un seul message. */
export async function paireNeuve(): Promise<ClesPush> {
  const paire = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const [publique, privee] = await Promise.all([crypto.subtle.exportKey("raw", paire.publicKey), crypto.subtle.exportKey("jwk", paire.privateKey)]);
  return { publique: enBase64Url(new Uint8Array(publique)), privee: privee.d! };
}

async function hkdf(secret: Uint8Array<ArrayBuffer>, sel: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, octets: number): Promise<Uint8Array<ArrayBuffer>> {
  const cle = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sel, info }, cle, octets * 8));
}

/** Le corps chiffré pour un appareil (RFC 8291). `ephemere` et `sel` : neufs à chaque message, donnés par le seul test. */
export async function chiffre(message: string, appareil: Pick<AppareilPush, "p256dh" | "auth">, ephemere?: ClesPush, sel = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array<ArrayBuffer>> {
  const moi = ephemere ?? await paireNeuve();
  const [lui, moiPublique] = [deBase64Url(appareil.p256dh), deBase64Url(moi.publique)];
  const [privee, publique] = await Promise.all([
    crypto.subtle.importKey("jwk", enJwk(moi.publique, moi.privee), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]),
    crypto.subtle.importKey("raw", lui, { name: "ECDH", namedCurve: "P-256" }, false, []),
  ]);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: publique }, privee, 256));
  const materiau = await hkdf(partage, deBase64Url(appareil.auth), joint(texte.encode("WebPush: info\0"), lui, moiPublique), 32);
  const [cle, nonce] = await Promise.all([
    hkdf(materiau, sel, texte.encode("Content-Encoding: aes128gcm\0"), 16),
    hkdf(materiau, sel, texte.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const aes = await crypto.subtle.importKey("raw", cle, "AES-GCM", false, ["encrypt"]);
  // Un seul enregistrement : le message, puis l'octet « 2 » (le dernier).
  const secret = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, joint(texte.encode(message), Uint8Array.of(2))));
  return joint(sel, Uint8Array.of(0, 0, 16, 0, moiPublique.length), moiPublique, secret);
}

/** Qui envoie, signé (VAPID) : pour ce service-là, douze heures. */
export async function signatureVapid(endpoint: string, cles: ClesPush, contact: string, maintenant = Date.now()): Promise<string> {
  const morceau = (o: object) => enBase64Url(texte.encode(JSON.stringify(o)));
  const corps = `${morceau({ typ: "JWT", alg: "ES256" })}.${morceau({ aud: new URL(endpoint).origin, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: contact })}`;
  const cle = await crypto.subtle.importKey("jwk", enJwk(cles.publique, cles.privee), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, cle, texte.encode(corps)));
  return `vapid t=${corps}.${enBase64Url(signature)}, k=${cles.publique}`;
}

/** « parti », « disparu » (l'appareil n'existe plus : à oublier), ou « rate » (à retenter). `relais` : en local, qui reçoit à la place du service. */
export async function envoiePush(appareil: AppareilPush, message: string, cles: ClesPush, contact: string, relais: string | null = null): Promise<"parti" | "disparu" | "rate"> {
  if (!servicePush(appareil.endpoint)) return "disparu";
  try {
    const r = await fetch(relais ? `${relais}?vers=${encodeURIComponent(appareil.endpoint)}` : appareil.endpoint, {
      method: "POST",
      headers: {
        authorization: await signatureVapid(appareil.endpoint, cles, contact),
        "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
        // Une heure pour joindre un téléphone éteint ; ensuite, la commande se lit dans le backoffice.
        ttl: "3600", urgency: "high",
      },
      body: await chiffre(message, appareil),
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (r.status === 404 || r.status === 410) return "disparu";
    return r.ok ? "parti" : "rate";
  } catch {
    return "rate";
  }
}
