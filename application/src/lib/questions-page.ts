/* ============================================================================
   UNE PAGE DE QUESTIONS, EN QUESTIONS ET EN RÉPONSES — le texte gardé reste
   celui des pages (« ### Comment payer ? », puis la réponse), mais personne
   n'a à voir ces signes : l'éditeur montre une question, sa réponse, la
   suivante. Une commerçante de l'alpha (23/12) avait peur « d'effacer un
   signe et de tout casser ». Aucune dépendance : le navigateur et les tests.
   ========================================================================== */

export type Question = { niveau: "##" | "###"; question: string; reponse: string };
export type PageEnQuestions = { avant: string; questions: Question[] };

/** Le texte d'une page, découpé à ses intertitres ; ce qui précède la première question est rendu à part. */
export function questionsDe(corps: string): PageEnQuestions {
  const avant: string[] = [];
  const questions: Question[] = [];
  for (const ligne of corps.replace(/\r\n?/g, "\n").split("\n")) {
    const titre = /^(#{2,3})(?:\s+(.*))?$/.exec(ligne);
    if (titre) questions.push({ niveau: titre[1] as Question["niveau"], question: (titre[2] ?? "").trim(), reponse: "" });
    else if (questions.length) questions[questions.length - 1].reponse += `${ligne}\n`;
    else avant.push(ligne);
  }
  return { avant: avant.join("\n").trim(), questions: questions.map((q) => ({ ...q, reponse: q.reponse.trim() })) };
}

/** Et retour. Une question tapée sur plusieurs lignes n'en fait qu'une ; ni question ni réponse encore : rien à garder. */
export function corpsDeQuestions({ avant, questions }: PageEnQuestions): string {
  const blocs = questions.filter((q) => q.question.trim() || q.reponse.trim()).map((q) => `${q.niveau} ${q.question.replace(/\s*\n\s*/g, " ")}\n${q.reponse}`.trimEnd());
  return [avant.trim(), ...blocs].filter(Boolean).join("\n\n");
}

/** Les liens d'un texte (« [Suivre ma commande](/suivi) ») : ce qui s'affiche, et où cela mène. */
export function liensDe(texte: string): { texte: string; adresse: string }[] {
  return [...texte.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)].map((m) => ({ texte: m[1], adresse: m[2] }));
}
