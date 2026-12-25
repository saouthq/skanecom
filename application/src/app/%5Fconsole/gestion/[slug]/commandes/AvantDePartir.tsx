import { Icone } from "@/components/console/Icone";
import { attendEncore, phraseAvant, type AvantDePartir as Avant } from "@/lib/gestion/avant-de-partir";

/** Au-dessus du bouton qui expédie : ce que le client a écrit et que personne n'a lu, l'appel qu'il a demandé (clients N072). */
export function AvantDePartir({ dits, maintenant, versDemande }: { dits: Avant[]; maintenant: Date; /** La carte de sa demande, plus haut : y répondre. */ versDemande: boolean }) {
  if (!dits.length) return null;
  return (
    <div className="bo-avant" data-calme={dits.some(attendEncore) ? undefined : ""} role="note" aria-label="Avant de partir">
      {dits.map((x) => (
        <div key={x.cle}>
          <p><Icone nom={x.genre === "appel" ? "telephone" : "message"} taille={14} /> <b>{phraseAvant(x, maintenant)}</b></p>
          {x.message ? <blockquote>« {x.message.trim()} »</blockquote> : null}
          {versDemande && x.genre !== "appel" ? <a href={`#demande-${x.cle}`} className="lien">Lui répondre, ou « C&apos;est vu »</a> : null}
        </div>
      ))}
    </div>
  );
}

/** Ce que l'écran a montré, dans le formulaire du geste : la route voit ce qui est arrivé depuis. */
export const Vus = ({ dits, formulaire }: { dits: Avant[]; formulaire?: string }) => <>{dits.map((x) => <input key={x.cle} type="hidden" name="vu" value={x.cle} form={formulaire} />)}</>;
