/* Une session d'acheteur fermée ailleurs (« Me déconnecter de tous les appareils ») : la base refuse
   aussitôt son jeton (HTTP 401, code PT401 : public.session_vivante, migration …_acces_tickets_sessions)
   au lieu d'attendre son terme. La requête est refaite en visiteur — la page se lit comme pour
   quelqu'un qui n'est pas connecté —, et l'appareil oublie la session. */

const CODE = "PT401";

export function fetchSessionVivante(cleVisiteur: string, fermee: () => void, envoie: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (adresse, init) => {
    const r = await envoie(adresse, init);
    if (r.status !== 401) return r;
    const corps = (await r.clone().json().catch(() => null)) as { code?: string } | null;
    if (corps?.code !== CODE) return r;
    fermee();
    const entetes = new Headers(init?.headers);
    entetes.set("authorization", `Bearer ${cleVisiteur}`);
    return envoie(adresse, { ...init, headers: entetes });
  };
}
