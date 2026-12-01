import { Icone } from "@/components/console/Icone";

/* ============================================================================
   LA VITESSE RÉELLE DES PAGES (migration …_referencement_vitesse) — ce que
   les navigateurs des visiteurs ont mesuré, pas un essai de laboratoire : la
   valeur que 75 % des pages vues ne dépassent pas, celle que Google retient
   pour classer (« Core Web Vitals »). Trois mesures, chacune avec ses deux
   seuils publics : rapide, à améliorer, lente.
   ========================================================================== */

type Mesure = { n: number; p75: number | null };
export type Vitesse = {
  jours: number;
  appareils: Record<"telephone" | "ordinateur", { lcp: Mesure; inp: Mesure; cls: Mesure }>;
  genres: Record<"accueil" | "rayon" | "fiche", Mesure>;
};

/** Assez de pages vues pour qu'un chiffre veuille dire quelque chose. */
const MINIMUM = 20;
const SEUILS = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25] } as const;
const NOMS = {
  lcp: { titre: "Affichage", aide: "Le temps que met le contenu principal à paraître." },
  inp: { titre: "Réaction", aide: "Le temps que met la page à répondre à un toucher." },
  cls: { titre: "Stabilité", aide: "Ce qui bouge sous le doigt pendant le chargement (0 : rien)." },
} as const;

const DECIMAL = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const CENTIEME = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function lisible(cle: keyof typeof SEUILS, v: number): string {
  if (cle === "cls") return CENTIEME.format(v);
  return v >= 1000 ? `${DECIMAL.format(v / 1000)} s` : `${Math.round(v)} ms`;
}

function verdict(cle: keyof typeof SEUILS, v: number): { nom: string; ton: string } {
  const [bon, moyen] = SEUILS[cle];
  return v <= bon ? { nom: "Rapide", ton: "ui-etat-vert" } : v <= moyen ? { nom: "À améliorer", ton: "ui-etat-ambre" } : { nom: "Lente", ton: "ui-etat-rouge" };
}

export function VitessePages({ vitesse }: { vitesse: Vitesse | null }) {
  if (!vitesse) return null;
  const tel = vitesse.appareils.telephone;
  const ordi = vitesse.appareils.ordinateur;
  const mesurees = Math.max(tel.lcp.n, tel.inp.n, tel.cls.n);
  const assez = (m: Mesure) => m.n >= MINIMUM && m.p75 !== null;
  const genres = (["accueil", "rayon", "fiche"] as const).filter((g) => assez(vitesse.genres[g]));
  const nomGenre = { accueil: "l'accueil", rayon: "les rayons", fiche: "les fiches" } as const;

  return (
    <section className="carte" aria-labelledby="vi-vitesse">
      <div className="carte-tete">
        <div>
          <h2 id="vi-vitesse" className="carte-titre-icone"><Icone nom="jauge" /> La vitesse de vos pages</h2>
          <p>Mesurée sur les téléphones de vos visiteurs, ces {vitesse.jours} derniers jours — pas en laboratoire. Google en tient compte pour classer une page, et un visiteur qui attend s&apos;en va.</p>
        </div>
      </div>
      {mesurees < MINIMUM ? (
        <p className="carte-corps aide">
          Pas encore assez de visites mesurées sur téléphone ({mesurees} sur {MINIMUM} au moins) : les chiffres viendront avec les premières visites.
        </p>
      ) : (
        <div className="carte-corps pile">
          <ul className="vi-vitesse" role="list">
            {(["lcp", "inp", "cls"] as const).map((cle) => {
              const m = tel[cle];
              const v = assez(m) ? verdict(cle, m.p75!) : null;
              return (
                <li key={cle}>
                  <span className="vi-vitesse-tete">
                    <b>{NOMS[cle].titre}</b>
                    {v ? <span className={`ui-etat ui-etat-point ${v.ton}`}>{v.nom}</span> : null}
                  </span>
                  <span className="vi-vitesse-valeur">{assez(m) ? lisible(cle, m.p75!) : "—"}</span>
                  <span className="aide">{NOMS[cle].aide}{assez(m) ? "" : " Pas encore assez de mesures."}</span>
                </li>
              );
            })}
          </ul>
          <p className="aide">
            Trois pages vues sur quatre font mieux que ces chiffres.
            {genres.length > 1 ? <> Affichage, par genre de page : {genres.map((g, i) => (
              <span key={g}>{i > 0 ? ", " : ""}{nomGenre[g]} {lisible("lcp", vitesse.genres[g].p75!)}</span>
            ))}.</> : null}
            {assez(ordi.lcp) ? <> Sur ordinateur : affichage {lisible("lcp", ordi.lcp.p75!)}.</> : null}
            {" "}Repères de Google : affichage sous 2,5 s, réaction sous 200 ms, stabilité sous 0,10.
          </p>
        </div>
      )}
    </section>
  );
}
