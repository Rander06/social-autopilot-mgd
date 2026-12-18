-- ============================================================================
-- PilotFlow: Monitoramento Automático de Campanhas a cada 30 minutos (pg_cron)
-- ============================================================================
-- Passo 1: Garanta que as extensões pg_cron e pg_net estão ativadas em
--          Database -> Extensions no Supabase.
-- Passo 2: Substitua SEU_CRON_SECRET abaixo pelo valor exato da sua variável
--          CRON_SECRET configurada na Vercel e execute no SQL Editor.
--
-- Só dispara HTTP na Vercel quando existir pelo menos 1 campanha ACTIVE
-- vinculada a uma empresa ativa (evita execuções ociosas).

create or replace function public.dispatch_monitor_campaigns()
returns void
language plpgsql
security definer
as $$
declare
  has_active integer;
begin
  select count(*) into has_active
  from public.ad_campaigns ac
  join public.companies c on c.id = ac.company_id
  where ac.status = 'ACTIVE'
    and c.status in ('ACTIVE', 'TRIAL')
    and c.expires_at > now();

  if has_active > 0 then
    perform net.http_get(
      url := 'https://social.pilotflow.com.br/api/cron/monitorar-campanhas?source=supabase_cron',
      headers := jsonb_build_object('Authorization', 'Bearer SEU_CRON_SECRET'),
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

do $$
begin
  perform cron.unschedule('pilotflow-monitorar-campanhas-30m');
exception
  when others then null;
end;
$$;

select cron.schedule(
  'pilotflow-monitorar-campanhas-30m',
  '*/30 * * * *',
  $$select public.dispatch_monitor_campaigns();$$
);
