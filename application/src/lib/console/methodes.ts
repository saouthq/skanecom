/* ============================================================================
   COMMENT LA SESSION S'EST OUVERTE — les méthodes que GoTrue écrit dans le
   jeton (« amr » : [{ method: "password", timestamp }], ou la forme courte
   ["password"]), que supabase-js rend dans
   getAuthenticatorAssuranceLevel().currentAuthenticationMethods.

   La console et le backoffice ne s'ouvrent qu'à une session ouverte PAR LE
   MOT DE PASSE (audit de sécurité du 07/12) : un code e-mail ou SMS de
   vitrine (méthode « otp ») vaut pour les vitrines, jamais pour eux ; un
   lien d'accès (invitation, mot de passe oublié) aussi est un code : la
   route qui l'accueille rouvre la session avec le mot de passe choisi. En
   double authentification (aal2), le code de l'application (« totp ») doit
   y être aussi. La base dit la même chose (private.session_membre_suffisante,
   migration …_comptes_et_codes).
   ========================================================================== */

/** La session porte-t-elle cette méthode ? */
export function avecMethode(methodes: unknown, methode: string): boolean {
  return Array.isArray(methodes) && methodes.some((m) =>
    m === methode || (typeof m === "object" && m !== null && (m as { method?: unknown }).method === methode));
}

/** Ouverte par le mot de passe : la seule qui ouvre la console et le backoffice. */
export function ouverteParMotDePasse(methodes: unknown): boolean {
  return avecMethode(methodes, "password");
}

/** En double authentification : aal2, avec le code de l'application. */
export function enDoubleAuthentification(niveau: { currentLevel?: string | null; currentAuthenticationMethods?: unknown } | null | undefined): boolean {
  return niveau?.currentLevel === "aal2" && avecMethode(niveau.currentAuthenticationMethods, "totp");
}
