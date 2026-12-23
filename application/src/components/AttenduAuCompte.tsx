"use client";

import { useEffect, useState } from "react";
import { Prix } from "./Prix";
import { dateFr } from "@/lib/dates";
import { finProche } from "@/lib/devis-lien";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { t } from "@/lib/i18n";

/* ============================================================================
   EN CE MOMENT — en tête du tableau de bord du client : ses devis prêts, qui
   attendent sa réponse (et quand ils expirent), et ses demandes de service
   après-vente encore ouvertes. Il fallait ouvrir « Mes commandes » pour les
   voir, et le devis expirait (alpha, clients N060). Rien à dire : rien.
   ========================================================================== */

type DevisPret = { numero: string; statut: string; valide_jusqu_au: string | null; total_millimes: number | null };
type DemandeSav = { numero: string; statut: string; produit_nom: string; commande: string };

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export function AttenduAuCompte({ boutiqueId, devis, demandes }: { boutiqueId: string; devis: boolean; demandes: DemandeSav[] }) {
  const [prets, setPrets] = useState<DevisPret[]>([]);
  useEffect(() => {
    if (!devis) return;
    let actif = true;
    supabaseNavigateur().rpc("mes_devis", { p_boutique_id: boutiqueId }).then(({ data, error }) => {
      if (actif && !error) setPrets(((data as DevisPret[] | null) ?? []).filter((d) => d.statut === "envoye"));
    });
    return () => { actif = false; };
  }, [devis, boutiqueId]);

  const ouvertes = demandes.filter((d) => d.statut === "nouvelle" || d.statut === "en_cours");
  if (prets.length + ouvertes.length === 0) return null;
  const e = t.compte.espace;
  return (
    <section className="compte-bloc compte-attendu" aria-labelledby="bloc-attendu">
      <h3 id="bloc-attendu">{e.attendu}</h3>
      <ul role="list">
        {prets.map((d) => {
          const fin = finProche(d.valide_jusqu_au);
          return (
            <li key={d.numero}>
              <a href="#mes-devis">
                <b>{e.devisPret(d.numero)}</b>
                <span className="legende">
                  {d.total_millimes !== null ? <><Prix millimes={d.total_millimes} /> · </> : null}
                  {fin ? <span className="compte-attendu-fin">{t.devis.expire(fin)}</span>
                    : d.valide_jusqu_au ? t.devis.valableJusquau(JOUR.format(new Date(`${d.valide_jusqu_au.slice(0, 10)}T12:00:00`))) : null}
                </span>
              </a>
            </li>
          );
        })}
        {ouvertes.map((d) => (
          <li key={d.numero}>
            <a href="#mes-sav">
              <b>{e.savEnCours(d.produit_nom)}</b>
              <span className="legende">{d.numero} · {t.sav.statut[d.statut]}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
