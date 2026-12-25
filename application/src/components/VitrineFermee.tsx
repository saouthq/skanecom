import { Logo } from "./Entete";
import { contactDe } from "@/lib/contact";
import { moyensDeJoindre, type ContactSkanEcom } from "@/lib/joindre-skanecom";
import type { Cadre } from "@/lib/boutique";
import { PAGES_LEGALES } from "@/lib/legal";
import { t } from "@/lib/i18n";
import { adresseDuClient } from "@/lib/boutique-fermee";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   LA VITRINE FERMÉE — autour des pages que ses clients gardent (suivi,
   compte, facture, conditions ; lib/boutique-fermee.ts). Ni rayons, ni
   recherche, ni panier : ce qui mène à acheter n'y est pas. D'abord ce qui se
   passe, puis comment joindre quelqu'un.
   ========================================================================== */

export function EnteteFermee({ cadre }: { cadre: Cadre }) {
  const x = t.fermee;
  return (
    <header className="fermee-tete">
      <div className="enveloppe">
        <a className="fermee-marque" href="/"><Logo cadre={cadre} /></a>
        <nav aria-label={x.navigation}>
          <a href="/suivi">{x.suivre}</a>
          {cadre.reglages["compte.obligatoire"] !== false ? <a href="/compte#commandes">{x.compte}</a> : null}
        </nav>
      </div>
    </header>
  );
}

export function AvisFermee({ cadre, skanecom }: { cadre: Cadre; /** Suspendue pour fraude : c'est SkanEcom qu'on joint. */ skanecom: ContactSkanEcom | null }) {
  const x = t.fermee;
  const f = cadre.fermee;
  if (!f) return null;
  const c = contactDe(cadre);
  const liens = f.fraude
    ? (skanecom ? moyensDeJoindre(skanecom) : []).map((m) => ({ cle: m.cle, href: m.href, texte: m.cle === "telephone" ? x.appeler(m.texte) : m.cle === "whatsapp" ? x.whatsapp : m.texte }))
    : [
        c.telephone ? { cle: "telephone", href: c.telephone.href, texte: x.appeler(c.telephone.lisible) } : null,
        c.whatsapp ? { cle: "whatsapp", href: c.whatsapp.href, texte: x.whatsapp } : null,
        c.email ? { cle: "email", href: c.email.href, texte: c.email.lisible } : null,
      ].filter((l) => l !== null);
  return (
    <section className="fermee-avis enveloppe" aria-labelledby="fermee-titre" data-etat={f.etat}>
      <h2 id="fermee-titre">{typographie(x.titre[f.etat](cadre.boutique.nom))}</h2>
      <p>{x.achat[f.etat]} {x.reste}</p>
      {f.fraude ? <p>{x.fraude}</p> : null}
      {liens.length ? (
        <p className="fermee-contacts">
          <b>{f.fraude ? x.joindreSkanecom : x.joindre(cadre.boutique.nom)}</b>
          {liens.map((l) => <a key={l.cle} href={l.href} rel="noopener">{l.texte}</a>)}
        </p>
      ) : <p>{f.fraude ? x.sansContactFraude : x.sansContact}</p>}
    </section>
  );
}

/** En bas : les conditions qu'il a acceptées, qui est la boutique, ce qui est fait de ses données. */
export function PiedFerme() {
  return (
    <footer className="fermee-pied">
      <nav className="enveloppe" aria-label={t.pied.legal}>
        {PAGES_LEGALES.filter((p) => adresseDuClient(p.chemin, "GET")).map((p) => <a key={p.chemin} href={p.chemin}>{p.titre}</a>)}
      </nav>
    </footer>
  );
}
