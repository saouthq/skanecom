import { echappe, htmlSobre } from "@/lib/page-sobre";
import { formateMontant } from "@/lib/prix";
import { t } from "@/lib/i18n";
import { cleRefus } from "@/lib/suites";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   UNE BOUTIQUE SUSPENDUE OU FERMÉE (revue de Luna, doc. 6, S3).

   La façade (src/proxy.ts) mène ici toute adresse d'une boutique qu'elle ne
   sert plus. La page ne laisse pas le client sans rien : de quoi joindre la
   boutique (le téléphone, le WhatsApp, l'e-mail que sa vitrine affichait),
   et « Suivre ma commande » — le numéro et le téléphone de la commande,
   comme /suivi, avec la même limite d'essais (public.suivre_commande).
   Suspendue : 503, elle rouvre (les moteurs attendent) ; fermée : 404.
   Jamais en cache, jamais indexée.
   ========================================================================== */

export const dynamic = "force-dynamic";

type Boutique = {
  id: string; slug: string; nom: string; statut: "suspendue" | "fermee";
  telephone: string | null; whatsapp: string | null; email: string | null; en_cours: boolean;
};

type Commande = {
  numero: string; statut: string; cree_le: string; mode_livraison: string; total_millimes: number;
  transporteur: string | null; numero_suivi: string | null; refus_origine: string | null; colis_perdu?: boolean; payee_en_ligne?: boolean;
  lignes: { produit_nom: string; variante_libelle: string | null; quantite: number }[];
};

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

async function rpc<T>(nom: string, corps: Record<string, unknown>): Promise<{ data: T | null; erreur: { message: string; hint?: string } | null }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const r = await fetch(`${url}/rest/v1/rpc/${nom}`, {
    method: "POST",
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(4000),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) return { data: null, erreur: { message: json?.message ?? "Erreur", hint: json?.hint } };
  return { data: json as T, erreur: null };
}

/** Le téléphone pour un lien tel: — les chiffres, l'indicatif tunisien quand il manque. */
const lienTel = (n: string) => {
  const chiffres = n.replace(/[^\d+]/g, "");
  return chiffres.startsWith("+") ? chiffres : chiffres.length === 8 ? `+216${chiffres}` : `+${chiffres}`;
};

function contacts(b: Boutique): string {
  const liens = [
    b.telephone ? `<a href="tel:${echappe(lienTel(b.telephone))}">Appeler le ${echappe(b.telephone)}</a>` : null,
    b.whatsapp ? `<a href="https://wa.me/${echappe(b.whatsapp.replace(/\D/g, ""))}" rel="noopener">WhatsApp</a>` : null,
    b.email ? `<a href="mailto:${echappe(b.email)}">${echappe(b.email)}</a>` : null,
  ].filter(Boolean);
  if (!liens.length) return "";
  return `<section class="bloc" aria-labelledby="joindre"><h2 id="joindre">Joindre ${echappe(b.nom)}</h2>`
    + `<p>Pour une question sur une commande :</p><div class="contacts">${liens.join("")}</div></section>`;
}

function formulaire(numero = "", telephone = "", erreur: string | null = null): string {
  return `<section class="bloc" aria-labelledby="suivre"><h2 id="suivre">Suivre ma commande</h2>`
    + `<p>Le numéro est dans le SMS ou l'e-mail de votre commande.</p>`
    + (erreur ? `<p class="erreur" role="alert">${echappe(erreur)}</p>` : "")
    + `<form method="post" action="/suivi">`
    + `<label for="numero">Numéro de la commande</label><input id="numero" name="numero" required maxlength="40" autocomplete="off" value="${echappe(numero)}">`
    + `<label for="telephone">Téléphone de la commande</label><input id="telephone" name="telephone" required maxlength="20" type="tel" inputmode="tel" autocomplete="tel" placeholder="20 123 456" value="${echappe(telephone)}">`
    + `<button type="submit">Voir où elle en est</button></form></section>`;
}

function resultat(k: Commande): string {
  const retrait = k.mode_livraison === "retrait";
  const etat = (retrait ? t.commande.statutRetrait[k.statut] : null) ?? t.commande.statut[k.statut] ?? k.statut;
  const detail = k.statut === "refusee" && !retrait
    ? (t.compte.etatRefus[cleRefus(k)] ?? "")
    : ((retrait ? t.compte.etatRetrait[k.statut] : null) ?? t.compte.etat[k.statut] ?? "");
  const suivi = t.compte.suivi(k.transporteur, k.numero_suivi);
  const lignes = k.lignes.map((l) => `<li>${l.quantite} × ${echappe(l.produit_nom)}${l.variante_libelle ? ` · ${echappe(l.variante_libelle)}` : ""}</li>`).join("");
  return `<section class="bloc" aria-labelledby="commande"><h2 id="commande">Commande ${echappe(k.numero)}</h2>`
    + `<span class="etat">${echappe(etat)}</span>`
    + (detail ? `<p>${echappe(detail)}</p>` : "")
    + (suivi ? `<p>${echappe(suivi)}</p>` : "")
    + `<p>Passée le ${echappe(JOUR.format(new Date(k.cree_le)))} · ${echappe(formateMontant(k.total_millimes))} TND</p>`
    + (lignes ? `<ul>${lignes}</ul>` : "")
    + `</section>`;
}

function rendre(b: Boutique, suite: string): Response {
  const titre = b.statut === "suspendue" ? `${b.nom} est momentanément fermée` : `${b.nom} est fermée`;
  const texte = b.statut === "suspendue"
    ? "Elle rouvre bientôt : revenez un peu plus tard."
    : b.en_cours ? "Elle ne prend plus de commandes. Celles déjà passées se suivent ici." : "Elle ne prend plus de commandes.";
  const html = htmlSobre(titre, `<h1>${echappe(titre)}</h1><p>${echappe(texte)}</p>${suite}${contacts(b)}`, b.nom);
  return new Response(html, {
    status: b.statut === "suspendue" ? 503 : 404,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow",
      ...(b.statut === "suspendue" ? { "retry-after": "3600" } : {}),
    },
  });
}

async function boutique(slug: string): Promise<Boutique | null> {
  const { data } = await rpc<Boutique | null>("boutique_non_servie", { p_slug: slug }).catch(() => ({ data: null }));
  return data;
}

const introuvable = () => new Response(htmlSobre("Boutique fermée", "<h1>Boutique fermée</h1><p>Cette boutique n'est pas ouverte en ce moment.</p>"), {
  status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
});

export async function GET(_req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const b = await boutique((await params).boutique);
  if (!b) return introuvable();
  return rendre(b, formulaire());
}

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const b = await boutique((await params).boutique);
  if (!b) return introuvable();
  const f = await req.formData().catch(() => null);
  const numero = String(f?.get("numero") ?? "").trim().slice(0, 40);
  const telephone = String(f?.get("telephone") ?? "").trim().slice(0, 20);
  if (!numero || !telephone) return rendre(b, formulaire(numero, telephone, "Le numéro de la commande et le téléphone qui l'a passée sont attendus."));
  const { data, erreur } = await rpc<Commande | null>("suivre_commande", { p_boutique_id: b.id, p_numero: numero, p_telephone: telephone })
    .catch(() => ({ data: null, erreur: { message: "Le suivi ne répond pas : réessayez dans un instant.", hint: undefined } }));
  if (erreur) {
    const message = erreur.hint === "essais" || erreur.hint === "saisie" ? erreur.message : "Le suivi ne répond pas : réessayez dans un instant.";
    return rendre(b, formulaire(numero, telephone, message));
  }
  if (!data) return rendre(b, formulaire(numero, telephone, "Aucune commande ne correspond à ce numéro et à ce téléphone."));
  return rendre(b, resultat(data) + formulaire());
}
