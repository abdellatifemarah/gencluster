-- Contributor and moderation workflow. Every state change is a function that checks
-- the caller, validates input and writes an audit row. Errors are short machine codes
-- (e.g. 'not_authorized') that the application maps to translated messages.

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable by anon/authenticated; see grants at the end)
-- ---------------------------------------------------------------------------
create function public.write_audit(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_log (actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb));
$$;

create function public.require_user()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;
  return uid;
end;
$$;

create function public.require_moderator()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
begin
  if not public.is_moderator() then
    raise exception 'not_authorized';
  end if;
  return uid;
end;
$$;

-- Fixed-window limiter keyed by user. Raising rolls the counter back, which is fine:
-- a refused call does not count against the next window.
create function public.touch_rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n integer;
begin
  insert into public.rate_limits (actor_id, bucket, window_start, hits)
  values (uid, p_bucket, w, 1)
  on conflict (actor_id, bucket, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into n;
  if n > p_max then
    raise exception 'rate_limited';
  end if;
  delete from public.rate_limits where window_start < now() - interval '2 days';
end;
$$;

create function public.json_int(p jsonb, p_key text)
returns integer
language plpgsql
immutable
as $$
begin
  if p is null or jsonb_typeof(p -> p_key) is distinct from 'number' then
    return null;
  end if;
  return (p ->> p_key)::integer;
exception when others then
  raise exception 'invalid_date';
end;
$$;

-- Copies the allowed fields of a payload onto a profile. Used for a newly approved
-- profile and for approved corrections; only keys that are present are touched.
create function public.apply_profile_fields(p_profile uuid, p jsonb, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  y integer;
  m integer;
  d integer;
  loc text;
  tr jsonb;
  src jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return;
  end if;

  if p ? 'name_original' then
    update public.profiles set name_original = btrim(p ->> 'name_original') where id = p_profile;
  end if;

  if p ? 'birth' then
    y := public.json_int(p -> 'birth', 'year');
    m := case when y is null then null else public.json_int(p -> 'birth', 'month') end;
    d := case when m is null then null else public.json_int(p -> 'birth', 'day') end;
    update public.profiles set
      birth_year = y, birth_month = m, birth_day = d,
      birth_precision = case when d is not null then 'day' when m is not null then 'month'
        when y is not null then 'year' else 'unknown' end::public.date_precision
    where id = p_profile;
  end if;

  if p ? 'death' then
    y := public.json_int(p -> 'death', 'year');
    m := case when y is null then null else public.json_int(p -> 'death', 'month') end;
    d := case when m is null then null else public.json_int(p -> 'death', 'day') end;
    update public.profiles set
      death_year = y, death_month = m, death_day = d,
      death_precision = case when d is not null then 'day' when m is not null then 'month'
        when y is not null then 'year' else 'unknown' end::public.date_precision
    where id = p_profile;
  end if;

  if p ? 'region_code' then
    update public.profiles set region_code = nullif(btrim(p ->> 'region_code'), '') where id = p_profile;
  end if;

  if jsonb_typeof(p -> 'translations') = 'object' then
    foreach loc in array array['uk', 'ru'] loop
      tr := p -> 'translations' -> loc;
      if jsonb_typeof(tr) = 'object' and nullif(btrim(tr ->> 'display_name'), '') is not null then
        insert into public.profile_translations
          (profile_id, locale, display_name, summary, biography, city_label, reviewed, reviewed_by)
        values (
          p_profile, loc::public.locale_code, btrim(tr ->> 'display_name'),
          nullif(btrim(tr ->> 'summary'), ''), nullif(btrim(tr ->> 'biography'), ''),
          nullif(btrim(tr ->> 'city_label'), ''), true, p_actor
        )
        on conflict (profile_id, locale) do update set
          display_name = excluded.display_name,
          summary = excluded.summary,
          biography = excluded.biography,
          city_label = excluded.city_label,
          reviewed = true,
          reviewed_by = excluded.reviewed_by,
          updated_at = now();
      end if;
    end loop;
  end if;

  if jsonb_typeof(p -> 'sources') = 'array' then
    for src in select * from jsonb_array_elements(p -> 'sources') loop
      if nullif(btrim(src ->> 'title'), '') is not null then
        insert into public.sources (profile_id, citation_title, url, source_type, verification, reviewed_by)
        values (
          p_profile, btrim(src ->> 'title'), nullif(btrim(src ->> 'url'), ''),
          coalesce(nullif(src ->> 'type', ''), 'other'), 'approved', p_actor
        );
      end if;
    end loop;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Contributor functions
-- ---------------------------------------------------------------------------
create function public.save_draft(
  p_id uuid,
  p_kind public.submission_kind,
  p_target uuid,
  p_payload jsonb,
  p_rights boolean
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  new_id uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload';
  end if;
  if octet_length(p_payload::text) > 60000 then
    raise exception 'payload_too_large';
  end if;
  if p_kind <> 'profile' and (p_target is null or not public.profile_is_public(p_target)) then
    raise exception 'target_not_found';
  end if;

  if p_id is null then
    if (select count(*) from public.submissions
        where author_id = uid and status in ('draft', 'needs_revision')) >= 20 then
      raise exception 'too_many_drafts';
    end if;
    insert into public.submissions (author_id, kind, target_profile_id, payload, rights_declared)
    values (uid, p_kind, case when p_kind = 'profile' then null else p_target end, p_payload, coalesce(p_rights, false))
    returning id into new_id;
    perform public.write_audit('submission.create', 'submission', new_id, jsonb_build_object('kind', p_kind));
    return new_id;
  end if;

  update public.submissions set
    payload = p_payload,
    rights_declared = coalesce(p_rights, false),
    target_profile_id = case when kind = 'profile' then null else p_target end,
    updated_at = now()
  where id = p_id and author_id = uid and kind = p_kind and status in ('draft', 'needs_revision')
  returning id into new_id;
  if new_id is null then
    raise exception 'not_editable';
  end if;
  return new_id;
end;
$$;

create function public.delete_draft(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  gone uuid;
begin
  delete from public.submissions where id = p_id and author_id = uid and status = 'draft' returning id into gone;
  if gone is null then
    raise exception 'not_editable';
  end if;
  perform public.write_audit('submission.delete', 'submission', p_id);
end;
$$;

create function public.submit_submission(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  s public.submissions;
  other uuid;
begin
  select * into s from public.submissions where id = p_id and author_id = uid for update;
  if s.id is null or s.status not in ('draft', 'needs_revision') then
    raise exception 'not_editable';
  end if;
  if not s.rights_declared then
    raise exception 'rights_not_declared';
  end if;

  if s.kind = 'profile' then
    if nullif(btrim(s.payload ->> 'name_original'), '') is null
       or nullif(btrim(s.payload #>> '{translations,uk,display_name}'), '') is null then
      raise exception 'name_required';
    end if;
    -- Contributors may only propose memorial pages; heritage entries are editorial.
    if coalesce(s.payload ->> 'category', 'memorial') <> 'memorial' and not public.is_moderator() then
      raise exception 'not_authorized';
    end if;
    if nullif(btrim(s.payload ->> 'evidence_note'), '') is null
       and coalesce(jsonb_array_length(case when jsonb_typeof(s.payload -> 'sources') = 'array'
             then s.payload -> 'sources' else '[]'::jsonb end), 0) = 0 then
      raise exception 'evidence_required';
    end if;
    -- An attached file must sit in the author's own upload folder, so nobody can get
    -- someone else's private upload published by naming its key.
    if exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(s.payload -> 'media') = 'array'
        then s.payload -> 'media' else '[]'::jsonb end) m
      where coalesce(m ->> 'key', '') !~ ('^' || s.author_id::text || '/[0-9a-f-]{36}\.webp$')
    ) then
      raise exception 'invalid_payload';
    end if;
  elsif s.kind = 'correction' then
    if nullif(btrim(s.payload ->> 'description'), '') is null then
      raise exception 'description_required';
    end if;
  else
    begin
      other := (s.payload ->> 'other_profile_id')::uuid;
    exception when others then
      raise exception 'target_not_found';
    end;
    if other is null or other = s.target_profile_id or not public.profile_is_public(other) then
      raise exception 'target_not_found';
    end if;
    if coalesce(s.payload ->> 'type', '') not in ('family', 'friend', 'partner', 'colleague', 'other') then
      raise exception 'invalid_payload';
    end if;
  end if;

  perform public.touch_rate_limit('submit', 10, 3600);

  update public.submissions set
    status = 'submitted', submitted_at = now(), updated_at = now(), moderator_message = null
  where id = p_id;
  perform public.write_audit('submission.submit', 'submission', p_id, jsonb_build_object('kind', s.kind));
end;
$$;

-- ---------------------------------------------------------------------------
-- Moderator functions
-- ---------------------------------------------------------------------------
create function public.lock_submitted(p_id uuid, p_kind public.submission_kind)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.submissions;
begin
  select * into s from public.submissions where id = p_id for update;
  if s.id is null then
    raise exception 'not_found';
  end if;
  if s.status <> 'submitted' or (p_kind is not null and s.kind <> p_kind) then
    raise exception 'invalid_state';
  end if;
  return s;
end;
$$;

create function public.moderate_request_revision(p_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
begin
  if nullif(btrim(p_message), '') is null then
    raise exception 'message_required';
  end if;
  perform public.lock_submitted(p_id, null);
  update public.submissions set
    status = 'needs_revision', moderator_message = btrim(p_message), decided_by = uid, decided_at = now(), updated_at = now()
  where id = p_id;
  perform public.write_audit('submission.request_revision', 'submission', p_id);
end;
$$;

create function public.moderate_reject(p_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
begin
  if nullif(btrim(p_message), '') is null then
    raise exception 'message_required';
  end if;
  perform public.lock_submitted(p_id, null);
  update public.submissions set
    status = 'rejected', moderator_message = btrim(p_message), decided_by = uid, decided_at = now(), updated_at = now()
  where id = p_id;
  perform public.write_audit('submission.reject', 'submission', p_id);
end;
$$;

create function public.moderate_approve_profile(p_id uuid, p_slug text, p_publish boolean default true)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  s public.submissions := public.lock_submitted(p_id, 'profile');
  pid uuid;
  item jsonb;
begin
  if exists (select 1 from public.profiles where slug = p_slug) then
    raise exception 'slug_taken';
  end if;

  insert into public.profiles (slug, category, name_original, created_by)
  values (
    p_slug,
    coalesce(nullif(s.payload ->> 'category', ''), 'memorial')::public.profile_category,
    btrim(s.payload ->> 'name_original'),
    s.author_id
  )
  returning id into pid;

  perform public.apply_profile_fields(pid, s.payload - 'name_original', uid);

  -- Uploaded files stay pending (and private) until a moderator clears each one.
  if jsonb_typeof(s.payload -> 'media') = 'array' then
    for item in select * from jsonb_array_elements(s.payload -> 'media') loop
      if nullif(item ->> 'key', '') is not null then
        insert into public.media (profile_id, storage_key, alt_uk, rights_statement, status)
        values (
          pid, item ->> 'key',
          coalesce(nullif(btrim(item ->> 'alt'), ''), btrim(s.payload ->> 'name_original')),
          coalesce(nullif(btrim(item ->> 'rights'), ''), 'Declared by contributor; not yet verified'),
          'pending'
        );
      end if;
    end loop;
  end if;

  if p_publish then
    update public.profiles set status = 'published', published_at = now(), published_by = uid where id = pid;
  end if;

  update public.submissions set
    status = 'approved', result_profile_id = pid, decided_by = uid, decided_at = now(), updated_at = now()
  where id = p_id;
  perform public.write_audit('submission.approve_profile', 'profile', pid,
    jsonb_build_object('submission', p_id, 'published', p_publish));
  return pid;
end;
$$;

create function public.moderate_approve_correction(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  s public.submissions := public.lock_submitted(p_id, 'correction');
begin
  if s.target_profile_id is null then
    raise exception 'target_not_found';
  end if;
  perform public.apply_profile_fields(s.target_profile_id, s.payload -> 'changes', uid);
  update public.submissions set
    status = 'approved', result_profile_id = s.target_profile_id, decided_by = uid, decided_at = now(), updated_at = now()
  where id = p_id;
  perform public.write_audit('submission.approve_correction', 'profile', s.target_profile_id,
    jsonb_build_object('submission', p_id));
end;
$$;

create function public.moderate_approve_relationship(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  s public.submissions := public.lock_submitted(p_id, 'relationship');
  other uuid := (s.payload ->> 'other_profile_id')::uuid;
  rid uuid;
begin
  if s.target_profile_id is null or other is null
     or not exists (select 1 from public.profiles where id = other) then
    raise exception 'target_not_found';
  end if;
  begin
    insert into public.relationships (from_id, to_id, type, status, submitted_by, reviewed_by)
    values (s.target_profile_id, other, (s.payload ->> 'type')::public.relationship_type, 'approved', s.author_id, uid)
    returning id into rid;
  exception when unique_violation then
    raise exception 'relationship_exists';
  end;
  update public.submissions set
    status = 'approved', result_profile_id = s.target_profile_id, decided_by = uid, decided_at = now(), updated_at = now()
  where id = p_id;
  perform public.write_audit('submission.approve_relationship', 'relationship', rid,
    jsonb_build_object('submission', p_id));
  return rid;
end;
$$;

create function public.add_submission_note(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
begin
  insert into public.submission_notes (submission_id, author_id, note) values (p_id, uid, btrim(p_note));
end;
$$;

create function public.set_profile_status(p_profile uuid, p_status public.publication_status)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  found uuid;
begin
  if p_status = 'draft' then
    raise exception 'invalid_state';
  end if;
  update public.profiles set
    status = p_status,
    published_at = case when p_status = 'published' then now() else published_at end,
    published_by = case when p_status = 'published' then uid else published_by end
  where id = p_profile
  returning id into found;
  if found is null then
    raise exception 'not_found';
  end if;
  perform public.write_audit('profile.' || p_status::text, 'profile', p_profile);
end;
$$;

create function public.flag_duplicate(p_profile uuid, p_duplicate_of uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  found uuid;
begin
  update public.profiles set duplicate_of = p_duplicate_of where id = p_profile returning id into found;
  if found is null then
    raise exception 'not_found';
  end if;
  perform public.write_audit('profile.flag_duplicate', 'profile', p_profile,
    jsonb_build_object('duplicate_of', p_duplicate_of));
end;
$$;

create function public.set_relationship_status(p_relationship uuid, p_status public.review_status)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  found uuid;
begin
  update public.relationships set status = p_status, reviewed_by = uid where id = p_relationship returning id into found;
  if found is null then
    raise exception 'not_found';
  end if;
  perform public.write_audit('relationship.' || p_status::text, 'relationship', p_relationship);
end;
$$;

-- Approving media requires the key of the processed copy in the public delivery bucket.
create function public.set_media_status(p_media uuid, p_status public.review_status, p_public_key text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_moderator();
  found uuid;
begin
  update public.media set
    status = p_status,
    storage_key = coalesce(nullif(p_public_key, ''), storage_key),
    reviewed_by = uid
  where id = p_media
  returning id into found;
  if found is null then
    raise exception 'not_found';
  end if;
  perform public.write_audit('media.' || p_status::text, 'media', p_media);
end;
$$;

create function public.set_user_role(p_user uuid, p_role public.user_role)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := public.require_user();
  found uuid;
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;
  if p_user = uid then
    raise exception 'cannot_change_own_role';
  end if;
  update public.user_profiles set role = p_role where id = p_user returning id into found;
  if found is null then
    raise exception 'not_found';
  end if;
  perform public.write_audit('user.set_role', 'user', p_user, jsonb_build_object('role', p_role));
end;
$$;

-- ---------------------------------------------------------------------------
-- Public read functions. SECURITY INVOKER: row level security still applies, and the
-- published / reviewed / approved filters are also written out explicitly.
-- ---------------------------------------------------------------------------
create function public.search_profiles(
  p_category public.profile_category default null,
  p_q text default null,
  p_region text default null,
  p_year_from integer default null,
  p_year_to integer default null,
  p_locale public.locale_code default 'uk',
  p_limit integer default 60,
  p_offset integer default 0
)
returns table (
  id uuid, slug text, category public.profile_category, name_original text,
  birth_precision public.date_precision, birth_year integer, birth_month integer, birth_day integer,
  death_precision public.date_precision, death_year integer, death_month integer, death_day integer,
  region_code text, is_demo boolean, star_x double precision, star_y double precision, star_z double precision,
  display_name text, summary text, city_label text, translation_locale public.locale_code,
  portrait_key text, portrait_alt text, portrait_artistic boolean, total bigint
)
language sql
stable
as $$
  with pat as (
    select case when nullif(btrim(p_q), '') is null then null
      else '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end as p
  )
  select
    pr.id, pr.slug, pr.category, pr.name_original,
    pr.birth_precision, pr.birth_year, pr.birth_month, pr.birth_day,
    pr.death_precision, pr.death_year, pr.death_month, pr.death_day,
    pr.region_code, pr.is_demo, pr.star_x, pr.star_y, pr.star_z,
    coalesce(t.display_name, pr.name_original), t.summary, t.city_label, t.locale,
    m.storage_key,
    case when p_locale = 'ru' then coalesce(m.alt_ru, m.alt_uk) else m.alt_uk end,
    m.is_artistic,
    count(*) over ()
  from public.profiles pr
  cross join pat
  left join lateral (
    select tr.* from public.profile_translations tr
    where tr.profile_id = pr.id and tr.reviewed
    order by (tr.locale = p_locale) desc
    limit 1
  ) t on true
  left join lateral (
    select me.* from public.media me
    where me.profile_id = pr.id and me.status = 'approved'
    order by me.created_at, me.id
    limit 1
  ) m on true
  where pr.status = 'published'
    and (p_category is null or pr.category = p_category)
    and (pat.p is null or pr.name_original ilike pat.p or exists (
      select 1 from public.profile_translations x
      where x.profile_id = pr.id and x.reviewed and x.display_name ilike pat.p))
    and (p_region is null or pr.region_code = p_region)
    and (p_year_from is null or coalesce(pr.death_year, pr.birth_year) >= p_year_from)
    and (p_year_to is null or coalesce(pr.birth_year, pr.death_year) <= p_year_to)
  order by coalesce(t.display_name, pr.name_original), pr.id
  limit least(greatest(coalesce(p_limit, 60), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_profile(p_slug text, p_locale public.locale_code default 'uk')
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', pr.id, 'slug', pr.slug, 'category', pr.category, 'name_original', pr.name_original,
    'birth_precision', pr.birth_precision, 'birth_year', pr.birth_year, 'birth_month', pr.birth_month, 'birth_day', pr.birth_day,
    'death_precision', pr.death_precision, 'death_year', pr.death_year, 'death_month', pr.death_month, 'death_day', pr.death_day,
    'region_code', pr.region_code, 'is_demo', pr.is_demo,
    'star_x', pr.star_x, 'star_y', pr.star_y, 'star_z', pr.star_z,
    'translation', (
      select jsonb_build_object('locale', tr.locale, 'display_name', tr.display_name, 'summary', tr.summary,
        'biography', tr.biography, 'city_label', tr.city_label)
      from public.profile_translations tr
      where tr.profile_id = pr.id and tr.reviewed
      order by (tr.locale = p_locale) desc
      limit 1
    ),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('title', s.citation_title, 'url', s.url, 'type', s.source_type)
        order by s.created_at, s.id)
      from public.sources s
      where s.profile_id = pr.id and s.verification = 'approved'
    ), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', me.storage_key,
        'alt', case when p_locale = 'ru' then coalesce(me.alt_ru, me.alt_uk) else me.alt_uk end,
        'rights', me.rights_statement, 'provenance', me.provenance, 'artistic', me.is_artistic)
        order by me.created_at, me.id)
      from public.media me
      where me.profile_id = pr.id and me.status = 'approved'
    ), '[]'::jsonb),
    'relations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', r.type, 'id', o.id, 'slug', o.slug, 'category', o.category,
        'display_name', coalesce((
          select tr.display_name from public.profile_translations tr
          where tr.profile_id = o.id and tr.reviewed
          order by (tr.locale = p_locale) desc limit 1), o.name_original))
        order by o.slug)
      from public.relationships r
      join public.profiles o
        on o.id = case when r.from_id = pr.id then r.to_id else r.from_id end
      where (r.from_id = pr.id or r.to_id = pr.id)
        and r.status = 'approved' and o.status = 'published'
    ), '[]'::jsonb)
  )
  from public.profiles pr
  where pr.slug = p_slug and pr.status = 'published';
$$;

-- ---------------------------------------------------------------------------
-- Grants. Supabase grants new functions to anon/authenticated by default, so revoke
-- everything again and hand back only what each role needs.
-- ---------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.current_role_name(), public.is_moderator(), public.is_admin(), public.profile_is_public(uuid),
  public.star_coordinates(uuid, integer),
  public.search_profiles(public.profile_category, text, text, integer, integer, public.locale_code, integer, integer),
  public.get_profile(text, public.locale_code)
to anon, authenticated;

grant execute on function
  public.save_draft(uuid, public.submission_kind, uuid, jsonb, boolean),
  public.delete_draft(uuid),
  public.submit_submission(uuid),
  public.moderate_request_revision(uuid, text),
  public.moderate_reject(uuid, text),
  public.moderate_approve_profile(uuid, text, boolean),
  public.moderate_approve_correction(uuid),
  public.moderate_approve_relationship(uuid),
  public.add_submission_note(uuid, text),
  public.set_profile_status(uuid, public.publication_status),
  public.flag_duplicate(uuid, uuid),
  public.set_relationship_status(uuid, public.review_status),
  public.set_media_status(uuid, public.review_status, text),
  public.set_user_role(uuid, public.user_role)
to authenticated;
