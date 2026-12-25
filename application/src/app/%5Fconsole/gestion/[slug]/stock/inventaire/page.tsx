import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { SaisieInventaire } from "@/components/console/SaisieInventaire";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { enNombre } from "@/lib/gestion/mots";
import type { LigneInventaire } from "@/lib/gestion/stock";
import { NavStock } from "@/components/console/NavStock";
import { lieuxActifs, lieuxDe } from "@/lib/gestion/stock";
import { REGLER, lieuxDuMembre } from "@/lib/gestion/roles";
import { nomsEquipe } from "@/lib/gestion/noms";
import { faitDe } from "@/lib/gestion/inventaire";

export const metadata: Metadata = { title: "Inventaire" };

/* ============================================================================
   FAIRE UN INVENTAIRE — rayon par rayon (on compte une étagère à la fois),
   comme un tableur : le stock en base, ce qu'on a compté, l'écart. Un rayon
   choisi d'abord ; « Tout » pour un petit catalogue. Propriétaire,
   administrateur, préparation ; la base revérifie (gestion_inventaire).
   ========================================================================== */
export default async function Inventaire({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ rayon?: string; lieu?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const stock = `/gestion/${slug}/stock`;
  if (!PEUT_STOCKER.includes(boutique.role)) redirect(`${stock}?reserve=inventaire`);
  const sb = await clientSession();
  const { data: categories } = await sb.from("categories").select("id, nom_fr, nom_ar, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position");
  const rayons = ((categories ?? []) as { id: string; nom_fr: string | null; nom_ar: string | null; parent_id: string | null }[]);
  const racines = rayons.filter((r) => !r.parent_id);
  const choisi = messages.rayon === "tout" ? "tout" : rayons.find((r) => r.id === messages.rayon) ?? null;
  // Plusieurs lieux de stock : on compte un lieu à la fois (celui qui sert les commandes, d'abord).
  const lieux = lieuxDuMembre(boutique, await lieuxDe(sb, boutique.boutique_id));
  const lieu = lieux.find((l) => l.id === messages.lieu) ?? lieux.find((l) => l.sert_les_commandes) ?? lieux[0] ?? null;
  const avecLieu = (rayon: string) => `?${new URLSearchParams({ rayon, ...(lieu ? { lieu: lieu.id } : {}) })}`;
  let lignes: LigneInventaire[] = [];
  // Demandé avant la liste : un comptage enregistré entre les deux fera relire la page, pas l'inverse.
  const { data: dernier } = choisi ? await sb.rpc("gestion_dernier_comptage", { p_boutique_id: boutique.boutique_id, p_lieu_id: lieu?.id ?? null }) : { data: null };
  if (choisi) {
    const { data, error } = lieu
      ? await sb.rpc("gestion_inventaire_liste_lieu", { p_boutique_id: boutique.boutique_id, p_lieu_id: lieu.id, p_rayon: choisi === "tout" ? null : choisi.id })
      : await sb.rpc("gestion_inventaire_liste", { p_boutique_id: boutique.boutique_id, p_rayon: choisi === "tout" ? null : choisi.id });
    if (error) throw new Error(`Inventaire illisible : ${error.message}`);
    lignes = (data ?? []) as LigneInventaire[];
  }
  const { data: lusCodes } = choisi ? await sb.rpc("gestion_codes_barres", { p_boutique_id: boutique.boutique_id }) : { data: null };
  const [nomDe, maintenant] = [await nomsEquipe(boutique.boutique_id), new Date()];
  const nomRayon = choisi === "tout" ? "tout le catalogue" : choisi ? (choisi.nom_fr ?? choisi.nom_ar ?? "ce rayon") : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={stock}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre="Faire un inventaire"
        description="Comptez rayon par rayon : tapez ce qu'il y a vraiment sur l'étagère. Les écarts passent au journal du stock, et chaque compte est gardé, même juste."
        actions={REGLER.includes(boutique.role) ? (
          <Link className="btn btn-second" href={`/gestion/${slug}/encaissements/inventaire${lieu ? `?lieu=${lieu.id}` : ""}`}><Icone nom="fichier" taille={16} /> Feuille d&apos;inventaire</Link>
        ) : undefined}
      />
      <div className="pile">
        <NavStock slug={slug} actif="inventaire" lieux={await lieuxActifs(sb, boutique.boutique_id)} plusieurs={boutique.plusieurs_lieux} />
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {lieux.length > 1 ? (
          <nav className="es-etats" aria-label="Le lieu à compter">
            {lieux.map((l) => (
              <Link key={l.id} className="es-etat" aria-current={l.id === lieu?.id ? "true" : undefined}
                    href={`?${new URLSearchParams({ ...(messages.rayon ? { rayon: messages.rayon } : {}), lieu: l.id })}`}>{l.nom}</Link>
            ))}
          </nav>
        ) : null}
        <nav className="inv-rayons" aria-label="Le rayon à compter">
          {racines.map((r) => {
            const sous = rayons.filter((s) => s.parent_id === r.id);
            return (
              <div key={r.id} className="inv-rayon">
                <Link href={avecLieu(r.id)} aria-current={choisi !== "tout" && choisi?.id === r.id ? "page" : undefined}>{r.nom_fr ?? r.nom_ar}</Link>
                {sous.map((s) => (
                  <Link key={s.id} className="inv-sous" href={avecLieu(s.id)} aria-current={choisi !== "tout" && choisi?.id === s.id ? "page" : undefined}>{s.nom_fr ?? s.nom_ar}</Link>
                ))}
              </div>
            );
          })}
          <Link className="inv-tout" href={avecLieu("tout")} aria-current={choisi === "tout" ? "page" : undefined}>Tout le catalogue</Link>
        </nav>
        {!choisi ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="coche" taille={20} /></span>
            <strong>Choisissez le rayon à compter</strong>
            <p>Une étagère à la fois : la liste se limite à ses produits, dans l&apos;ordre alphabétique.</p>
          </div>
        ) : lignes.length === 0 ? (
          <p className="discret">Aucun produit dans {nomRayon}.</p>
        ) : (
          <>
            <p className="discret">{enNombre(lignes.length)} version{lignes.length > 1 ? "s" : ""} dans {nomRayon}{(lieux.length > 1 || boutique.lieu_id) && lieu ? <>, à compter dans <b>{lieu.nom}</b></> : null}.</p>
            <SaisieInventaire
              key={`${typeof choisi === "string" ? choisi : choisi.id}-${lieu?.id ?? ""}`}
              boutique={boutique.boutique_id} lieu={lieu?.id ?? null} reponse={messages.ok ? "ok" : messages.erreur ? "erreur" : null}
              codes={(lusCodes ?? {}) as Record<string, string>}
              action={`${stock}/action?rayon=${typeof choisi === "string" ? choisi : choisi.id}${lieu ? `&lieu=${lieu.id}` : ""}`}
              fiches={`/gestion/${slug}/produits`}
              dernier={(dernier ?? null) as string | null} veille={`${stock}/inventaire/dernier${lieu ? `?lieu=${lieu.id}` : ""}`}
              // (le strict nécessaire : à 3 000 articles, chaque champ de plus se paie à l'ouverture)
              lignes={lignes.map((l) => ({ variante_id: l.variante_id, produit_id: l.produit_id, nom: l.nom, libelle: l.libelle, sku: l.sku, stock: l.stock, photo: l.photo, reserve: l.reserve || undefined, hors_vente: l.hors_vente || undefined, fait: faitDe(l, nomDe, maintenant) }))}
            />
          </>
        )}
      </div>
    </>
  );
}
