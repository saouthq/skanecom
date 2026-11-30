"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useSignalerErreur } from "@/components/SignalerErreur";
import { t } from "@/lib/i18n";

/* Une page de la vitrine qui casse : à ses couleurs (elle s'affiche dans le
   layout de la boutique), en français, avec deux sorties évidentes —
   réessayer, ou repartir de l'accueil. La plateforme est prévenue
   (components/SignalerErreur.ts, et le serveur l'a déjà notée). */
export default function ErreurVitrine({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useSignalerErreur(error);
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const reessayer = () => demarrer(() => { router.refresh(); reset(); });
  return (
    <main id="principal" className="enveloppe flex-1 section panne-page">
      <div className="panne-carte">
        <span className="panne-icone" aria-hidden="true">
          <svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3a9 9 0 1 0 9 9" /><path d="M21 3v6h-6" /><path d="M12 8v4.5M12 16h.01" />
          </svg>
        </span>
        <p className="etiquette"><span>{t.panne.etiquette}</span></p>
        <h1 className="panne-titre">{t.panne.titre}</h1>
        <p className="chapo">{t.panne.texte}</p>
        <div className="panne-actions">
          <button type="button" className="btn btn-primaire" onClick={reessayer} disabled={enCours} aria-busy={enCours || undefined}>
            {enCours ? t.panne.enCours : t.panne.reessayer}
          </button>
          <Link className="btn btn-second" href="/">{t.commun.accueil}</Link>
        </div>
        <p className="legende panne-aide">
          {t.panne.persiste} <Link className="lien-souligne" href="/contact">{t.panne.ecrire}</Link>
          {error.digest ? <span className="panne-ref"> · {t.panne.reference(error.digest)}</span> : null}
        </p>
      </div>
    </main>
  );
}
