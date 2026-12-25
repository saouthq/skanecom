import type { Metadata } from "next";
import { cookies } from "next/headers";
import { exigeMembre, clientSession, porte } from "@/lib/console/session";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { COOKIE_CODES, sessionCompte } from "@/lib/console/compte";
import type { AdresseEnCours } from "@/lib/console/adresse";
import { clientService } from "@/lib/console/service";
import { PageCompte } from "@/components/console/PageCompte";
import type { EtatAppareils } from "@/components/console/PrevenirAppareil";
import { nomsEquipe } from "@/lib/gestion/noms";
import { clesPlateforme } from "@/lib/notifications";

export const metadata: Metadata = { title: "Mon compte" };

/* Mon compte, pour l'équipe d'une boutique — la même page que celle de
   l'équipe SkanEcom (/compte). */
export default async function MonCompteBoutique({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; carte?: string; nouvelle?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { user, boutique } = await exigeMembre(slug);
  const [moi, jar] = await Promise.all([sessionCompte(), cookies()]);
  const sb = await clientSession();
  const parLaConsole = (await porte()) === "console";
  const [{ data: dc }, { data: profil }, { data: appareils }, { data: adresse }] = await Promise.all([
    sb.rpc("compte_codes_secours"), sb.rpc("mon_profil"), sb.rpc("gestion_mes_appareils", { p_boutique_id: boutique.boutique_id }),
    clientService().rpc("compte_adresse_en_cours", { p_user_id: user.id }),
  ]);
  // Seulement à qui traite ce qui arrive ; et depuis l'adresse du backoffice, celle de l'application.
  const etatAppareils = appareils as EtatAppareils | null;
  const cles = !parLaConsole && etatAppareils?.genres.length ? await clesPlateforme().catch(() => null) : null;
  // Pas de nom à lui, mais sa boutique lui en a donné un : c'est celui-là que ses collègues lisent (alpha, mourad N012).
  const nom = (profil as { nom: string | null } | null)?.nom ?? null;
  const donne = nom ? null : (await nomsEquipe(boutique.boutique_id))(user.email ?? "");
  const nomVide = nom ? "Laissez vide pour revenir au nom que votre boutique vous a donné ou, sans lui, à votre adresse."
    : donne && donne !== user.email ? `Votre équipe vous lit déjà sous le nom que votre boutique vous a donné : « ${donne} ». Écrivez le vôtre pour le remplacer.` : undefined;
  let codesNeufs: string[] | null = null;
  try {
    const v = JSON.parse(decodeURIComponent(jar.get(COOKIE_CODES)?.value ?? "")) as { pour: string; codes: string[] };
    if (v.pour === user.id && Array.isArray(v.codes)) codesNeufs = v.codes;
  } catch { /* pas de codes tout juste créés */ }
  return (
    <PageCompte d={{
      email: user.email ?? "", nom, nomVide, role: `${LIBELLES_ROLE[boutique.role] ?? boutique.role} · ${boutique.nom}`, retour: `/gestion/${slug}/compte`,
      doubleAuth: moi?.aFacteur ?? false,
      codes: (dc ?? { restants: 0, crees_le: null }) as { restants: number; crees_le: string | null },
      codesNeufs, messages, adresse: (adresse as AdresseEnCours | null) ?? null, demonstration: user.app_metadata?.demonstration === true,
      // L'application s'installe depuis l'adresse du backoffice — pas pendant un accès support, par la console.
      application: parLaConsole ? null : `Le backoffice de ${boutique.nom}`,
      prevenir: cles && etatAppareils ? { slug, cle: cles.publique, etat: etatAppareils } : null,
    }} />
  );
}
