import { Confirmation } from "./Confirmation";
import { Icone } from "./Icone";
import { quand } from "@/lib/gestion/libelles";
import { urlFichier } from "@/lib/photos";
import { phraseEvenement, poidsLisible, type CoteTicket, type MessageTicket } from "@/lib/assistance";

/* ============================================================================
   LE FIL D'UN TICKET — les messages dans l'ordre, les siens à droite, ceux de
   l'autre côté à gauche ; les étapes (pris en charge, résolu, rouvert) en une
   ligne au milieu ; une note interne (console seulement) teintée, cadenassée.
   Le même fil des deux côtés : `pour` dit de quel côté on lit. À la console,
   le contenu d'un message s'efface (un mot de passe, des prix d'achat collés
   là par erreur) : la place reste, le geste est au journal.
   ========================================================================== */

export function FilTicket({ messages, pour, maintenant, numero, fichiers }: {
  messages: MessageTicket[]; pour: CoteTicket; maintenant: Date;
  /** Où prendre un document joint : l'adresse, à laquelle on ajoute le message. */
  fichiers: string;
  /** À la console : le numéro du ticket, pour effacer un message. */
  numero?: number;
}) {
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
            {/* (un div : « Effacer » porte une boîte et un formulaire, qu'un paragraphe ne peut pas contenir) */}
            <div className="tk-msg-tete">
              {m.interne ? <Icone nom="cle" taille={12} /> : null}
              <strong>{qui}</strong>
              <time dateTime={m.cree_le}>{quand(m.cree_le, maintenant)}</time>
              {numero ? (
                <Confirmation id={`effacer-${m.id}`} declencheur="Effacer" classeDeclencheur="btn-lien tk-effacer" titre="Effacer ce message ?"
                  texte="Son texte et son fichier disparaissent pour tout le monde, pour de bon. Il restera « message effacé », et le geste au journal."
                  action="/assistance/effacer" champs={{ numero: String(numero), message: m.id }} bouton="Effacer" />
              ) : null}
            </div>
            {m.texte ? <p className="tk-msg-texte">{m.texte}</p> : null}
            {m.fichier ? (
              <a className="tk-document" href={`${fichiers}${m.id}`} download>
                <Icone nom="fichier" taille={16} />
                <span><b>{m.fichier.nom}</b><small>{poidsLisible(m.fichier.poids)} · Télécharger</small></span>
              </a>
            ) : null}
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
