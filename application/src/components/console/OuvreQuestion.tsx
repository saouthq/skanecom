"use client";

/* ============================================================================
   LE BOUTON QUI POSE LA QUESTION AVANT D'ENVOYER (un prix, un écart qui
   surprend). La touche Entrée, dans une case, presse le premier bouton d'envoi
   du formulaire, même au fond d'une boîte fermée : « Oui, enregistrer »
   partait sans que personne ait vu la question. Celui-ci est donc un bouton
   d'envoi, placé avant la boîte : cliqué ou pressé par Entrée, il l'ouvre.
   ========================================================================== */
export function OuvreQuestion({ id, children }: { /** La boîte à ouvrir. */ id: string; children: React.ReactNode }) {
  return (
    <button type="submit" className="btn btn-primaire" aria-haspopup="dialog" aria-controls={id} onClick={(e) => {
      const boite = document.getElementById(id);
      // Un navigateur sans boîte de ce genre : on envoie, plutôt qu'un bouton mort.
      if (typeof boite?.showPopover !== "function") return;
      e.preventDefault();
      if (!boite.matches(":popover-open")) boite.showPopover();
    }}>{children}</button>
  );
}
