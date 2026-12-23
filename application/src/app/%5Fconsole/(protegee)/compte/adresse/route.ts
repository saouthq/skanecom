import { createClient } from "@supabase/supabase-js";
import { clientService } from "@/lib/console/service";
import { ipDe, memeOrigine, vers } from "@/lib/console/http";
import { retourCompte, sessionCompte } from "@/lib/console/compte";
import { empreinteJeton, nouveauJeton } from "@/lib/console/adresse";
import { contactSkanEcom } from "@/lib/console/joindre";
import { adresseConsole, adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { courrielAdresseAncienne, courrielAdresseNouvelle, courrielAdressePrise, envoyerDeSkanEcom } from "@/lib/courriels/plateforme";

/* Changer son adresse de connexion : la nouvelle, et le mot de passe actuel
   (vérifié à part, comme pour en changer) ; puis un lien part dans chaque
   boîte, et rien ne change avant que les deux aient confirmé
   (/changer-adresse). L'écran répond la même chose quand la nouvelle adresse
   a déjà un compte : c'est elle qui l'apprend, dans sa boîte. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const retour = retourCompte(f.get("retour"));
  const nouvelle = String(f.get("nouvelle") ?? "").trim().slice(0, 200);
  const dit = (cle: "ok" | "erreur", texte: string) =>
    vers(`${retour}?${new URLSearchParams({ [cle]: texte, carte: "adresse", ...(cle === "erreur" && nouvelle ? { nouvelle } : {}) })}#t-adresse`);
  const moi = await sessionCompte();
  if (!moi) return vers("/connexion");
  if (moi.doitConfirmer) return vers("/double-authentification");
  const ip = ipDe(req);
  const service = clientService(ip);

  if (f.get("geste") === "annuler") {
    const { error } = await service.rpc("compte_adresse_annuler", { p_user_id: moi.id });
    return error ? dit("erreur", "La demande n'a pas pu être annulée : réessayez.") : dit("ok", "Demande annulée : votre adresse ne change pas, et les liens envoyés ne marchent plus.");
  }

  const origine = (retour === "/compte" ? adresseConsole() : adresseGestion()) ?? origineLocale(req);
  if (!origine) return dit("erreur", "L'adresse de la plateforme n'est pas réglée : aucun lien ne peut partir.");

  // Les essais comptent comme ceux de la connexion : une session laissée ouverte ne sert pas à deviner le mot de passe.
  const { data: attente } = await service.rpc("connexion_attente", { p_email: moi.email, p_ip: ip });
  if (Number(attente) > 0) return dit("erreur", `Trop d'essais : réessayez dans ${Number(attente)} minute${Number(attente) > 1 ? "s" : ""}.`);
  const verif = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: faux } = await verif.auth.signInWithPassword({ email: moi.email, password: String(f.get("actuel") ?? "") });
  await service.rpc("connexion_noter", { p_email: moi.email, p_ip: ip, p_reussie: !faux }).then(() => null, () => null);
  if (faux) return dit("erreur", "Le mot de passe n'est pas le bon.");
  await verif.auth.signOut({ scope: "local" });

  const [jetonAncienne, jetonNouvelle] = [nouveauJeton(), nouveauJeton()];
  const { data, error } = await service.rpc("compte_adresse_demander", {
    p_user_id: moi.id, p_nouvelle: nouvelle, p_empreinte_ancienne: await empreinteJeton(jetonAncienne), p_empreinte_nouvelle: await empreinteJeton(jetonNouvelle),
  });
  if (error) return dit("erreur", error.hint === "adresse" || error.code === "22023" ? `${error.message}.` : "La demande n'a pas pu être enregistrée : réessayez.");
  const d = data as { ancienne: string; nouvelle: string; prise: boolean };
  const lien = (jeton: string) => `${origine}/changer-adresse?${new URLSearchParams({ jeton })}`;
  const envois = await Promise.all([
    envoyerDeSkanEcom(d.ancienne, courrielAdresseAncienne(d.nouvelle, lien(jetonAncienne), await contactSkanEcom())),
    envoyerDeSkanEcom(d.nouvelle, d.prise ? courrielAdressePrise(`${origine}/connexion`) : courrielAdresseNouvelle(lien(jetonNouvelle))),
  ]);
  if (envois.some((e) => !e.ok)) {
    await service.rpc("compte_adresse_annuler", { p_user_id: moi.id });
    return dit("erreur", "Un des deux e-mails n'est pas parti : rien n'a changé. Vérifiez la nouvelle adresse, puis réessayez.");
  }
  return dit("ok", `Deux e-mails viennent de partir, à ${d.ancienne} et à ${d.nouvelle}. Confirmez dans les deux : votre adresse changera au second.`);
}
