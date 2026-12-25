import { Icone } from "@/components/console/Icone";
import { attendEncore, phraseAvant, quiRepond, type AvantDePartir as Avant } from "@/lib/gestion/avant-de-partir";

/** Au-dessus du bouton qui expédie : ce que le client a écrit et que personne n'a lu, l'appel qu'il a demandé (clients N072). */
export function AvantDePartir({ dits, maintenant, versDemande, repond }: {
  dits: Avant[]; maintenant: Date;
  /** La carte de sa demande, plus haut : y répondre. */
  versDemande: boolean;
  /** Cette personne peut-elle y répondre ? Sinon, à qui le montrer (alpha, Mourad N105). */
  repond: (genre: string) => boolean;
}) {
  if (!dits.length) return null;
  return (
    <div className="bo-avant" data-calme={dits.some(attendEncore) ? undefined : ""} role="note" aria-label="Avant de partir">
      {dits.map((x) => (
        <div key={x.cle}>
          <p><Icone nom={x.genre === "appel" ? "telephone" : x.genre === "je_paie" ? "cadeau" : "message"} taille={14} /> <b>{phraseAvant(x, maintenant)}</b></p>
          {x.message ? <blockquote>« {x.message.trim()} »</blockquote> : null}
          {!versDemande || x.genre === "appel" || x.genre === "je_paie" ? null
            : repond(x.genre) ? <a href={`#demande-${x.cle}`} className="lien">Lui répondre, ou « C&apos;est vu »</a> : <p>{quiRepond(x.genre)}</p>}
        </div>
      ))}
    </div>
  );
}

/** Ce que l'écran a montré, dans le formulaire du geste : la route voit ce qui est arrivé depuis. */
export const Vus = ({ dits, formulaire }: { dits: Avant[]; formulaire?: string }) => <>{dits.map((x) => <input key={x.cle} type="hidden" name="vu" value={x.cle} form={formulaire} />)}</>;
