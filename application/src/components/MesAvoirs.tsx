"use client";

import { useEffect, useState } from "react";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { formatePrix } from "@/lib/prix";
import { t } from "@/lib/i18n";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   « MES AVOIRS » (Mon compte) — ce que la boutique lui doit encore : le code
   à recopier, ce qu'il en reste, d'où il vient. Rien s'il n'en a pas
   (alpha, clients N057 : il perdait le code et ne le retrouvait nulle part).
   ========================================================================== */

type Avoir = { code: string; solde_millimes: number; fin: string | null; commande: string };

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

export function MesAvoirs({ boutiqueId }: { boutiqueId: string }) {
  const [avoirs, setAvoirs] = useState<Avoir[]>([]);
  const [copie, setCopie] = useState<string | null>(null);
  useEffect(() => {
    let actif = true;
    supabaseNavigateur().rpc("mes_avoirs", { p_boutique_id: boutiqueId }).then(({ data, error }) => {
      if (actif && !error && Array.isArray(data)) setAvoirs(data as Avoir[]);
    });
    return () => { actif = false; };
  }, [boutiqueId]);
  if (!avoirs.length) return null;
  const ta = t.compte.avoirs;
  return (
    <section className="compte-fidelite" aria-labelledby="avoirs-titre">
      <h3 id="avoirs-titre">{ta.titre(avoirs.length)}</h3>
      <ul role="list" className="compte-fidelite-bons">
        {avoirs.map((a) => (
          <li key={a.code}>
            <span>
              <b>{ta.reste(formatePrix(a.solde_millimes))}</b>
              <span className="legende">{ta.detail(a.commande, a.fin ? JOUR.format(new Date(a.fin)) : null)}</span>
            </span>
            <code>{a.code}</code>
            <button type="button" className="btn btn-second btn-petit"
                    onClick={() => { void navigator.clipboard?.writeText(a.code); setCopie(a.code); }}>
              {copie === a.code ? ta.copie : ta.copier}
            </button>
          </li>
        ))}
      </ul>
      <p className="legende">{ta.aide}</p>
    </section>
  );
}
