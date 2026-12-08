import { clientService } from "./console/service";
import { seReference } from "./seo";

/* ============================================================================
   INDEXNOW — prévenir Bing (et par lui ChatGPT, Copilot, DuckDuckGo ; le
   protocole est commun à Yandex, Seznam, Naver…) des pages des boutiques qui
   ont changé, au lieu d'attendre qu'il relise le plan du site. Une tâche de
   fond (lib/console/taches.ts, « indexnow »), chaque heure. Aucun réglage :
   comme le plan du site, c'est sans inconvénient.

   · La base note elle-même ce qui change une page (migration …_indexnow :
     une fiche publiée, modifiée, passée épuisée, retirée ou supprimée ; un
     rayon, une page de la boutique) ;
   · chaque tour prend les adresses notées des boutiques qui se référencent
     (public.indexnow_dues : ouvertes, pas de démonstration, sur leur vrai
     domaine ; et ici la règle de la vitrine, lib/seo.ts seReference : jamais
     un environnement d'essai ni workers.dev) et les envoie, 10 000 au plus
     par boutique, à https://api.indexnow.org/indexnow ;
   · 200 ou 202 : c'est fait — les adresses quittent la file, la date de
     l'annonce est gardée ; toute autre réponse : un échec noté, les adresses
     restent, la boutique est réessayée au tour suivant.

   La clé de chaque boutique (32 caractères hexadécimaux) est dérivée d'un
   secret du serveur (HMAC-SHA-256, comme lib/empreinte.ts) : rien à garder en
   base, personne ne la devine, la même à chaque tour. La vitrine la sert à
   /indexnow.txt (app/%5Fb/[boutique]/indexnow.txt), annoncée par keyLocation :
   à la racine du domaine, elle vaut pour toutes ses adresses.
   ========================================================================== */

export type TourIndexNow = { faits: number; echecs: number; raison: string | null };

/** Le point d'entrée commun : il partage chaque annonce avec tous les moteurs du protocole. */
export const POINT_INDEXNOW = "https://api.indexnow.org/indexnow";
/** Le plus d'adresses qu'IndexNow accepte en un envoi. */
export const MAX_ADRESSES = 10_000;
/** Où la vitrine de chaque boutique sert sa clé. */
export const CHEMIN_CLE = "/indexnow.txt";

/** La clé IndexNow d'une boutique : 32 caractères hexadécimaux, toujours les mêmes pour elle tant
 *  que le secret du serveur ne change pas ; `null` sans secret. */
export async function cleIndexNow(boutiqueId: string): Promise<string | null> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!secret) return null;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signe = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`indexnow:${boutiqueId}`));
  return Array.from(new Uint8Array(signe).slice(0, 16), (o) => o.toString(16).padStart(2, "0")).join("");
}

/** Ce que veut dire un refus d'IndexNow (la documentation du protocole), pour la console. */
export function refusIndexNow(statut: number): string {
  switch (statut) {
    case 400: return "requête refusée (format)";
    case 403: return "clé refusée : son fichier n'a pas été lu sur le domaine";
    case 422: return "adresses hors du domaine, ou clé non conforme";
    case 429: return "trop de demandes";
    default: return `réponse ${statut}`;
  }
}

type Due = { boutique: string; hote: string; demonstration: boolean; pages: number };
type Lot = { chemins: string[]; lu_le: string };

const enClair = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** Un tour : ce qui a changé dans les boutiques référencées, annoncé à IndexNow, dans le temps donné
 *  (`fin` : l'heure limite, en millisecondes). Compté en pages : annoncées (faits), en échec. Une
 *  erreur de la base lève (le tour est noté cassé) ; un refus d'IndexNow ne lève pas. */
export async function tourIndexNow(fin: number): Promise<TourIndexNow> {
  const bilan: TourIndexNow = { faits: 0, echecs: 0, raison: null };
  const service = clientService();
  const { data, error } = await service.rpc("indexnow_dues", { p_limite: 50 });
  if (error) throw new Error(`IndexNow : ${error.message}`);
  for (const b of (data ?? []) as Due[]) {
    // Un environnement d'essai (NEXT_PUBLIC_SANS_INDEX=1), une démonstration, workers.dev : jamais.
    if (!seReference({ hote: b.hote, demonstration: b.demonstration })) continue;
    if (fin - Date.now() < 2000) {
      bilan.raison = "Le temps du tour est écoulé : le reste part au tour suivant.";
      break;
    }
    const cle = await cleIndexNow(b.boutique);
    const lu = await service.rpc("indexnow_pages", { p_boutique_id: b.boutique, p_limite: MAX_ADRESSES });
    if (lu.error) throw new Error(`IndexNow : ${lu.error.message}`);
    const lot = lu.data as Lot;
    if (!cle || lot.chemins.length === 0) continue;

    const racine = `https://${b.hote}`;
    let erreur: string | null = null;
    try {
      const r = await fetch(POINT_INDEXNOW, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: b.hote, key: cle, keyLocation: `${racine}${CHEMIN_CLE}`, urlList: lot.chemins.map((c) => `${racine}${c}`) }),
        signal: AbortSignal.timeout(Math.min(10_000, Math.max(1000, fin - Date.now() - 500))),
      });
      // 200 : reçue ; 202 : reçue, la clé sera vérifiée. Tout le reste est un échec.
      if (r.status !== 200 && r.status !== 202) erreur = `${b.hote} : ${refusIndexNow(r.status)}`;
    } catch (e) {
      erreur = `${b.hote} : IndexNow injoignable (${enClair(e)})`;
    }
    const note = await service.rpc("indexnow_noter", {
      p_boutique_id: b.boutique, p_chemins: lot.chemins, p_lu_le: lot.lu_le, p_ok: erreur === null, p_erreur: erreur,
    });
    if (note.error) throw new Error(`IndexNow : ${note.error.message}`);
    if (erreur) {
      bilan.echecs += lot.chemins.length;
      bilan.raison = erreur;
    } else {
      bilan.faits += lot.chemins.length;
    }
  }
  return bilan;
}
