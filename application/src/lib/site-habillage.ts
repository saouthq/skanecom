import { jeuDePhoto, urlFichier } from "@/lib/photos";
import { pilePolice, themeDeLaBoutique, type Police } from "@/lib/theme";
import { typographie } from "@/lib/typographie";
import { adresseHote } from "@/lib/site-hote";
import type { DemoSite } from "@/lib/site";

/* ============================================================================
   LE SITE DE SKANECOM S'HABILLE — chaque démonstration prête à l'ouverture de
   la page ses photos d'accueil et la lettre de ses titres. Qui choisit
   « Valises et sacs de voyage » voit la page changer de tenue : la même,
   une autre boutique (components/site/Habillage.tsx).

   Tout vient du thème de la démonstration, revérifié ici comme pour sa
   vitrine (lib/theme.ts).
   ========================================================================== */

export type PhotoSite = { src: string; jeu?: string; alt: string };
export type Habit = {
  slug: string;
  nom: string;
  /** Ce qu'elle vend, pour le choix du métier : « Prêt-à-porter ». */
  metier: string;
  url: string;
  hote: string;
  /** Ce que Google lit d'elle : son titre et son résumé. */
  titre: string;
  resume: string;
  photos: PhotoSite[];
  /** La première photo, cadrée en hauteur (téléphone). */
  portrait: PhotoSite | null;
  /** La lettre de ses titres, en variables CSS (--h-…). */
  variables: Record<string, string>;
};

/* La graisse où chaque police fait un beau grand titre. */
const GRAISSES: Partial<Record<Police, number>> = {
  "instrument-serif": 400, "young-serif": 400, "bodoni-moda": 500, fraunces: 480, manrope: 600, archivo: 600,
};

/** « Maison Selma — prêt-à-porter, paiement à la livraison » : « Prêt-à-porter » ; sans la ville ni la manière
 *  (« architecture d'intérieur à Tunis », « maison et décoration faites main »). Sans ce titre, le nom de la boutique. */
export function metierDe(titre: string | undefined, nom: string): string {
  const m = /\s[—–-]\s+([^,|]+)/.exec(titre ?? "");
  const quoi = m?.[1].replace(/\s+(à \p{Lu}|en Tunisie|faite?s?\s).*$/u, "").trim();
  return quoi ? quoi.charAt(0).toUpperCase() + quoi.slice(1) : nom;
}

const photo = (chemin: unknown, alt: unknown): PhotoSite | null => {
  if (typeof chemin !== "string" || !/^[a-z0-9][a-z0-9/_.-]*$/.test(chemin) || chemin.includes("..")) return null;
  const src = urlFichier(chemin);
  return { src, jeu: jeuDePhoto(src), alt: typeof alt === "string" ? alt : "" };
};

/** La tenue d'une démonstration : tout ce que la page prend d'elle. */
export function habitDe(d: DemoSite): Habit {
  const brut = (d.apparence && typeof d.apparence === "object" ? d.apparence : {}) as Record<string, unknown>;
  const theme = themeDeLaBoutique({ ...brut, code: brut.code ?? d.structure });
  const titres = theme.polices.titres;
  const photos = (Array.isArray(brut.photos) ? brut.photos : []) as { chemin?: unknown; portrait?: unknown; alt?: unknown }[];
  const premiere = photos[0];
  const titre = theme.textes.seo_titre_fr || d.nom;
  return {
    slug: d.slug,
    nom: d.nom,
    metier: typographie(metierDe(theme.textes.seo_titre_fr, d.nom)),
    url: adresseHote(d.hote),
    hote: d.hote,
    titre: typographie(titre),
    resume: typographie(theme.textes.resume_fr ?? ""),
    photos: photos.map((p) => photo(p.chemin, p.alt)).filter((p): p is PhotoSite => p !== null),
    portrait: premiere ? photo(premiere.portrait ?? premiere.chemin, premiere.alt) : null,
    variables: {
      "--h-titres": pilePolice(titres),
      "--h-graisse": String(GRAISSES[titres] ?? 600),
      "--h-axes": titres === "bodoni-moda" ? '"opsz" 20' : "normal",
    },
  };
}

/** L'ordre où la page présente les démonstrations : celles qui ont une photo d'ouverture d'abord, les
 *  modèles tous différents avant les jumeaux ; la première est la tenue de la page à l'arrivée. */
const ACCUEIL = ["immersif", "monoproduit", "editorial", "bento", "studio", "commerce", "technique"];
export function ordreDesDemos(demos: DemoSite[]): DemoSite[] {
  const rang = (d: DemoSite) => { const i = ACCUEIL.indexOf(d.structure ?? ""); return i < 0 ? ACCUEIL.length : i; };
  return demos.map((d, i) => ({ d, i, jumeau: demos.findIndex((x) => x.structure === d.structure) !== i }))
    .sort((a, b) => Number(a.jumeau) - Number(b.jumeau) || rang(a.d) - rang(b.d) || a.i - b.i)
    .map((x) => x.d);
}
