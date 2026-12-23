/* ============================================================================
   CHANGER SON ADRESSE DE CONNEXION (migration …_adresse_de_connexion) — deux
   jetons tirés au hasard, un par boîte ; la base n'en garde que l'empreinte.
   ========================================================================== */

/** 256 bits en hexadécimal : un jeton ne se devine pas. */
export function nouveauJeton(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((o) => o.toString(16).padStart(2, "0")).join("");
}

/** L'empreinte SHA-256 d'un jeton ; null pour ce qui n'en a pas la forme. */
export async function empreinteJeton(jeton: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(jeton)) return null;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(jeton));
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

/** La demande en cours, montrée dans « Mon compte » (public.compte_adresse_en_cours). */
export type AdresseEnCours = { nouvelle: string; ancienne_ok: boolean; nouvelle_ok: boolean; expire_le: string };

/** Ce que dit le lien reçu (public.compte_adresse_lien). */
export type LienAdresse = {
  cote: "ancienne" | "nouvelle"; ancienne: string; nouvelle: string; ancienne_ok: boolean; nouvelle_ok: boolean;
  etat: "en_cours" | "fait" | "annule" | "perime";
};
