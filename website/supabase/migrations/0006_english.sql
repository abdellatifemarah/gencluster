-- English alt text for images, and English handled wherever a language is chosen.
alter table public.media add column if not exists alt_en text;

-- The affected functions are patched in place so their bodies stay defined once (in 0003).
do $$
declare
  f record;
  def text;
  patched text;
begin
  for f in
    select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('apply_profile_fields', 'search_profiles', 'get_profile')
  loop
    def := pg_get_functiondef(f.oid);
    patched := replace(def, $s$array['uk', 'ru']$s$, $s$array['uk', 'ru', 'en']$s$);
    patched := replace(patched,
      $s$case when p_locale = 'ru' then coalesce(m.alt_ru, m.alt_uk) else m.alt_uk end$s$,
      $s$case p_locale::text when 'ru' then coalesce(m.alt_ru, m.alt_uk) when 'en' then coalesce(m.alt_en, m.alt_uk) else m.alt_uk end$s$);
    patched := replace(patched,
      $s$case when p_locale = 'ru' then coalesce(me.alt_ru, me.alt_uk) else me.alt_uk end$s$,
      $s$case p_locale::text when 'ru' then coalesce(me.alt_ru, me.alt_uk) when 'en' then coalesce(me.alt_en, me.alt_uk) else me.alt_uk end$s$);
    if patched = def then
      raise exception 'english migration: nothing to patch in %', f.proname;
    end if;
    execute patched;
  end loop;
end
$$;
