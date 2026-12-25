import type { Metadata } from "next";
import { NOMS_RESEAU } from "@/lib/reseaux";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { Enveloppe, Facebook, Fleche, Instagram, LogoWhatsApp, Magasin, Telephone, TikTok } from "@/components/Icones";
import { cadre as chargeCadre } from "@/lib/boutique";
import { NUMERO_DEMANDE } from "@/lib/commande";
import { aUnContact, contactDe, lienItineraire } from "@/lib/contact";
import { t } from "@/lib/i18n";
import { FormulaireContact } from "@/components/FormulaireContact";
import { SectionContact } from "@/components/SectionsVitrine";

/* ============================================================================
   CONTACT — les moyens de joindre la boutique, en grand et au doigt :
   WhatsApp d'abord (le canal que les acheteurs préfèrent), le téléphone,
   l'e-mail ; puis le magasin ou l'adresse (et l'itinéraire), les horaires,
   les réseaux, et le suivi d'une commande. Tout vient des réglages : sans
   aucun moyen réglé, la page n'existe pas.
   ========================================================================== */

export const revalidate = 300;

export const metadata: Metadata = { title: t.contact.titre };

const ICONES_RESEAU = { instagram: Instagram, facebook: Facebook, tiktok: TikTok };

type Params = { params: Promise<{ boutique: string }>; searchParams: Promise<{ demande?: string; erreur?: string }> };

/** Le retour d'une demande envoyée sans JavaScript (contact/envoyer) : partie, ou non. */
function RetourDemande({ demande, erreur, boutique }: { demande?: string; erreur?: string; boutique: string }) {
  if (demande && (NUMERO_DEMANDE.test(demande) || demande === "envoyee")) {
    return <p className="message message-succes contact-retour" role="status">{t.formulaire.merciTitre} {t.formulaire.merciTexte(boutique, demande === "envoyee" ? null : demande)}</p>;
  }
  return erreur ? <p className="message message-erreur contact-retour" role="alert">{t.formulaire.erreur}</p> : null;
}

export default async function Contact({ params, searchParams }: Params) {
  const { boutique } = await params;
  const { demande, erreur } = await searchParams;
  const cadre = await chargeCadre(boutique);
  const c = contactDe(cadre, t.contact.messageWhatsapp(cadre.boutique.nom));
  if (!aUnContact(c) && !cadre.formulaire) notFound();

  // Le Studio : la page Contact est son appel, en grand — le titre, les moyens directs, le formulaire.
  if (cadre.theme.structure === "studio") {
    return (
      <Gabarit className="flex-1">
        <div className="enveloppe"><RetourDemande demande={demande} erreur={erreur} boutique={cadre.boutique.nom} /></div>
        <SectionContact rang={-1} section={null} cadre={cadre} principal />
      </Gabarit>
    );
  }

  return (
    <Gabarit className="enveloppe flex-1 contact-page">
      <header className="contact-tete">
        <p className="etiquette">{t.contact.etiquette}</p>
        <h1>{t.contact.titre}</h1>
        <p className="chapo">{t.contact.chapo(cadre.boutique.nom)}</p>
      </header>
      <RetourDemande demande={demande} erreur={erreur} boutique={cadre.boutique.nom} />
      {cadre.formulaire ? (
        <section className="contact-formulaire" id="contact" aria-labelledby="contact-formulaire-titre">
          <h2 id="contact-formulaire-titre">{t.formulaire.titre}</h2>
          <FormulaireContact boutique={cadre.boutique.nom} sujets={cadre.formulaire.sujets} apercu={cadre.apercu === true} />
        </section>
      ) : null}

      <div className="contact-grille">
        <ul className="contact-canaux" role="list">
          {c.whatsapp ? (
            <li>
              <a className="contact-canal" data-canal="whatsapp" href={c.whatsapp.href} target="_blank" rel="noopener noreferrer">
                <span className="contact-canal-icone"><LogoWhatsApp taille={24} /></span>
                <span className="contact-canal-texte">
                  <b>{t.contact.ecrireWhatsapp}</b>
                  <span>{c.whatsapp.lisible}</span>
                  <span className="legende">{t.contact.reponseWhatsapp}</span>
                </span>
                <Fleche taille={18} className="icone-fleche rtl:-scale-x-100" />
              </a>
            </li>
          ) : null}
          {c.telephone ? (
            <li>
              <a className="contact-canal" data-canal="telephone" href={c.telephone.href}>
                <span className="contact-canal-icone"><Telephone taille={22} /></span>
                <span className="contact-canal-texte">
                  <b>{t.contact.appeler}</b>
                  <span>{c.telephone.lisible}</span>
                  {/* Un magasin a d'autres horaires : dire que ceux-ci sont ceux du téléphone, pas les siens (Mourad N095). */}
                  {c.horaires ? <span className="legende">{c.lieux.some((l) => l.horaires && l.horaires !== c.horaires) ? t.contact.serviceClient(c.horaires) : c.horaires}</span> : null}
                </span>
                <Fleche taille={18} className="icone-fleche rtl:-scale-x-100" />
              </a>
            </li>
          ) : null}
          {c.email ? (
            <li>
              <a className="contact-canal" data-canal="email" href={c.email.href}>
                <span className="contact-canal-icone"><Enveloppe taille={22} /></span>
                <span className="contact-canal-texte">
                  <b>{t.contact.ecrire}</b>
                  <span>{c.email.lisible}</span>
                </span>
                <Fleche taille={18} className="icone-fleche rtl:-scale-x-100" />
              </a>
            </li>
          ) : null}
        </ul>

        <div className="contact-infos">
          {c.lieux.length ? (
            <section>
              <h2>{c.lieux.length > 1 ? t.contact.magasins : c.magasin ? t.contact.magasin : t.contact.adresse}</h2>
              {c.lieux.map((l) => (
                <div key={l.cle} className="contact-magasin">
                  <p className="contact-lieu"><Magasin taille={18} /> <span>{l.texte}</span></p>
                  {l.horaires ? <p className="legende">{l.horaires}</p> : null}
                  {l.telephone ? <a className="lien-souligne" href={l.telephone.href}>{l.telephone.lisible}</a> : null}
                  <a className="lien-souligne" href={lienItineraire(l.carte)} target="_blank" rel="noopener noreferrer">{t.contact.itineraire}</a>
                </div>
              ))}
            </section>
          ) : null}
          {c.horaires && !c.telephone ? (
            <section>
              <h2>{t.contact.horaires}</h2>
              <p>{c.lieux.some((l) => l.horaires && l.horaires !== c.horaires) ? t.contact.serviceClient(c.horaires) : c.horaires}</p>
            </section>
          ) : null}
          {c.reseaux.length ? (
            <section>
              <h2>{t.contact.reseaux}</h2>
              <ul className="contact-reseaux" role="list">
                {c.reseaux.map((r) => {
                  const Icone = ICONES_RESEAU[r.reseau];
                  return (
                    <li key={r.reseau}>
                      <a href={r.url} target="_blank" rel="noopener noreferrer me" aria-label={t.pied.reseauAria(NOMS_RESEAU[r.reseau], r.compte)}>
                        <Icone taille={20} /> <span>{r.compte}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section className="contact-suivi">
            <h2>{t.contact.suivi}</h2>
            <p>{t.contact.suiviTexte}</p>
            <Link className="btn btn-second" href="/suivi">{t.suivi.titre}</Link>
          </section>
        </div>
      </div>
    </Gabarit>
  );
}
