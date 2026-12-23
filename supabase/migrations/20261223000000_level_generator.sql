begin;

-- Who may ask for a level. Denial is a value so that counters commit.
create function public.level_attempt(p_user uuid, p_ip_bucket text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_ip_bucket is null or p_ip_bucket !~ '^[a-f0-9]{64}$' then raise exception 'invalid_attempt'; end if;
  if not exists (select 1 from auth.users where id = p_user and is_anonymous is true) then
    return jsonb_build_object('error','invalid_user');
  end if;
  -- Ordered gates: once denied, never allocate downstream user/IP buckets.
  if not private.allow_ranked_attempt('level:global',60,30) or
     not private.allow_ranked_attempt('level:user:' || p_user,3600,5) or
     not private.allow_ranked_attempt('level:ip:' || p_ip_bucket,3600,10) then
    return jsonb_build_object('error','rate_limited');
  end if;
  -- Tracked guests are removed by the scheduled cleanup once inactive.
  insert into private.ranked_guests(user_id) values(p_user)
    on conflict(user_id) do update set last_seen = now();
  return jsonb_build_object('allowed',true);
end;
$$;

-- The spending cap: one unit per model call (retries included), per UTC day.
create function public.take_level_model_call(p_daily_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_daily_limit is null or p_daily_limit not between 0 and 100000 then raise exception 'invalid_limit'; end if;
  if not private.allow_ranked_attempt('level:model:daily',86400,p_daily_limit) then
    return jsonb_build_object('error','daily_limit');
  end if;
  return jsonb_build_object('allowed',true);
end;
$$;

revoke all on function public.level_attempt(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.take_level_model_call(integer) from public,anon,authenticated,service_role;
grant execute on function public.level_attempt(uuid,text) to service_role;
grant execute on function public.take_level_model_call(integer) to service_role;

commit;
