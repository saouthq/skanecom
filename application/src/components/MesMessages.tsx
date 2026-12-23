"use client";

import { useEffect, useState } from "react";
import { ReponseBoutique } from "./SuitesCommande";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { jourDit } from "@/lib/suites";
import { t } from "@/lib/i18n";

/* ============================================================================
   VOS MESSAGES — ce qu'il a écrit par la page Contact, et la réponse de la
   boutique, qui ne se relisaient nulle part (bêta, Hajer H034). Rien n'y
   paraît tant qu'il n'a pas écrit. public.mes_messages ne rend que ceux
   laissés avec l'adresse ou le numéro que son compte a prouvé.
   ========================================================================== */

type Message = {
  numero: string; le: string; sujet: string | null; produit: string | null; message: string;
  traitee: boolean; reponses: { le: string; texte: string }[];
};

export function MesMessages({ boutiqueId, boutique }: { boutiqueId: string; boutique: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  useEffect(() => {
    let actif = true;
    supabaseNavigateur().rpc("mes_messages", { p_boutique_id: boutiqueId }).then(({ data, error }) => {
      if (actif && !error) setMessages((data as Message[] | null) ?? []);
    });
    return () => { actif = false; };
  }, [boutiqueId]);

  const x = t.compte.messages;
  if (messages.length === 0) return null;
  return (
    <section className="sav-mes messages-mes" id="mes-messages" aria-labelledby="mes-messages-titre">
      <h2 id="mes-messages-titre">{x.titre}</h2>
      <ul role="list">
        {messages.map((m) => (
          <li key={m.numero}>
            <details open={messages.length === 1 || undefined}>
              <summary>
                <span className="sav-mes-texte">
                  <b>{m.sujet ?? m.produit ?? m.message.split("\n")[0]}</b>
                  <span className="legende">{x.du(m.numero, jourDit(m.le))}</span>
                </span>
                <span className="sav-mes-statut">{m.reponses.length ? x.repondu : m.traitee ? x.traite : x.attend}</span>
              </summary>
              <p className="compte-mot">« {m.message} »</p>
              {m.reponses.map((r, i) => <ReponseBoutique key={i} texte={r.texte} le={r.le} boutique={boutique} />)}
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
