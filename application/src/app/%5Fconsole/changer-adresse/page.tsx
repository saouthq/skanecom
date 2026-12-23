// La feuille de la console : ici, pas dans le layout racine (voir ../layout.tsx).
import "../feuille.css";
import type { Metadata } from "next";
import Link from "next/link";
import { Porte } from "@/components/console/Porte";
import { empreinteJeton, type LienAdresse } from "@/lib/console/adresse";
import { clientService } from "@/lib/console/service";

export const metadata: Metadata = { title: "Changer d'adresse", robots: { index: false } };

/* ============================================================================
   CONFIRMER UNE NOUVELLE ADRESSE DE CONNEXION — le lien reçu dans l'une des
   deux boîtes. L'ouvrir ne confirme rien (les messageries visitent les
   liens) : c'est le bouton qui répond. Sans session : on l'ouvre souvent sur
   un autre appareil que celui où l'on travaille.
   ========================================================================== */
export default async function ChangerAdresse({ searchParams }: { searchParams: Promise<{ jeton?: string; echec?: string }> }) {
  const { jeton = "", echec } = await searchParams;
  const empreinte = await empreinteJeton(jeton);
  const { data } = empreinte ? await clientService().rpc("compte_adresse_lien", { p_empreinte: empreinte }) : { data: null };
  const l = data as LienAdresse | null;

  if (!l || l.etat === "annule" || l.etat === "perime") {
    return (
      <Porte titre="Ce lien ne marche plus"
        description={l?.etat === "annule" ? "La demande a été annulée, ou remplacée par une plus récente. L'adresse de votre compte n'a pas changé."
          : l ? "Il valait 24 heures. L'adresse de votre compte n'a pas changé : refaites la demande depuis « Mon compte »."
          : "Il est incomplet : ouvrez-le tel qu'il vous a été envoyé."}>
        <Link href="/connexion" className="btn btn-second btn-bloc">Aller à la connexion</Link>
      </Porte>
    );
  }
  if (l.etat === "fait") {
    return (
      <Porte titre="C'est fait" description={<>Votre compte s&apos;ouvre maintenant avec <b>{l.nouvelle}</b>, et le même mot de passe.</>}>
        <Link href={`/connexion?${new URLSearchParams({ email: l.nouvelle })}`} className="btn btn-primaire btn-bloc btn-grand">Continuer</Link>
      </Porte>
    );
  }
  const celleCi = l.cote === "ancienne" ? l.ancienne_ok : l.nouvelle_ok;
  if (celleCi && !echec) {
    const autre = l.cote === "ancienne" ? l.nouvelle : l.ancienne;
    return (
      <Porte titre="Encore une confirmation" description={<>C&apos;est noté pour cette adresse. Ouvrez maintenant l&apos;e-mail envoyé à <b>{autre}</b> : votre adresse changera quand il aura confirmé aussi.</>}>
        <Link href="/connexion" className="btn btn-second btn-bloc">Aller à la connexion</Link>
      </Porte>
    );
  }
  return (
    <Porte
      titre={l.cote === "ancienne" ? "Changer d'adresse ?" : "Confirmer cette adresse ?"}
      description={l.cote === "ancienne"
        ? <>Votre compte SkanEcom ne s&apos;ouvrira plus avec {l.ancienne}, mais avec <b>{l.nouvelle}</b>.</>
        : <>Votre compte SkanEcom, aujourd&apos;hui {l.ancienne}, s&apos;ouvrira avec <b>{l.nouvelle}</b>.</>}
    >
      <form action="/changer-adresse/confirmer" method="post" className="carte porte-carte formulaire">
        {echec ? <p className="message message-erreur" role="alert">L&apos;adresse n&apos;a pas pu être changée : réessayez dans un instant. Si cela dure, joignez SkanEcom.</p> : null}
        <input type="hidden" name="jeton" value={jeton} />
        <button type="submit" className="btn btn-primaire btn-bloc btn-grand">Confirmer</button>
        <p className="aide">Vous n&apos;avez rien demandé ? Fermez cette page : rien ne changera.</p>
      </form>
    </Porte>
  );
}
