"use client";

import { useEffect, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { deBase64Url, enBase64Url } from "@/lib/push";
import { nomAppareil } from "@/lib/gestion/appareil";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   ÊTRE PRÉVENU SUR CET APPAREIL (« Mon compte », migration …_notifications) —
   une commande arrive, le téléphone sonne, l'application fermée. Chacun pour
   soi, appareil par appareil : on demande la permission au moment où la
   personne appuie, jamais avant. Sur iPhone, Apple n'ouvre les notifications
   qu'à l'application posée sur l'écran d'accueil : la carte le dit.
   ========================================================================== */

export type EtatAppareils = { genres: string[]; appareils: { id: string; nom: string; cree_le: string; empreinte: string }[] };

const GENRES: Record<string, string> = {
  commande: "une nouvelle commande", attente: "le rappel des commandes qui attendent", annulation: "une commande annulée par son client", demande: "la demande d'un client sur sa commande", contact: "un message de la vitrine",
  sav: "une demande de service après-vente", devis: "une demande de devis", compte_pro: "une demande de compte professionnel",
};
const LE = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

type Ici = "attente" | "impossible" | "iphone" | "refuse" | "pret";

async function empreinteDe(endpoint: string): Promise<string> {
  const o = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return Array.from(o, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function PrevenirAppareil({ slug, cle, depart }: { slug: string; cle: string; depart: EtatAppareils }) {
  const [etat, setEtat] = useState(depart);
  const [ici, setIci] = useState<Ici>("attente");
  const [empreinte, setEmpreinte] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [mot, setMot] = useState<{ ok: boolean; texte: string } | null>(null);

  useEffect(() => {
    let actif = true;
    const regarde = async (): Promise<[Ici, string | null]> => {
      const autonome = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return [iphone && !autonome ? "iphone" : "impossible", null];
      if (Notification.permission === "denied") return ["refuse", null];
      const s = await navigator.serviceWorker.getRegistration("/gestion/").then((r) => r?.pushManager.getSubscription() ?? null).catch(() => null);
      return ["pret", s ? await empreinteDe(s.endpoint) : null];
    };
    void regarde().catch((): [Ici, null] => ["impossible", null]).then(([i, e]) => { if (actif) { setIci(i); setEmpreinte(e); } });
    return () => { actif = false; };
  }, []);

  async function demande(corps: Record<string, unknown>): Promise<boolean> {
    try {
      const r = await fetch(`/gestion/${slug}/compte/appareils`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
      const lu = (await r.json()) as { ok: boolean; message?: string; etat?: EtatAppareils };
      if (lu.ok && lu.etat) setEtat(lu.etat);
      if (!lu.ok) setMot({ ok: false, texte: lu.message ?? "Cela n'a pas pu se faire. Réessayez." });
      return lu.ok;
    } catch {
      setMot({ ok: false, texte: "Pas de connexion : réessayez dans un instant." });
      return false;
    }
  }

  async function allumer() {
    setOccupe("allumer"); setMot(null);
    try {
      if (await Notification.requestPermission() !== "granted") {
        setIci(Notification.permission === "denied" ? "refuse" : "pret");
        return;
      }
      const poste = await navigator.serviceWorker.register("/gestion/sw.js", { scope: "/gestion/" }).then(() => navigator.serviceWorker.ready);
      const voulue = { userVisibleOnly: true, applicationServerKey: deBase64Url(cle) };
      // Un abonnement pris avec une autre clé (une autre plateforme) ne se réutilise pas.
      const s = await poste.pushManager.subscribe(voulue).catch(async () => {
        await poste.pushManager.getSubscription().then((x) => x?.unsubscribe());
        return poste.pushManager.subscribe(voulue);
      });
      const lit = (nom: PushEncryptionKeyName) => enBase64Url(new Uint8Array(s.getKey(nom) ?? new ArrayBuffer(0)));
      if (await demande({ geste: "allumer", endpoint: s.endpoint, p256dh: lit("p256dh"), auth: lit("auth"), nom: nomAppareil(navigator.userAgent) })) {
        setEmpreinte(await empreinteDe(s.endpoint));
        setMot({ ok: true, texte: "C'est allumé sur cet appareil. Envoyez-vous un essai." });
      }
    } catch {
      setMot({ ok: false, texte: "Votre navigateur n'a pas pu s'abonner. En navigation privée, il ne le permet pas." });
    } finally {
      setOccupe(null);
    }
  }

  async function oublier(id: string, celuiCi: boolean) {
    setOccupe(id); setMot(null);
    if (await demande({ geste: "oublier", id })) {
      // Les autres boutiques de cet appareil gardent leur abonnement : on n'éteint que celle-ci.
      if (celuiCi) setEmpreinte(null);
      setMot({ ok: true, texte: celuiCi ? "Cet appareil ne sera plus prévenu." : "Appareil retiré." });
    }
    setOccupe(null);
  }

  async function essayer(id: string) {
    setOccupe("essai"); setMot(null);
    if (await demande({ geste: "essayer", id })) setMot({ ok: true, texte: "L'essai est parti : il arrive en quelques secondes. Rien ? Regardez les réglages de notification de votre téléphone." });
    setOccupe(null);
  }

  const moi = etat.appareils.find((a) => a.empreinte === empreinte);
  const autres = etat.appareils.filter((a) => a !== moi);
  const dits = etat.genres.map((g) => GENRES[g]).filter(Boolean);
  return (
    <section className="carte" aria-labelledby="t-prevenir" id="prevenir">
      <div className="carte-tete">
        <div>
          <h2 id="t-prevenir" className="carte-titre-icone"><Icone nom="cloche" /> Être prévenu sur cet appareil</h2>
          <p>Une notification, même l&apos;application fermée : {dits.length > 1 ? `${dits.slice(0, -1).join(", ")} ou ${dits[dits.length - 1]}` : dits[0]}.</p>
        </div>
      </div>
      {mot ? <p className={`message ${mot.ok ? "message-succes" : "message-erreur"} bt-retour`} role={mot.ok ? "status" : "alert"}>{mot.texte}</p> : null}
      {ici === "iphone" ? (
        <p className="aide">Sur iPhone, Apple réserve les notifications à l&apos;application posée sur l&apos;écran d&apos;accueil : installez-la (juste au-dessus), ouvrez-la, puis revenez ici.</p>
      ) : ici === "impossible" ? (
        <p className="aide">Ce navigateur ne sait pas recevoir de notifications. Essayez avec Chrome, Edge, Firefox ou Safari à jour.</p>
      ) : ici === "refuse" ? (
        <p className="message">Les notifications de ce site sont bloquées dans votre navigateur. Pour les rouvrir : touchez le cadenas à côté de l&apos;adresse, « Notifications », « Autoriser », puis rechargez la page.</p>
      ) : moi ? (
        <div className="pv-ici">
          <span className="ui-etat ui-etat-point ui-etat-vert">Allumé ici</span>
          <span className="pv-gestes">
            <button type="button" className="btn btn-second btn-petit" disabled={occupe !== null} aria-busy={occupe === "essai"} onClick={() => void essayer(moi.id)}>
              <Icone nom="cloche" taille={14} /> {occupe === "essai" ? "L'essai part…" : "M'envoyer un essai"}
            </button>
            <button type="button" className="btn btn-fantome btn-petit" disabled={occupe !== null} onClick={() => void oublier(moi.id, true)}>Éteindre</button>
          </span>
        </div>
      ) : (
        <button type="button" className="btn btn-primaire" disabled={ici !== "pret" || occupe !== null} aria-busy={occupe === "allumer"} onClick={() => void allumer()}>
          <Icone nom="cloche" taille={16} /> {occupe === "allumer" ? "Un instant…" : "Me prévenir ici"}
        </button>
      )}
      {autres.length ? (
        <ul className="pv-autres" role="list" aria-label="Vos autres appareils prévenus">
          {autres.map((a) => (
            <li key={a.id}>
              <span><b>{a.nom}</b> <span className="aide">depuis le {LE.format(new Date(a.cree_le))}</span></span>
              <button type="button" className="btn btn-fantome btn-petit" disabled={occupe !== null} onClick={() => void oublier(a.id, false)} aria-label={`Retirer ${a.nom}`}>Retirer</button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
