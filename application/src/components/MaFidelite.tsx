"use client";

import { useEffect, useState } from "react";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { formatePrix } from "@/lib/prix";
import { t } from "@/lib/i18n";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   « MA FIDÉLITÉ » (Mon compte, réglage fidelite.actif) — ce qui manque pour
   le prochain bon, et les bons déjà gagnés : leur code à recopier au moment
   de commander. Rien ne s'affiche si la boutique n'a pas de fidélité.
   ========================================================================== */

type Fidelite = {
  actif: boolean; palier?: number; remise?: number; cumul?: number; reste?: number;
  bons?: { code: string; remise: number; fin: string | null; utilise: boolean; expire: boolean }[];
};

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export function MaFidelite({ boutiqueId }: { boutiqueId: string }) {
  const [f, setF] = useState<Fidelite | null>(null);
  const [copie, setCopie] = useState<string | null>(null);
  useEffect(() => {
    let actif = true;
    supabaseNavigateur().rpc("ma_fidelite", { p_boutique_id: boutiqueId }).then(({ data, error }) => {
      if (actif && !error) setF(data as Fidelite | null);
    });
    return () => { actif = false; };
  }, [boutiqueId]);
  if (!f?.actif || !f.palier) return null;
  const tf = t.compte.fidelite;
  const fait = Math.round((((f.cumul ?? 0) % f.palier) / f.palier) * 100);
  return (
    <section className="compte-fidelite" aria-labelledby="fidelite-titre">
      <h3 id="fidelite-titre">{tf.titre}</h3>
      <p>{tf.prochain(formatePrix(f.reste ?? f.palier), f.remise ?? 0)}</p>
      <div className="compte-fidelite-jauge" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fait} aria-label={tf.titre}>
        <span style={{ inlineSize: `${fait}%` }} />
      </div>
      <p className="legende">{tf.cumul(formatePrix(f.cumul ?? 0))}</p>
      {f.bons?.length ? (
        <>
          <h4>{tf.bons}</h4>
          <ul role="list" className="compte-fidelite-bons">
            {f.bons.map((b) => (
              <li key={b.code} data-etat={b.utilise ? "utilise" : b.expire ? "expire" : undefined}>
                <span>
                  <b>{tf.bon(b.remise)}</b>
                  <span className="legende">{b.utilise ? tf.utilise : b.expire ? tf.expire : b.fin ? tf.jusquau(JOUR.format(new Date(b.fin))) : ""}</span>
                </span>
                <code>{b.code}</code>
                {!b.utilise && !b.expire ? (
                  <button type="button" className="btn btn-second btn-petit"
                          onClick={() => { void navigator.clipboard?.writeText(b.code); setCopie(b.code); }}>
                    {copie === b.code ? tf.copie : tf.copier}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="legende">{tf.aide}</p>
        </>
      ) : null}
    </section>
  );
}
