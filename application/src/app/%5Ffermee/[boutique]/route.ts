import { numeroLisible } from "@/lib/legal";
import { echappe, htmlSobre } from "@/lib/page-sobre";
import { contactSkanEcom } from "@/lib/console/joindre";
import { moyensDeJoindre } from "@/lib/joindre-skanecom";
import { t } from "@/lib/i18n";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   UNE BOUTIQUE SUSPENDUE OU FERMÉE (revue de Luna, doc. 6, S3 ; alpha, clients
   N070, console N106).

   La façade (src/proxy.ts) mène ici ce qui, dans une boutique qu'elle ne sert
   plus, n'est pas une page de ses clients : l'accueil, un rayon, un produit.
   La page dit ce qui se passe, mène au suivi et au compte, qui restent servis
   (lib/boutique-fermee.ts), et donne de quoi joindre la boutique ; suspendue
   pour fraude, c'est SkanEcom qu'on joint.
   Suspendue : 503, elle rouvre (les moteurs attendent) ; fermée : 404.
   Jamais en cache, jamais indexée.
   ========================================================================== */

export const dynamic = "force-dynamic";

type Boutique = {
  id: string; slug: string; nom: string; statut: "suspendue" | "fermee";
  telephone: string | null; whatsapp: string | null; email: string | null; en_cours: boolean; fraude: boolean; comptes: boolean;
};

async function boutique(slug: string): Promise<Boutique | null> {
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/boutique_non_servie`, {
    method: "POST",
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as Boutique | null) : null;
}

/** Le téléphone pour un lien tel: — les chiffres, l'indicatif tunisien quand il manque. */
const lienTel = (n: string) => {
  const chiffres = n.replace(/[^\d+]/g, "");
  return chiffres.startsWith("+") ? chiffres : chiffres.length === 8 ? `+216${chiffres}` : `+${chiffres}`;
};

const x = t.fermee;

function bloc(titre: string, liens: { href: string; texte: string }[], sinon: string): string {
  return `<section class="bloc" aria-labelledby="joindre"><h2 id="joindre">${echappe(titre)}</h2>`
    + (liens.length ? `<div class="contacts">${liens.map((l) => `<a href="${echappe(l.href)}" rel="noopener">${echappe(l.texte)}</a>`).join("")}</div>` : `<p>${echappe(sinon)}</p>`)
    + `</section>`;
}

async function contacts(b: Boutique): Promise<string> {
  if (b.fraude) {
    const liens = moyensDeJoindre(await contactSkanEcom()).map((m) => ({ href: m.href, texte: m.cle === "telephone" ? x.appeler(m.texte) : m.cle === "whatsapp" ? x.whatsapp : m.texte }));
    return bloc(x.joindreSkanecom, liens, x.sansContactFraude);
  }
  return bloc(x.joindre(b.nom), [
    b.telephone ? { href: `tel:${lienTel(b.telephone)}`, texte: x.appeler(numeroLisible(b.telephone)) } : null,
    b.whatsapp ? { href: `https://wa.me/${b.whatsapp.replace(/\D/g, "")}`, texte: x.whatsapp } : null,
    b.email ? { href: `mailto:${b.email}`, texte: b.email } : null,
  ].filter((l) => l !== null), x.sansContact);
}

const introuvable = () => new Response(htmlSobre("Boutique fermée", "<h1>Boutique fermée</h1><p>Cette boutique n'est pas ouverte en ce moment.</p>"), {
  status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
});

export async function GET(_req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const b = await boutique((await params).boutique);
  if (!b) return introuvable();
  const titre = typographie(x.titre[b.statut](b.nom));
  const html = htmlSobre(titre, `<h1>${echappe(titre)}</h1><p>${echappe(x.achat[b.statut])} ${echappe(x.reste)}</p>`
    + (b.fraude ? `<p>${echappe(x.fraude)}</p>` : "")
    + `<nav class="contacts" aria-label="${echappe(x.navigation)}"><a class="plein" href="/suivi">${echappe(x.suivre)}</a>`
    + (b.comptes ? `<a href="/compte#commandes">${echappe(x.compte)}</a>` : "") + `</nav>`
    + await contacts(b), b.nom);
  return new Response(html, {
    status: b.statut === "suspendue" ? 503 : 404,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow",
      ...(b.statut === "suspendue" ? { "retry-after": "3600" } : {}),
    },
  });
}
