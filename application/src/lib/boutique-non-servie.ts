import { contactSkanEcom } from "@/lib/console/joindre";
import { phraseFermee } from "@/lib/boutique-fermee";
import { moyensDeJoindre } from "@/lib/joindre-skanecom";
import { numeroLisible } from "@/lib/legal";
import { t } from "@/lib/i18n";

/* ============================================================================
   UNE BOUTIQUE QU'ON NE SERT PLUS (public.boutique_non_servie) : ce qu'on en
   sait, et comment la joindre. Lue par la page qui remplace sa vitrine
   (app/_fermee), et par les gestes d'une page restée ouverte : une cliente
   valide son panier, la boutique vient d'être suspendue, elle lisait
   « Réessayez dans un instant » (alpha, console N126).
   Suspendue pour fraude : jamais ses numéros, c'est SkanEcom qu'on joint.
   ========================================================================== */

export type NonServie = {
  id: string; slug: string; nom: string; statut: "suspendue" | "fermee";
  telephone: string | null; whatsapp: string | null; email: string | null; en_cours: boolean; fraude: boolean; comptes: boolean;
};
export type LienJoindre = { href: string; texte: string };
/** Le refus d'un geste (commander, demander un devis du panier, laisser son e-mail…), que la page montre tel quel. */
export type RefusFermee = { ok: false; raison: "fermee"; message: string; joindre: LienJoindre[] };

export async function boutiqueNonServie(slug: string): Promise<NonServie | null> {
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/boutique_non_servie`, {
    method: "POST",
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as NonServie | null) : null;
}

/** Le téléphone pour un lien tel: — les chiffres, l'indicatif tunisien quand il manque. */
const lienTel = (n: string) => {
  const chiffres = n.replace(/[^\d+]/g, "");
  return chiffres.startsWith("+") ? chiffres : chiffres.length === 8 ? `+216${chiffres}` : `+${chiffres}`;
};

export async function joindreNonServie(b: NonServie): Promise<LienJoindre[]> {
  const x = t.fermee;
  if (b.fraude) return moyensDeJoindre(await contactSkanEcom()).map((m) => ({ href: m.href, texte: m.cle === "telephone" ? x.appeler(m.texte) : m.cle === "whatsapp" ? x.whatsapp : m.texte }));
  return [
    b.telephone ? { href: `tel:${lienTel(b.telephone)}`, texte: x.appeler(numeroLisible(b.telephone)) } : null,
    b.whatsapp ? { href: `https://wa.me/${b.whatsapp.replace(/\D/g, "")}`, texte: x.whatsapp } : null,
    b.email ? { href: `mailto:${b.email}`, texte: b.email } : null,
  ].filter((l) => l !== null);
}

export async function refusFermee(slug: string, commande: boolean): Promise<RefusFermee> {
  const b = await boutiqueNonServie(slug);
  const joindre = b ? await joindreNonServie(b) : [];
  return { ok: false, raison: "fermee", message: phraseFermee(b?.statut ?? "suspendue", b?.nom ?? null, commande, b?.fraude ? (joindre.length ? "joignable" : "muet") : null), joindre };
}
