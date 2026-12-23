import crypto from "node:crypto";

/* ============================================================================
   UN TÉLÉPHONE D'ESSAI, pour les notifications (src/lib/push.ts). Le
   navigateur sans écran ne s'abonne pas chez Google : on lui prête un
   abonnement, avec de vraies clés ; le relais local reçoit à la place du
   service (outils/relais-rest.mjs, /push-dev). Et ce que l'appareil ferait
   du message : le déchiffrer (RFC 8291), écrit ici à part, avec la
   cryptographie de Node — pas avec le code qu'on essaie.
   ========================================================================== */

export function appareilDEssai(relais, fin = "telephone") {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const adresse = `https://fcm.googleapis.com/fcm/send/essai-${Date.now()}-${fin}`;
  const hkdf = (ikm, sel, info, octets) => Buffer.from(crypto.hkdfSync("sha256", ikm, sel, info, octets));
  const ouvre = (corps) => {
    const b = Buffer.from(corps, "base64url");
    const [sel, n] = [b.subarray(0, 16), b[20]];
    const [eux, secret] = [b.subarray(21, 21 + n), b.subarray(21 + n)];
    const ikm = hkdf(ecdh.computeSecret(eux), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), eux]), 32);
    const d = crypto.createDecipheriv("aes-128-gcm", hkdf(ikm, sel, "Content-Encoding: aes128gcm\0", 16), hkdf(ikm, sel, "Content-Encoding: nonce\0", 12));
    d.setAuthTag(secret.subarray(-16));
    const clair = Buffer.concat([d.update(secret.subarray(0, -16)), d.final()]);
    return JSON.parse(clair.subarray(0, clair.lastIndexOf(2)).toString());
  };
  return {
    adresse,
    /** À poser sur le contexte avant d'ouvrir la page : l'abonnement prêté, la permission accordée à l'appui. */
    prete: (contexte) => contexte.addInitScript(([url, p256dh, secret]) => {
      const octets = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0)).buffer;
      let accord = "default";
      let pris = null;
      const abonnement = { endpoint: url, getKey: (n) => octets(n === "auth" ? secret : p256dh), unsubscribe: async () => { pris = null; return true; } };
      Object.defineProperty(Notification, "permission", { get: () => accord });
      Notification.requestPermission = async () => (accord = "granted");
      PushManager.prototype.subscribe = async () => (pris = abonnement);
      PushManager.prototype.getSubscription = async () => pris;
    }, [adresse, ecdh.getPublicKey().toString("base64url"), auth.toString("base64url")]),
    /** Les notifications arrivées à cet appareil, déchiffrées, la plus ancienne d'abord. */
    recues: async () => (await (await fetch(`${relais}/push-dev?vers=${encodeURIComponent(adresse)}`)).json()).map((x) => ({ ...ouvre(x.corps), signee: /^vapid t=.+, k=.+$/.test(x.autorisation) })),
  };
}
