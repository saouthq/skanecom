-- =====================================================================
-- « DÈS 7 H », « APPELEZ-MOI À 17 H » (alpha, Nadia N111, la relecture).
--
-- « Après 5 h » se lit 17 h : personne ne se fait appeler à l'aube. Mais
-- « appelez dès 7 h, je pars tôt » se lisait 19 h : le client passait en
-- dernier toute la journée. « Dès », « à partir de » et « pas avant » 7 h
-- restent le matin.
--
-- Et l'heure ne se lisait qu'avec « après ». « Appelez-moi à 17 h », « vers
-- 18 h », « entre 17 h et 19 h » : pareil, quand l'heure suit tout de suite
-- « appelez ». Une heure plus loin dans la phrase (« jusqu'à 17 h », « je finis
-- à 17 h ») parle d'autre chose.
-- =====================================================================

create or replace function private.pas_avant_heure(p_texte text, p_client boolean default true)
returns time
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_appel constant text := '(r?appel|t[ée]l[ée]phon|joign|joind|coup de fil|\m[ck]all?e?m(ni|ouni|ouna)|كلم|اتصل|إتصل|عيط)';
  c_livre constant text := '(livr|d[ée]pos|\mpasse[rz]?\M|\mvenir\M|\mvenez\M)';
  c_heure constant text := '(?:^|[^a-zà-ÿ])(apr[eè]s|à partir de|a partir de|d[eè]s|pas avant|بعد)\s*(?:les\s+)?([01]?[0-9]|2[0-3])\s*(?:h|heures?|:)\s*([0-5][0-9])?(?![0-9a-z])';
  c_juste constant text := '(?:appel(?:ez|er|le|iez)|t[ée]l[ée]phon(?:ez|er)|coup de fil)(?:[ -]+(?:moi|nous))?(?:[ ,]+(?:svp|merci|demain|ce soir|aujourd''hui|plut[oô]t|seulement))*[ ,]+(à|a|vers|entre)\s*(?:les\s+)?([01]?[0-9]|2[0-3])\s*(?:h|heures?|:)\s*([0-5][0-9])?(?![0-9a-z])';
  v_phrase text;
  v_m      text[];
  v_avant  text;
  v_apres  text;
  v_h      integer;
begin
  for v_phrase in select x from regexp_split_to_table(lower(translate(coalesce(p_texte, ''), '’', '''')), '[.!?;\n]+') x loop
    v_m := regexp_match(v_phrase, c_heure);
    if v_m is null then
      -- L'heure juste après « appelez » ; ce que l'équipe a noté là est un rendez-vous, lu ailleurs.
      if p_client and private.demande_un_appel(v_phrase) then v_m := regexp_match(v_phrase, c_juste); end if;
      if v_m is null then continue; end if;
    else
      -- « Ne m'appelez pas après 20 h » dit le contraire.
      if v_phrase ~ '\mpas\s+(\S+\s+)?apr[eè]s' then continue; end if;
      v_avant := split_part(regexp_replace(v_phrase, c_heure, E'\x01'), E'\x01', 1);
      v_apres := split_part(regexp_replace(v_phrase, c_heure, E'\x01'), E'\x01', 2);
      -- L'heure tient au verbe le plus proche : « livrez après 17 h, appelez avant » parle de la livraison.
      if v_avant ~ c_appel then
        if regexp_replace(v_avant, '^.*' || c_appel, '') ~ c_livre then continue; end if;
      elsif v_avant ~ c_livre then
        continue;
      elsif p_client and (v_apres !~ c_appel or regexp_replace(v_apres, c_appel || '.*$', '') ~ c_livre) then
        continue;
      end if;
    end if;
    v_h := v_m[2]::integer;
    -- « Après 5 h » : personne ne se fait appeler à l'aube. « Dès 7 h », si.
    if v_h between 1 and 6 or (v_h = 7 and v_m[1] ~ '^(apr|بعد)') then v_h := v_h + 12; end if;
    return make_time(v_h, coalesce(v_m[3], '0')::integer, 0);
  end loop;
  return null;
end;
$$;
