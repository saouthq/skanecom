"use client";

import { useId, useRef, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { caracteres } from "@/lib/caracteres";
import { LIMITES } from "@/lib/pages-forme";
import { corpsDeQuestions, liensDe, questionsDe, type PageEnQuestions } from "@/lib/questions-page";

/* ============================================================================
   LES QUESTIONS D'UNE PAGE, SANS SES SIGNES — une carte par question : ce
   que la cliente demande, ce qu'on lui répond ; en ajouter, en retirer, en
   changer l'ordre. Le texte gardé reste celui des pages (lib/questions-page).
   Les signes d'une réponse (un lien entre crochets) sont dits sous elle : on
   sait ce qu'ils font, et qu'on peut les laisser.
   ========================================================================== */

export function QuestionsPage({ id, valeur, changer, erreur, desactive = false }: {
  id: string;
  valeur: string;
  changer: (texte: string) => void;
  erreur?: string;
  desactive?: boolean;
}) {
  const base = useId();
  const liste = useRef<HTMLOListElement>(null);
  // Ce qu'on tape, tel quel (l'espace en fin de ligne d'une phrase en cours) : le texte gardé, lui, est net.
  const [page, setPage] = useState<PageEnQuestions>(() => questionsDe(valeur));
  const [recu, setRecu] = useState(valeur);
  // Le texte a changé d'ailleurs (« Revenir à la version publiée ») : on repart de lui.
  if (valeur !== recu && valeur !== corpsDeQuestions(page)) { setRecu(valeur); setPage(questionsDe(valeur)); }

  const poser = (neuve: PageEnQuestions) => {
    setPage(neuve);
    const texte = corpsDeQuestions(neuve);
    setRecu(texte);
    changer(texte);
  };
  const change = (i: number, x: Partial<PageEnQuestions["questions"][number]>) =>
    poser({ ...page, questions: page.questions.map((q, k) => (k === i ? { ...q, ...x } : q)) });
  const ajoute = () => {
    poser({ ...page, questions: [...page.questions, { niveau: "###", question: "", reponse: "" }] });
    window.setTimeout(() => liste.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus(), 0);
  };
  const deplace = (i: number, vers: number) => {
    const q = [...page.questions];
    [q[i], q[vers]] = [q[vers], q[i]];
    poser({ ...page, questions: q });
  };
  const signes = caracteres(valeur);

  return (
    <div className="qp" id={id}>
      {page.avant ? (
        <div className="champ">
          <label htmlFor={`${base}-avant`}>Avant les questions <span className="facultatif">(facultatif)</span></label>
          <textarea id={`${base}-avant`} rows={3} value={page.avant} disabled={desactive} onChange={(e) => poser({ ...page, avant: e.currentTarget.value })} />
        </div>
      ) : null}
      <ol className="qp-liste" role="list" ref={liste}>
        {page.questions.map((q, i) => {
          const liens = liensDe(q.reponse);
          return (
            <li key={i} className="qp-question">
              <div className="champ">
                <label htmlFor={`${base}-q-${i}`}>Question {i + 1}</label>
                <input id={`${base}-q-${i}`} type="text" value={q.question} maxLength={200} disabled={desactive} placeholder="Comment payer ?"
                  onChange={(e) => change(i, { question: e.currentTarget.value })} />
              </div>
              <div className="champ">
                <label htmlFor={`${base}-r-${i}`}>Votre réponse</label>
                <textarea id={`${base}-r-${i}`} rows={Math.min(8, Math.max(3, q.reponse.split("\n").length + 1))} value={q.reponse} disabled={desactive}
                  placeholder="À la livraison, en espèces." onChange={(e) => change(i, { reponse: e.currentTarget.value })} />
                {liens.length ? (
                  <span className="aide">Un lien dans ce texte : {liens.map((l) => `« ${l.texte} » mène à ${l.adresse}`).join(" ; ")}. Laissez-le entre ses crochets, la page le montre comme un lien.</span>
                ) : null}
              </div>
              <div className="qp-gestes">
                <button type="button" className="btn-icone" disabled={desactive || i === 0} aria-label={`Monter la question ${i + 1}`} title="Monter" onClick={() => deplace(i, i - 1)}><Icone nom="haut" /></button>
                <button type="button" className="btn-icone" disabled={desactive || i === page.questions.length - 1} aria-label={`Descendre la question ${i + 1}`} title="Descendre" onClick={() => deplace(i, i + 1)}><Icone nom="bas" /></button>
                <button type="button" className="btn btn-fantome btn-petit" disabled={desactive} onClick={() => poser({ ...page, questions: page.questions.filter((_, k) => k !== i) })}>
                  <Icone nom="corbeille" taille={14} /> Retirer
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn btn-second" disabled={desactive} onClick={ajoute}><Icone nom="plus" taille={15} /> Ajouter une question</button>
      <div className="pg-corps-pied">
        {erreur ? <p className="pg-erreur">{erreur}</p> : <span />}
        <span className="pg-signes" data-alerte={signes > LIMITES.corps * 0.9 ? "" : undefined}>{signes.toLocaleString("fr-FR")} / {LIMITES.corps.toLocaleString("fr-FR")} signes</span>
      </div>
    </div>
  );
}
