import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { enFond } from "@/lib/en-fond";
import { parRequete } from "@/lib/par-requete";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { clientService } from "./service";
import { COOKIE_REPRISE_MDP, EN_TETE_CHEMIN, EN_TETE_GESTE, suiteSure } from "./suite";
import { enDoubleAuthentification, ouverteParMotDePasse } from "./methodes";
import { ecranFerme } from "@/lib/gestion/roles";
import { EN_TETE_PORTE, PORTES_SEPAREES, adresseConsole, type Porte } from "./portes";

/* ============================================================================
   LA SESSION — console de la plateforme ET backoffice des boutiques : la
   même application, DEUX ADRESSES et deux portes (lib/console/portes.ts).
   Par la porte des boutiques, la console ne s'ouvre pour personne ; par
   celle de la console, un backoffice ne s'ouvre qu'à un administrateur de
   la plateforme (l'accès support). Tant que les deux adresses n'en font
   qu'une (porte commune), rien de cela ne joue.

   LA CONSOLE (acces, exigeAdmin), dans cet ordre :
   1. une session OUVERTE PAR LE MOT DE PASSE (GoTrue) — une session ouverte
      par un code de vitrine (e-mail ou SMS, « otp ») compte comme aucune :
      la page de connexion montre son formulaire (lib/console/methodes.ts,
      audit de sécurité du 07/12) ;
   2. un ADMINISTRATEUR de la plateforme (plateforme.administrateurs) ;
   3. la DOUBLE AUTHENTIFICATION (aal2) — voir plus bas.

   LE BACKOFFICE (accesEquipe, exigeMembre) :
   1. une session ouverte par le mot de passe, de même ;
   2. un MEMBRE actif d'au moins une boutique (public.mes_acces, lu avec la
      session de l'utilisateur : la base ne rend que SES boutiques) ;
   3. la double authentification — voir plus bas.
   Un compte qui n'est ni l'un ni l'autre est refusé (/refuse).

   LA DOUBLE AUTHENTIFICATION (migration …_double_auth_facultative) :
   · qui a enregistré une application donne TOUJOURS son code (aal2) :
     sans quoi un mot de passe volé suffirait ;
   · qui vient d'être réinitialisé par SkanEcom (téléphone perdu) en
     enregistre une nouvelle avant d'entrer, sans « Plus tard » ;
   · qui n'en a pas en est tenu seulement si un réglage l'exige — celui de
     la plateforme pour son équipe, celui de la boutique pour ses
     propriétaires et administrateurs ; coupés par défaut. Sinon elle lui
     est proposée à la connexion (« Plus tard » la reporte), et il l'active
     quand il veut depuis « Mon compte ».

   L'ACCÈS SUPPORT (C7) : un administrateur de la plateforme entre dans le
   backoffice d'une boutique le temps d'un accès ouvert depuis la console
   (mes_acces le rend avec son échéance et son motif), aux mêmes conditions
   de double authentification (la base les revérifie) ; échu ou fermé, il
   est renvoyé à la console.
   ========================================================================== */

/** Par quelle porte la requête est entrée (posé par la façade, src/proxy.ts). */
export async function porte(): Promise<Porte> {
  if (!PORTES_SEPAREES) return "commune";
  return (await headers()).get(EN_TETE_PORTE) === "gestion" ? "gestion" : "console";
}

/** Une page de la console, vue depuis l'une ou l'autre porte : relative par la sienne, entière
 *  depuis celle des boutiques (où elle n'existe pas). */
export async function versLaConsole(chemin: string): Promise<string> {
  if ((await porte()) !== "gestion") return chemin;
  return `${adresseConsole() ?? ""}${chemin}`;
}

export async function clientSession() {
  const magasin = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    // Les cookies de session de la console et du backoffice (audit du 07/12) : illisibles du navigateur
    // (aucun de leurs écrans ne lit la session côté client), en https seulement (l'adresse de la console :
    // en local, on est en http), jamais envoyés par un formulaire d'un autre site. Le proxy pose les mêmes
    // en rafraîchissant la session (src/proxy.ts). Leur nom ne change pas : les sessions ouvertes le restent.
    cookieOptions: { httpOnly: true, secure: (adresseConsole() ?? "").startsWith("https:"), sameSite: "lax" },
    cookies: {
      getAll: () => magasin.getAll(),
      setAll: (liste) => {
        // Un composant serveur ne peut pas écrire de cookie : le proxy a déjà
        // rafraîchi la session, on ignore. Les gestionnaires POST, eux, écrivent.
        try {
          for (const { name, value, options } of liste) magasin.set(name, value, options);
        } catch {}
      },
    },
  });
}

/** SkanEcom vient de réinitialiser sa double authentification (…_double_auth_reinitialisee) : il n'entre
 *  qu'après avoir enregistré une nouvelle application. Rangé par la base dans app_metadata, que GoTrue rend
 *  avec la personne et qu'elle ne peut pas changer : lu sans un appel de plus. */
export const doubleAuthARefaire = (user: User): boolean => Boolean(user.app_metadata?.double_auth_a_refaire);

export type Acces =
  | { etat: "anonyme" }
  | { etat: "refuse"; user: User }
  | { etat: "aal1"; user: User; role: string }
  | { etat: "ok"; user: User; role: string };

/** Lu une fois par requête (lib/par-requete.ts) : le layout, le titre
 *  d'onglet et la page le partagent — un Worker gratuit ne permet que 50
 *  appels sortants par requête. */
export const acces = parRequete("console.acces", async function acces(): Promise<Acces> {
  const sb = await clientSession();
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user) return { etat: "anonyme" };
  // Ouverte par un code (celle d'une vitrine, ou d'un lien d'accès pas encore suivi de son mot de passe) :
  // comme sans session (lu dans le jeton, sans appel de plus).
  const { data: niveau } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!ouverteParMotDePasse(niveau?.currentAuthenticationMethods)) return { etat: "anonyme" };
  // Par la porte des boutiques, la console ne s'ouvre pour personne — administrateur compris.
  if ((await porte()) === "gestion") return { etat: "refuse", user };

  const { data: role } = await clientService().rpc("console_administrateur", { p_user_id: user.id });
  if (!role) return { etat: "refuse", user };

  if (!enDoubleAuthentification(niveau)) {
    // Une application enregistrée : son code, toujours ; ou une nouvelle à enregistrer après une réinitialisation.
    if (niveau?.nextLevel === "aal2" || doubleAuthARefaire(user)) return { etat: "aal1", user, role: role as string };
    // Aucune : seulement si la plateforme l'exige de son équipe.
    const { data: exigee } = await clientService().rpc("console_double_auth_exigee");
    if (exigee === true) return { etat: "aal1", user, role: role as string };
  }
  return { etat: "ok", user, role: role as string };
});

/** « Mot de passe oublié » d'un compte protégé par une application (bienvenue/valider, ou « Mon compte »
 *  quand GoTrue veut une preuve récente) : la session donne d'abord le code de son application, puis le
 *  nouveau mot de passe se choisit (cookie COOKIE_REPRISE_MDP, un quart d'heure). Seule exception à la
 *  règle du mot de passe — la session du lien, ouverte par un code, peut la donner — et seulement tant
 *  qu'elle n'est pas en double authentification. Rend la personne, ou null. */
export async function repriseMotDePasse(): Promise<User | null> {
  if (!(await cookies()).get(COOKIE_REPRISE_MDP)) return null;
  const sb = await clientSession();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: niveau } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  return niveau?.currentLevel === "aal2" ? null : data.user;
}

/** Pour les pages protégées : renvoie l'administrateur, ou redirige vers la
 *  bonne porte. */
export async function exigeAdmin(): Promise<{ user: User; role: string }> {
  const a = await acces();
  if (a.etat === "anonyme") redirect("/connexion");
  if (a.etat === "refuse") {
    // Pas administrateur : peut-être membre d'une boutique.
    const e = await accesEquipe();
    redirect(e.etat === "ok" ? "/gestion" : e.etat === "aal1" ? "/double-authentification" : "/refuse");
  }
  if (a.etat === "aal1") redirect("/double-authentification");
  return a;
}

/* ---------------------------------------------------------------------------
   Le backoffice des boutiques
   ------------------------------------------------------------------------- */

export type Role = "proprietaire" | "admin" | "confirmateur" | "preparateur" | "vendeur" | "comptable" | "lecture";
export type Membre = {
  boutique_id: string;
  slug: string;
  nom: string;
  statut: string;
  role: Role;
  /** Un accès support (C7) : son échéance et son motif ; null pour l'équipe. */
  support_jusqu_a: string | null;
  support_motif: string | null;
  /** Une boutique de démonstration : ses commandes et ses clients sont fictifs. */
  demonstration?: boolean;
  /** La préparation, dans une boutique qui l'a limitée aux commandes, au catalogue, au stock et au SAV. */
  restreint?: boolean;
  /** La boutique range son stock en plusieurs lieux. */
  plusieurs_lieux?: boolean;
  /** Le seul lieu où travaille ce membre (sa commande, son stock) ; null : tous. */
  lieu_id?: string | null;
  lieu?: string | null;
  /** La comptabilité, dans une boutique qui lui a ouvert les prix d'achat et les marges (equipe.comptable_achats). */
  lit_achats?: boolean;
};

/** Les rôles à qui la double authentification est proposée à la connexion
 *  (et qu'une boutique peut tenir de l'avoir). */
export const ROLES_AAL2: Role[] = ["proprietaire", "admin"];

export type AccesEquipe =
  | { etat: "anonyme" }
  | { etat: "aucune"; user: User }
  | { etat: "aal1"; user: User; boutiques: Membre[] }
  | { etat: "ok"; user: User; boutiques: Membre[] };

/** Lue une fois par requête (lib/par-requete.ts) : le layout du backoffice,
 *  son titre d'onglet et la page la partagent. */
export const accesEquipe = parRequete("console.accesEquipe", async function accesEquipe(): Promise<AccesEquipe> {
  const sb = await clientSession();
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user) return { etat: "anonyme" };
  // Ouverte par un code : comme sans session (la base refuserait de même, private.session_membre_suffisante).
  const { data: niveau } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!ouverteParMotDePasse(niveau?.currentAuthenticationMethods)) return { etat: "anonyme" };

  // Par la porte de la console, un backoffice ne s'ouvre qu'à un administrateur de la plateforme
  // (l'accès support, ou sa propre boutique) : un commerçant y est sans accès, et la page de refus
  // lui donne son adresse.
  const par = await porte();
  if (par === "console" && !(await estAdministrateur(user.id))) return { etat: "aucune", user };

  const { data: lignes } = await sb.rpc("mes_acces");
  // L'accès support se prend depuis la console, et s'exerce par sa porte : jamais par celle des boutiques.
  const boutiques = ((lignes ?? []) as Membre[]).filter((b) => par !== "gestion" || !b.support_jusqu_a);
  if (boutiques.length === 0) return { etat: "aucune", user };

  if (!enDoubleAuthentification(niveau)) {
    // Une application enregistrée (quel que soit le rôle) : son code, toujours ; de même pour qui doit en
    // enregistrer une nouvelle après une réinitialisation (la base le refuserait : double_auth_exigee_pour_moi).
    if (niveau?.nextLevel === "aal2" || doubleAuthARefaire(user)) return { etat: "aal1", user, boutiques };
    // Aucune : seulement si une boutique (ou la plateforme, pour l'accès
    // support) l'exige des rôles qui ont la main.
    if (boutiques.some((b) => ROLES_AAL2.includes(b.role) || b.support_jusqu_a)) {
      const { data: exigee } = await sb.rpc("double_auth_exigee_pour_moi");
      if (exigee === true) return { etat: "aal1", user, boutiques };
    }
  }
  return { etat: "ok", user, boutiques };
});

/** Pour les pages et les gestionnaires du backoffice d'UNE boutique : le
 *  membre et son rôle, ou la bonne porte. Une boutique dont on n'est pas
 *  membre n'existe pas (404), comme pour un visiteur. */
/** La connexion, avec de quoi revenir à la page du backoffice d'où l'on vient
 *  (lib/console/suite.ts) — et, pour un geste envoyé, de quoi dire qu'il n'a
 *  pas été enregistré. */
export async function versConnexion(): Promise<string> {
  const h = await headers();
  const suite = suiteSure(h.get(EN_TETE_CHEMIN));
  if (!suite) return "/connexion";
  return `/connexion?${new URLSearchParams({ suite, ...(h.get(EN_TETE_GESTE) ? { geste: "1" } : {}) })}`;
}

export async function exigeMembre(slug: string): Promise<{ user: User; boutique: Membre; boutiques: Membre[] }> {
  const a = await accesEquipe();
  if (a.etat === "anonyme") redirect(await versConnexion());
  if (a.etat === "aal1") redirect("/double-authentification");
  const boutique = a.etat === "ok" ? a.boutiques.find((b) => b.slug === slug) : undefined;
  if (!boutique) {
    // Un administrateur de la plateforme dont l'accès support a pris fin
    // retrouve la page Support de la boutique dans la console.
    if (await estAdministrateur(a.user.id)) redirect(await versLaConsole(`/boutiques/${encodeURIComponent(slug)}/support?fin=1`));
    if (a.etat === "aucune") redirect("/refuse");
    notFound();
  }
  if (!boutique.support_jusqu_a) noterVu(a.user.id, boutique.boutique_id);
  // Un écran que ce rôle n'ouvre pas : retour à « Aujourd'hui », qui dit lequel (lib/gestion/roles.ts).
  // Un geste envoyé (POST) n'est pas renvoyé d'ici : la base le refuse, et l'écran dit pourquoi.
  const h = await headers();
  const ferme = h.get(EN_TETE_GESTE) ? null : ecranFerme(boutique, h.get(EN_TETE_CHEMIN) ?? "");
  if (ferme) redirect(`/gestion/${slug}/aujourdhui?reserve=${ferme}`);
  return { user: a.user, boutique, boutiques: a.etat === "ok" ? a.boutiques : [] };
}

/* « Vu à » dans la page Équipe suit les pages ouvertes, pas l'heure de la connexion (migration …_equipe_prevenue).
   En fond, et une fois par minute au plus et par personne : un appel de moins sur les cinquante d'un Worker gratuit. */
const vus = new Map<string, number>();
function noterVu(userId: string, boutiqueId: string): void {
  const cle = `${userId}:${boutiqueId}`;
  if (Date.now() - (vus.get(cle) ?? 0) < 60_000) return;
  if (vus.size > 500) vus.clear();
  vus.set(cle, Date.now());
  enFond(clientSession().then((sb) => sb.rpc("gestion_vu", { p_boutique_id: boutiqueId })));
}

export const estAdministrateur = parRequete("console.estAdministrateur", async function estAdministrateur(userId: string): Promise<boolean> {
  const { data } = await clientService().rpc("console_administrateur", { p_user_id: userId });
  return Boolean(data);
});
