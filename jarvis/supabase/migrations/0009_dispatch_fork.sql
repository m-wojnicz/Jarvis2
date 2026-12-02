-- The project moved to m-wojnicz/Jarvis2: point the pg_cron dispatcher (0008) at that repo.
-- Still inert until the Vault secret `github_dispatch_token` exists.

create or replace function public.dispatch_collector()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if token is null then
    return 'no token';
  end if;
  if exists (select 1 from public.collector_runs where started_at > now() - interval '10 minutes') then
    return 'recent run';
  end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/m-wojnicz/Jarvis2/actions/workflows/collect.yml/dispatches',
    body := jsonb_build_object('ref', 'main'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'housewatch-cron',
      'Content-Type', 'application/json'
    )
  );
  return 'dispatched';
end;
$$;

revoke all on function public.dispatch_collector() from public, anon, authenticated;
