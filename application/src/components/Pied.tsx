import Link from "next/link";
import { Logo } from "./Entete";
import { Billets, Bouclier, Bulle, Camion, CarteBancaire, Facebook, Instagram, LogoWhatsApp, Magasin, Retour, TikTok } from "./Icones";
import { LettreInscription } from "./LettreInscription";
import { MarqueGeante } from "./MarqueGeante";
import { OuvrirDemonstration } from "./RubanDemonstration";
import { OuvrirConsentementPub } from "./PixelsPub";
import { champ, t } from "@/lib/i18n";
import { texte } from "@/lib/theme";
import { lienConseil } from "@/lib/faits";
import { aUnContact, contactDe, lienItineraire } from "@/lib/contact";
import { magasinsDe, texteRetrait, villesApresA } from "@/lib/magasins";
import { PAGES_LEGALES, identiteLegale } from "@/lib/legal";
import type { Cadre } from "@/lib/boutique";

const ICONES_RESEAU = { instagram: Instagram, facebook: Facebook, tiktok: TikTok };
const NOMS_RESEAU = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" };

/** La boutique elle-même : ses pages (celles qu'elle met au pied), ses
 *  conseils dès qu'elle en publie un, le contact s'il y en a un, le suivi
 *  d'une commande, la garantie. */
function ListeBoutique({ cadre }: { cadre: Cadre }) {
  const pages = cadre.pages.filter((p) => p.dans_pied);
  return (
    <ul>
      {pages.map((p) => (
        <li key={p.slug}>
          <Link href={`/${p.slug}`}>{champ(p, "titre")}</Link>
        </li>
      ))}
      {cadre.conseils > 0 ? (
        <li>
          <Link href="/conseils">{t.conseils.titre}</Link>
        </li>
      ) : null}
      {aUnContact(contactDe(cadre)) ? (
        <li>
          <Link href="/contact">{t.pied.contact}</Link>
        </li>
      ) : null}
      {/* Un site vitrine ne prend pas de commande : rien à suivre. */}
      {cadre.siteVitrine ? null : (
        <li>
          <Link href="/suivi">{t.pied.suivreCommande}</Link>
        </li>
      )}
      {cadre.sav ? (
        <li>
          <Link href="/garantie-et-sav">{t.sav.lienPied}</Link>
        </li>
      ) : null}
      {/* Rien ne disait à un artisan qu'il peut avoir des prix pro (revue de Luna) : le compte l'explique. */}
      {cadre.comptesPro && !cadre.siteVitrine ? (
        <li>
          <Link href="/compte#pro">{t.pied.professionnels}</Link>
        </li>
      ) : null}
    </ul>
  );
}

/** Les réseaux de la boutique, et WhatsApp : des pastilles rondes. */
function Reseaux({ cadre, classe }: { cadre: Cadre; classe: string }) {
  if (cadre.reseaux.length === 0 && !cadre.whatsapp) return null;
  return (
    <ul className={classe} aria-label={t.pied.reseaux}>
      {cadre.reseaux.map((r) => {
        const Icone = ICONES_RESEAU[r.reseau];
        return (
          <li key={r.reseau}>
            <a href={r.url} target="_blank" rel="noopener noreferrer me" aria-label={t.pied.reseauAria(NOMS_RESEAU[r.reseau], r.compte)}>
              <Icone taille={18} />
            </a>
          </li>
        );
      })}
      {cadre.whatsapp ? (
        <li>
          <a href={`https://wa.me/${cadre.whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={t.contact.ecrireWhatsapp}>
            <LogoWhatsApp taille={17} />
          </a>
        </li>
      ) : null}
    </ul>
  );
}

/** Comment on paie, comment on reçoit : ce que les réglages disent, en
 *  pastilles (jamais le logo d'une marque : son nom). */
function Moyens({ cadre }: { cadre: Cadre }) {
  // Un site vitrine ne vend pas en ligne : ni paiement ni livraison à annoncer.
  if (cadre.siteVitrine) return null;
  const paiement = [
    cadre.livraison.cod ? { cle: "especes", icone: <Billets taille={16} />, texte: t.pied.especes } : null,
    cadre.konnectActif ? { cle: "carte", icone: <CarteBancaire taille={16} />, texte: t.pied.carte, note: t.pied.enLigne } : null,
    cadre.konnectActif ? { cle: "edinar", icone: <CarteBancaire taille={16} />, texte: t.pied.edinar, note: t.pied.enLigne } : null,
  ].filter((m) => m !== null);
  const livraison = [
    // À domicile : par le transporteur nommé, sinon partout (sans ce rappel, le retrait seul laissait croire qu'il faut venir).
    { cle: "domicile", icone: <Camion taille={16} />, texte: cadre.transporteur ? t.pied.livrePar(cadre.transporteur) : t.pied.partout },
    cadre.retrait ? { cle: "retrait", icone: <Magasin taille={16} />, texte: t.pied.retraitA(villesApresA(magasinsDe(cadre))) } : null,
  ].filter((m) => m !== null);
  if (paiement.length === 0 && livraison.length === 0) return null;
  const liste = (titre: string, moyens: { cle: string; icone: React.ReactNode; texte: string; note?: string }[]) =>
    moyens.length ? (
      <div className="pied-moyens-groupe">
        <p className="pied-moyens-titre" id={`pied-${titre}`}>{titre}</p>
        <ul aria-labelledby={`pied-${titre}`}>
          {moyens.map((m) => (
            <li key={m.cle} className="pied-moyen" title={m.note}>
              {m.icone}
              <span>{m.texte}{m.note ? <span className="sr-only"> — {m.note}</span> : null}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div className="enveloppe pied-moyens">
      {liste(t.pied.paiement, paiement)}
      {liste(t.pied.livraison, livraison)}
    </div>
  );
}

/** La lettre, si la boutique en a une. */
function Lettre({ cadre, classe }: { cadre: Cadre; classe: string }) {
  if (!cadre.lettre) return null;
  return (
    <div className="enveloppe">
      <LettreInscription boutique={cadre.boutique.nom} accroche={cadre.lettre.accroche} classe={classe} />
    </div>
  );
}

/* ============================================================================
   PIED DE PAGE — un par gabarit.

   Deux règles tenues ici, contre l'habitude :
   1. AUCUN lien mort : chaque lien mène à une page qui existe. Les colonnes
      de service portent des FAITS, et ces faits viennent des réglages, jamais
      du code ; les pages légales (lib/legal.ts) aussi.
   2. Les rayons listés sont les rayons RÉELS de la boutique.
   ========================================================================== */

export function Pied({ cadre }: { cadre: Cadre }) {
  return cadre.theme.code === "technique" ? <PiedTechnique cadre={cadre} /> : <PiedEditorial cadre={cadre} />;
}

function ListeRayons({ cadre }: { cadre: Cadre }) {
  // Le Studio : ses domaines et toutes ses réalisations ; on y regarde, on n'y cherche pas.
  const studio = cadre.theme.structure === "studio";
  return (
    <ul>
      {cadre.racines.map((c) => (
        <li key={c.slug}>
          <Link href={`/categorie/${c.slug}`}>{champ(c, "nom")}</Link>
        </li>
      ))}
      <li>
        <Link href="/catalogue">{studio ? t.pied.toutesLesRealisations : t.commun.toutLeCatalogue}</Link>
      </li>
      {studio ? null : (
        <li>
          <Link href="/recherche">{t.commun.rechercher}</Link>
        </li>
      )}
    </ul>
  );
}

/** Un site vitrine : au lieu de « Commander », comment le joindre — ses
 *  horaires, son téléphone, son e-mail, son adresse (et l'itinéraire). */
function NousJoindre({ cadre }: { cadre: Cadre }) {
  const c = contactDe(cadre);
  return (
    <ul className="ed-pied-faits pied-joindre">
      {c.horaires ? <li>{c.horaires}</li> : null}
      {c.telephone ? <li><a href={c.telephone.href}>{c.telephone.lisible}</a></li> : null}
      {c.email ? <li><a href={c.email.href}>{c.email.lisible}</a></li> : null}
      {c.lieux.map((l) => <li key={l.cle}><a href={lienItineraire(l.carte)} target="_blank" rel="noopener noreferrer">{l.texte}</a></li>)}
    </ul>
  );
}

/** Le titre de la colonne du catalogue : au Studio, celui de ses réalisations. */
function titreCatalogue(cadre: Cadre): string {
  return cadre.theme.structure === "studio" ? texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations) : t.pied.catalogue;
}

function Droits({ cadre }: { cadre: Cadre }) {
  return (
    <>
      <span>{t.pied.droits(new Date().getFullYear(), cadre.boutique.nom, texte(cadre.theme.textes, "origine") || undefined)}</span>
      <nav className="pied-legal" aria-label={t.pied.legal}>
        {/* Un site vitrine ne vend pas : pas de conditions de vente à lire. */}
        {PAGES_LEGALES.filter((p) => !cadre.siteVitrine || p.chemin !== "/conditions-de-vente").map((p) => (
          <Link key={p.chemin} href={p.chemin}>{p.titre}</Link>
        ))}
        {/* Changer d'avis sur les pixels publicitaires, à tout moment. */}
        {cadre.pixels ? <OuvrirConsentementPub className="pied-legal-bouton" /> : null}
        {/* Une démonstration : le commerçant qui la visite peut demander la sienne. */}
        {cadre.demonstration ? <OuvrirDemonstration className="pied-legal-bouton" /> : null}
      </nav>
      {/* Des prix masqués : aucune devise à annoncer. */}
      {cadre.prixMasques ? null : <span>{t.pied.devise}</span>}
    </>
  );
}

function PiedEditorial({ cadre }: { cadre: Cadre }) {
  const { livraison, theme } = cadre;
  const resume = texte(theme.textes, "resume");
  // Le Studio : un pied tenu, sans nom géant ; son nom en tête de la première colonne.
  const studio = theme.structure === "studio";
  return (
    <footer className="ed-pied mt-auto" data-zone="pied">
      <Lettre cadre={cadre} classe="ed-lettre" />
      <div className="enveloppe ed-pied-grille">
        <div className="ed-pied-intro">
          {studio ? <Link href="/" className="st-pied-logo" aria-label={t.marque.accueilAria(cadre.boutique.nom)}><Logo cadre={cadre} /></Link> : null}
          {resume ? <p>{resume}</p> : null}
          <Reseaux cadre={cadre} classe="pied-reseaux" />
        </div>
        <div>
          <p className="ed-pied-titre">{titreCatalogue(cadre)}</p>
          <ListeRayons cadre={cadre} />
        </div>
        <div>
          <p className="ed-pied-titre">{cadre.siteVitrine ? t.pied.laMaison : t.pied.laBoutique}</p>
          <ListeBoutique cadre={cadre} />
        </div>
        {cadre.siteVitrine ? (
          <div>
            <p className="ed-pied-titre">{t.pied.nousJoindre}</p>
            <NousJoindre cadre={cadre} />
          </div>
        ) : (
          <div>
            <p className="ed-pied-titre">{t.pied.commander}</p>
            <ul className="ed-pied-faits">
              {livraison.cod ? <li>{t.pied.paiementLivraison}</li> : null}
              {livraison.delai ? <li>{livraison.delai}</li> : null}
              <li>{t.produit.refusPossible}</li>
              {/* L'échange seul se lisait comme « pas de remboursement » : le délai légal d'abord (alpha, clients N008). */}
              {cadre.echanges ? <li>{t.pied.retractation(identiteLegale(cadre).retractationJours)}</li> : null}
              {cadre.echanges ? <li>{cadre.echanges}</li> : null}
            </ul>
          </div>
        )}
      </div>
      {/* Le nom en très grand : un choix de la boutique (réglage
          vitrine.signature_pied, éteint par défaut), jamais au Studio. */}
      {studio || !cadre.signaturePied ? null : (
        <div className="enveloppe ed-pied-marque" aria-hidden="true">
          {cadre.theme.logo ? <Logo cadre={cadre} className="marque-geante" /> : <MarqueGeante nom={cadre.boutique.nom} />}
        </div>
      )}
      <Moyens cadre={cadre} />
      <div className="enveloppe ed-pied-bas">
        <Droits cadre={cadre} />
      </div>
    </footer>
  );
}

function PiedTechnique({ cadre }: { cadre: Cadre }) {
  const { livraison, theme } = cadre;
  const resume = texte(theme.textes, "resume");
  const conseil = lienConseil(cadre);
  const services = [
    livraison.cod ? { icone: <Billets taille={22} />, titre: t.produit.payezALaLivraison, texte: t.produit.payezALaLivraisonTexte } : null,
    livraison.titre ? { icone: <Camion taille={22} />, titre: livraison.titre, texte: livraison.frais ?? "" } : null,
    cadre.retrait ? { icone: <Magasin taille={22} />, titre: t.produit.retraitMagasin, texte: texteRetrait(cadre) } : null,
    cadre.sav?.garantieMois ? { icone: <Bouclier taille={22} />, titre: t.annonce.garantie(cadre.sav.garantieMois), texte: t.sav.garantieTexte } : null,
    { icone: <Retour taille={22} />, titre: t.produit.refusPossible, texte: t.produit.refusPossibleTexte },
  ].filter((s) => s !== null)
    // Un site vitrine ne livre ni ne vend : il reste la garantie.
    .filter((s) => !cadre.siteVitrine || s.titre === (cadre.sav?.garantieMois ? t.annonce.garantie(cadre.sav.garantieMois) : null));

  return (
    <footer className="te-pied mt-auto" data-zone="pied">
      {services.length ? (
      <div className="te-pied-services">
        <ul className="enveloppe">
          {services.map((s) => (
            <li key={s.titre}>
              {s.icone}
              <span>
                <b>{s.titre}</b>
                <span>{s.texte}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      ) : null}
      <Lettre cadre={cadre} classe="te-lettre" />
      <div className="enveloppe te-pied-grille">
        <div>
          <Logo cadre={cadre} />
          {resume ? <p className="te-pied-resume">{resume}</p> : null}
          {conseil ? (
            <a className="te-pied-conseil" href={conseil} target="_blank" rel="noopener noreferrer">
              <Bulle taille={20} />
              {t.produit.conseilLien}
            </a>
          ) : null}
          <Reseaux cadre={cadre} classe="pied-reseaux te-pied-reseaux" />
        </div>
        <div>
          <p className="te-pied-titre">{titreCatalogue(cadre)}</p>
          <ListeRayons cadre={cadre} />
        </div>
        <div>
          <p className="te-pied-titre">{cadre.siteVitrine ? t.pied.laMaison : t.pied.laBoutique}</p>
          <ListeBoutique cadre={cadre} />
        </div>
        {cadre.siteVitrine ? (
          <div>
            <p className="te-pied-titre">{t.pied.nousJoindre}</p>
            <NousJoindre cadre={cadre} />
          </div>
        ) : (
          <div>
            <p className="te-pied-titre">{t.pied.services}</p>
            <ul>
              {livraison.cod ? <li>{t.pied.paiementLivraison}</li> : null}
              {livraison.delai ? <li>{livraison.delai}</li> : null}
              {cadre.retrait ? <li>{t.produit.retraitMagasin}</li> : null}
              {/* L'échange seul se lisait comme « pas de remboursement » : le délai légal d'abord (alpha, clients N008). */}
              {cadre.echanges ? <li>{t.pied.retractation(identiteLegale(cadre).retractationJours)}</li> : null}
              {cadre.echanges ? <li>{cadre.echanges}</li> : null}
            </ul>
          </div>
        )}
      </div>
      <Moyens cadre={cadre} />
      <div className="enveloppe te-pied-bas">
        <Droits cadre={cadre} />
      </div>
    </footer>
  );
}
