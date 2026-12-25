/* ============================================================================
   LA PAGE SOBRE — ce que la façade répond quand elle ne sert pas une
   vitrine : adresse inconnue, boutique bientôt ouverte, fermée. L'allure de
   la page de maintenance (lib/maintenance.ts) : centrée, l'initiale de la
   boutique quand on la connaît, le mode sombre suivi. Le corps est du HTML
   déjà échappé (echappe) : rien du visiteur n'y entre tel quel.
   ========================================================================== */

export const echappe = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function htmlSobre(titre: string, corps: string, nom: string | null = null): string {
  const initiale = nom ? `<span class="initiale" aria-hidden="true">${echappe(nom.trim().charAt(0).toUpperCase())}</span>` : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${echappe(titre)}</title><style>
:root{color-scheme:light dark;--fond:#f7f6f3;--encre:#1b1f24;--doux:#5d6470;--trait:#e4e1da;--carte:#fff;--accent:#1b1f24;--sur-accent:#fff;--erreur:#a3261c}
@media (prefers-color-scheme:dark){:root{--fond:#121416;--encre:#f1efe9;--doux:#a5abb4;--trait:#2a2e33;--carte:#1a1d20;--accent:#f1efe9;--sur-accent:#121416;--erreur:#ff8a7d}}
*{box-sizing:border-box}html,body{min-height:100%}body{margin:0;display:grid;place-items:center;padding:2rem 1rem;background:var(--fond);color:var(--encre);font:17px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:30rem;text-align:center}
.initiale{display:inline-grid;place-items:center;width:3.25rem;height:3.25rem;border-radius:999px;border:1px solid var(--trait);font-weight:600;font-size:1.25rem;margin-bottom:1.5rem}
h1{margin:0;font-size:clamp(1.5rem,5vw,2rem);font-weight:600;letter-spacing:-.02em;line-height:1.2;text-wrap:balance}
h2{margin:0 0 .75rem;font-size:1.05rem;font-weight:600}
p{margin:.875rem 0 0;color:var(--doux);text-wrap:pretty}
a{color:inherit;text-underline-offset:3px}
.bloc{margin-top:2rem;padding:1.25rem;border:1px solid var(--trait);border-radius:14px;background:var(--carte);text-align:start}
.bloc p:first-of-type{margin-top:0}
.contacts{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem}
.contacts a{display:inline-flex;align-items:center;min-height:44px;padding:0 1rem;border:1px solid var(--trait);border-radius:999px;text-decoration:none;font-weight:500}
nav.contacts{justify-content:center;margin-top:1.5rem}.contacts a.plein{background:var(--accent);border-color:var(--accent);color:var(--sur-accent)}
label{display:block;margin-top:.875rem;font-size:.9rem;font-weight:500}
input{display:block;width:100%;margin-top:.35rem;min-height:46px;padding:0 .875rem;border:1px solid var(--trait);border-radius:10px;background:var(--fond);color:var(--encre);font:inherit}
input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--encre);outline-offset:2px}
button{margin-top:1.1rem;width:100%;min-height:48px;border:0;border-radius:999px;background:var(--accent);color:var(--sur-accent);font:inherit;font-weight:600;cursor:pointer}
.erreur{color:var(--erreur)}
.etat{display:inline-block;margin-top:.25rem;padding:.15rem .65rem;border-radius:999px;border:1px solid var(--trait);font-size:.9rem;font-weight:600;color:var(--encre)}
ul{margin:.75rem 0 0;padding:0;list-style:none}li{padding:.4rem 0;border-top:1px solid var(--trait);color:var(--doux)}li:first-child{border-top:0}
</style></head><body><main>${initiale}${corps}</main></body></html>`;
}
