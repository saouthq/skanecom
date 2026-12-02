import { Icone } from "./Icone";
import { quand } from "@/lib/gestion/libelles";
import { urlFichier } from "@/lib/photos";
import { phraseEvenement, type CoteTicket, type MessageTicket } from "@/lib/assistance";

/* ============================================================================
   LE FIL D'UN TICKET — les messages dans l'ordre, les siens à droite, ceux de
   l'autre côté à gauche ; les étapes (pris en charge, résolu, rouvert) en une
   ligne au milieu ; une note interne (console seulement) teintée, cadenassée.
   Le même fil des deux côtés : `pour` dit de quel côté on lit.
   ========================================================================== */

export function FilTicket({ messages, pour, maintenant }: { messages: MessageTicket[]; pour: CoteTicket; maintenant: Date }) {
  return (
    <ol className="tk-fil" aria-label="Les échanges du ticket">
      {messages.map((m) => {
        if (m.evenement) {
          return (
            <li key={m.id} className="tk-evt" data-evenement={m.evenement}>
              <span>{phraseEvenement(m, pour)} · <time dateTime={m.cree_le}>{quand(m.cree_le, maintenant)}</time></span>
            </li>
          );
        }
        const qui = m.interne ? `${m.auteur ?? "SkanEcom"} · note interne`
          : m.cote === "skanecom" ? (pour === "skanecom" && m.auteur ? `${m.auteur} · SkanEcom` : "SkanEcom")
          : m.moi ? "Vous" : (m.auteur ?? "La boutique");
        return (
          <li key={m.id} id={`m-${m.id}`} className="tk-msg" data-notre={m.cote === pour ? "" : undefined} data-interne={m.interne ? "" : undefined}>
            <p className="tk-msg-tete">
              {m.interne ? <Icone nom="cle" taille={12} /> : null}
              <strong>{qui}</strong>
              <time dateTime={m.cree_le}>{quand(m.cree_le, maintenant)}</time>
            </p>
            {m.texte ? <p className="tk-msg-texte">{m.texte}</p> : null}
            {m.capture ? (
              <a className="tk-capture" href={urlFichier(m.capture)} target="_blank" rel="noopener" aria-label="Ouvrir la capture d'écran en grand">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFichier(m.capture)} alt="Capture d'écran jointe" loading="lazy" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
