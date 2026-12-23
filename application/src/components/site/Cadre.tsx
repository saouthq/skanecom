import type { Metadata } from "next";
import { adresseGestion } from "@/lib/console/portes";
import { adresseReferencable } from "@/lib/seo";
import { adresseHote, hoteSite, type ContenuSite } from "@/lib/site";

/* ============================================================================
   LE CADRE DES PAGES DU SITE DE SKANECOM — l'en-tête, le pied, et ce que
   chaque page dit d'elle aux moteurs. Une ancre de l'accueil se suit depuis
   n'importe quelle page (« /#google ») ; sur l'accueil, elle reste dans la page.
   ========================================================================== */

export type PageSite = "accueil" | "gestion" | "introuvable";

export function metadonnees({ titre, description, chemin }: { titre: string; description: string; chemin: "/" | "/gestion" }): Metadata {
  const hote = hoteSite();
  const url = hote ? `${adresseHote(hote)}${chemin}` : undefined;
  return {
    title: { absolute: titre },
    description,
    alternates: url ? { canonical: url } : undefined,
    robots: hote && adresseReferencable(hote) ? { index: true, follow: true } : { index: false, follow: false },
    icons: { icon: { url: "/favicon.ico", type: "image/svg+xml" } },
    openGraph: { type: "website", siteName: "SkanEcom", locale: "fr_TN", title: titre, description, url },
  };
}

function liens(c: ContenuSite, page: PageSite) {
  const ancre = (nom: string) => (page === "accueil" ? `#${nom}` : `/#${nom}`);
  return {
    accueil: page === "accueil" ? "#haut" : "/",
    demander: ancre("demander"),
    menu: [
      c.demonstrations.length ? { href: ancre("modeles"), nom: "Boutiques" } : null,
      { href: "/gestion", nom: "Gestion" },
      { href: ancre("google"), nom: "Google" },
      c.formules.length ? { href: ancre("formules"), nom: "Formules" } : null,
      { href: ancre("questions"), nom: "Questions" },
    ].filter((l) => l !== null),
  };
}

export function EnTeteSite({ contenu, page }: { contenu: ContenuSite; page: PageSite }) {
  const l = liens(contenu, page);
  const gestion = adresseGestion();
  return (
    <>
      <a className="sp-evitement" href="#contenu">Aller au contenu</a>
      <header className="sp-entete">
        <a href={l.accueil} className="sp-marque" aria-label={page === "accueil" ? "SkanEcom, haut de la page" : "SkanEcom, l'accueil"}>SkanEcom</a>
        <nav className="sp-nav" aria-label="Le site">
          {l.menu.map((x) => <a key={x.nom} href={x.href} aria-current={page === "gestion" && x.href === "/gestion" ? "page" : undefined}>{x.nom}</a>)}
        </nav>
        <div className="sp-entete-gestes">
          {gestion ? <a className="sp-lien-discret" href={`${gestion}/connexion`}>Se connecter</a> : null}
          <a className="sp-bouton sp-bouton-petit" href={l.demander}>Demander ma boutique</a>
        </div>
      </header>
    </>
  );
}

/** « Ou appelez-nous au …, sur WhatsApp au … » : rien tant que la console n'a rien réglé (alpha, console N087). */
export function JoindreSite({ contenu }: { contenu: ContenuSite }) {
  const m = contenu.joindre;
  if (!m.length) return null;
  return (
    <p className="sp-joindre">
      {m[0].cle === "telephone" ? "Vous préférez appeler ? Nous sommes " : "Vous préférez écrire ? Nous sommes "}
      {m.map((x, i) => (
        <span key={x.cle}>
          {i === 0 ? "" : i === m.length - 1 ? " ou " : ", "}{x.avant}
          <a href={x.href} {...(x.cle === "whatsapp" ? { target: "_blank", rel: "noopener" } : {})}>{x.texte}</a>
        </span>
      ))}.
    </p>
  );
}

export function PiedSite({ contenu, page }: { contenu: ContenuSite; page: PageSite }) {
  const l = liens(contenu, page);
  const gestion = adresseGestion();
  return (
    <footer className="sp-pied">
      <p className="sp-marque">SkanEcom</p>
      <nav aria-label="Pied de page">
        {l.menu.map((x) => <a key={x.nom} href={x.href}>{x.nom}</a>)}
        {gestion ? <a href={`${gestion}/connexion`}>Espace commerçant</a> : null}
      </nav>
      {contenu.joindre.length ? (
        <address className="sp-pied-joindre">
          {contenu.joindre.map((x) => (
            <a key={x.cle} href={x.href} {...(x.cle === "whatsapp" ? { target: "_blank", rel: "noopener" } : {})}>{x.cle === "whatsapp" ? `WhatsApp ${x.texte}` : x.texte}</a>
          ))}
        </address>
      ) : null}
      <p>© {new Date().getFullYear()} SkanEcom. Le formulaire sert seulement à vous rappeler&nbsp;; pour faire effacer vos informations, dites-le-nous à l&apos;appel.</p>
    </footer>
  );
}
