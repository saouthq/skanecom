import Link from "next/link";
import Image from "@/components/ImageFichier";
import { Fleche } from "./Icones";
import { enLigne, blocs, typographie } from "@/lib/texte-riche";
import { champ, t } from "@/lib/i18n";
import { minutesDeLecture, sommaire, type CarteConseil as Carte } from "@/lib/conseils";
import { urlFichier } from "@/lib/photos";
import type { CodeTheme } from "@/lib/theme";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LES CONSEILS, À LA VITRINE — la carte d'un conseil (la liste, une fiche,
   un rayon, « D'autres conseils »), le texte d'un conseil avec ses ancres,
   et la rangée « Nos conseils » qu'une fiche ou un rayon montre quand des
   conseils les citent. Communs aux deux gabarits : les polices, couleurs et
   angles viennent des jetons du thème (app/conseils.css), ce qui diffère se
   règle sous html[data-gabarit="technique"].
   ========================================================================== */

export const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

/** Une carte : la couverture (ou, sans elle, un aplat à l'initiale du titre), la date et le temps
 *  de lecture, le titre, le chapô. `forme` : « une » (la première de la liste, en grand),
 *  « compacte » (sur une fiche, un rayon : la couverture à côté du texte). */
export function CarteConseil({ conseil, forme = "normale", titre: Titre = "h2", prioritaire = false }: {
  conseil: Carte;
  forme?: "une" | "normale" | "compacte";
  titre?: "h2" | "h3";
  prioritaire?: boolean;
}) {
  const nom = champ(conseil, "titre");
  const chapo = champ(conseil, "chapo");
  return (
    <article className="conseil-carte" data-forme={forme}>
      <Link href={`/conseils/${conseil.slug}`} className="conseil-carte-lien">
        <span className="conseil-carte-image">
          {conseil.couverture ? (
            <Image src={urlFichier(conseil.couverture)} alt="" fill priority={prioritaire}
              sizes={forme === "une" ? "(min-width: 900px) 60vw, 100vw" : forme === "compacte" ? "(min-width: 700px) 12rem, 40vw" : "(min-width: 1100px) 30vw, (min-width: 700px) 45vw, 100vw"} />
          ) : (
            <span className="conseil-carte-initiale" aria-hidden="true">{nom.charAt(0)}</span>
          )}
        </span>
        <span className="conseil-carte-corps">
          <span className="conseil-carte-meta">
            <time dateTime={conseil.publie_le}>{JOUR.format(new Date(conseil.publie_le))}</time>
            <span aria-hidden="true"> · </span>
            <span>{t.conseils.minutes(minutesDeLecture(conseil.mots))}</span>
          </span>
          <Titre className="conseil-carte-titre">{typographie(nom)}</Titre>
          {chapo && forme !== "compacte" ? <span className="conseil-carte-chapo">{typographie(chapo)}</span> : null}
          <span className="conseil-carte-lire">
            {t.conseils.lire}
            <Fleche taille={14} className="icone-fleche rtl:-scale-x-100" />
          </span>
        </span>
      </Link>
    </article>
  );
}

/** Le texte d'un conseil, avec la mise en forme des pages (lib/texte-riche) : chaque intertitre
 *  porte l'ancre que le sommaire donne (« #le-poids »). */
export function TexteConseil({ corps }: { corps: string }) {
  const ancres = sommaire(corps);
  let n = 0;
  return (
    <div className="page-boutique-texte conseil-texte">
      {blocs(corps).map((b, i) => {
        const k = `c-${i}`;
        switch (b.genre) {
          case "ul": return <ul key={k}>{b.items.map((x, j) => <li key={j}>{enLigne(x, `${k}-${j}`)}</li>)}</ul>;
          case "ol": return <ol key={k}>{b.items.map((x, j) => <li key={j}>{enLigne(x, `${k}-${j}`)}</li>)}</ol>;
          case "h2": return <h2 key={k} id={ancres[n++]?.ancre}>{enLigne(b.texte, k)}</h2>;
          case "h3": return <h3 key={k}>{enLigne(b.texte, k)}</h3>;
          case "p": return <p key={k}>{enLigne(b.texte, k)}</p>;
        }
      })}
    </div>
  );
}

/** « Nos conseils » : sur une fiche ou un rayon, les conseils qui les citent (rien s'il n'y en a pas).
 *  `enveloppe` : la section pose ses marges (une page qui ne les a pas déjà, la fiche éditoriale). */
export function ConseilsLies({ conseils, gabarit, titre, id, enveloppe = false }: { conseils: Carte[]; gabarit: CodeTheme; titre: string; id: string; enveloppe?: boolean }) {
  if (conseils.length === 0) return null;
  const technique = gabarit === "technique";
  return (
    <section className={`${enveloppe ? "enveloppe " : ""}${technique ? "te-section" : "ed-section"} conseils-lies`} aria-labelledby={id}>
      <div className={technique ? "te-section-tete" : "ed-section-tete"}>
        <div>
          {technique ? null : <p className="etiquette">{t.conseils.lies}</p>}
          <h2 id={id}>{technique ? t.conseils.lies : titre}</h2>
        </div>
        <Link className={technique ? "te-lien-fleche" : "lien-souligne"} href="/conseils">
          {t.conseils.tous}
          {technique ? <Fleche taille={16} className="rtl:-scale-x-100" /> : null}
        </Link>
      </div>
      <ul className="conseils-lies-liste" role="list">
        {conseils.map((c) => (
          <li key={c.slug}>
            <CarteConseil conseil={c} forme="compacte" titre="h3" />
          </li>
        ))}
      </ul>
    </section>
  );
}
