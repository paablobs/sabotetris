\set ON_ERROR_STOP on
do $$ declare u uuid := gen_random_uuid(); i integer; begin
  insert into auth.users(id) values (u);
  assert not has_function_privilege('anon','public.level_attempt(uuid,text)','execute');
  assert not has_function_privilege('authenticated','public.take_level_model_call(integer)','execute');
  assert has_function_privilege('service_role','public.take_level_model_call(integer)','execute');
  for i in 1..5 loop assert public.level_attempt(u,repeat('b',64))->>'allowed' = 'true'; end loop;
  assert public.level_attempt(u,repeat('b',64))->>'error' = 'rate_limited';
  assert public.level_attempt(gen_random_uuid(),repeat('b',64))->>'error' = 'invalid_user';
  assert exists (select 1 from private.ranked_guests where user_id = u);
  assert public.take_level_model_call(0)->>'error' = 'daily_limit';
  delete from private.ranked_rate_limits where bucket = 'level:model:daily';
  assert public.take_level_model_call(2)->>'allowed' = 'true';
  assert public.take_level_model_call(2)->>'allowed' = 'true';
  assert public.take_level_model_call(2)->>'error' = 'daily_limit';
end; $$;
