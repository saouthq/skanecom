import { createClient } from "@supabase/supabase-js";

/* ============================================================================
   Client Supabase de LECTURE PUBLIQUE (vitrine), pour TOUTES les boutiques.

   Clé `anon` uniquement : ce que ce client peut lire est exactement ce que la
   RLS autorise à un visiteur — produits publiés des boutiques actives, rayons
   actifs, thèmes, et les fonctions publiques (cadre, catalogue, frais).
   Chaque requête filtre en plus par boutique : la RLS protège, le filtre
   désigne.

   ⚠️ La clé de service n'est jamais lue ici : la vitrine n'a aucune raison de
   contourner la RLS.

   PANNE DE LA BASE (découverte n°7 du prototype) : par défaut, le client
   réessaie 3 fois (1 s, 2 s, 4 s) quand la base répond 503, soit 7 s
   d'attente avant l'erreur. La vitrine préfère échouer vite : la page en
   cache, ou la page de secours, prend le relais. Sans nouvel essai, donc,
   et quatre secondes au plus : deux secondes coupaient parfois la première
   lecture après une heure de calme (l'aperçu, le 29/10 : « Catalogue
   illisible : AbortError » au réveil de l'heure, la base saine juste après).

   UNE CONNEXION PERDUE N'EST PAS UNE PANNE : la base ferme une connexion
   gardée ouverte au moment où on la réutilise, et la page de secours
   s'affichait à un client pour une base saine. La lecture repart alors une
   fois, tout de suite, dans les mêmes quatre secondes. Jamais ce qui écrit :
   coupé après coup, il serait fait deux fois.
   ========================================================================== */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const cleAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !cleAnon) {
  throw new Error(
    "Supabase n'est pas configuré : NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY sont attendues (en local : .outils/api-locale.env)",
  );
}

/** Les seules fonctions de ce client qui écrivent (compteurs, alertes, lettre, paiement à la livraison, essais du suivi). */
const ECRIT = /\/rpc\/(?:compter_|demander_|lettre_|suivre_commande|vitrine_payer_)/;

async function lire(adresse: RequestInfo | URL, options?: RequestInit): Promise<Response> {
  try {
    return await fetch(adresse, options);
  } catch (e) {
    const url = adresse instanceof Request ? adresse.url : String(adresse);
    if (options?.signal?.aborted || ECRIT.test(url)) throw e;
    console.warn(`Lecture reprise après une connexion perdue : ${new URL(url).pathname}`);
    return fetch(adresse, options);
  }
}

export const supabase = createClient(url, cleAnon, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { retry: false, timeout: 4000 },
  global: { headers: { "x-application-name": "skanecom-vitrine" }, fetch: lire },
});
