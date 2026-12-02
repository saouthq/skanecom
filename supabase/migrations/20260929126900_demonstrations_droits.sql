-- =====================================================================
-- SkanEcom — La fonction du déclencheur des démonstrations (126800) n'est
-- appelable par personne : seul le déclencheur la lance.
-- =====================================================================
revoke execute on function private.boutique_demonstration_rattache() from public, anon, authenticated;
