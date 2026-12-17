-- ============================================================================
-- Migration: Automação de Comentários -> Direct (Instagram) & Messenger (Facebook)
-- Execute este script no SQL Editor do Supabase.
-- ============================================================================

-- 1. Liberação por plano (padrão >= R$ 149,90 liberado; editável no Admin)
alter table public.plans
  add column if not exists allow_comment_dm boolean not null default false;

update public.plans
set allow_comment_dm = (price_brl >= 149.90);

-- 2. Adesão opcional por empresa na tabela integrations
alter table public.integrations
  add column if not exists meta_webhook_enabled boolean not null default false;

alter table public.integrations
  add column if not exists meta_app_secret_enc text;

-- 3. Regras de automação por Assunto/Produto (topic_id preenchido) ou Global (topic_id NULL)
create table if not exists public.comment_automations (
  id text primary key,
  company_id text not null references public.companies(id) on delete cascade,
  topic_id text references public.topics(id) on delete cascade,
  is_active boolean not null default true,
  apply_instagram boolean not null default true,
  apply_facebook boolean not null default true,
  match_mode text not null default 'KEYWORDS' check (match_mode in ('KEYWORDS', 'ANY')),
  keywords_json jsonb not null default '[]'::jsonb,
  dm_message text not null,
  cta_url text,
  cta_button_label text not null default 'Acessar link',
  reply_public_enabled boolean not null default true,
  public_reply_ig text not null default 'Te enviei o link no Direct!',
  public_reply_fb text not null default 'Te enviei o link no Messenger!',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_comment_automations_company_active
  on public.comment_automations(company_id, is_active);

create index if not exists idx_comment_automations_company_topic
  on public.comment_automations(company_id, topic_id);

-- 4. Histórico e deduplicação atômica por comentário recebido via Webhook
create table if not exists public.comment_automation_logs (
  id text primary key,
  company_id text not null references public.companies(id) on delete cascade,
  automation_id text references public.comment_automations(id) on delete set null,
  topic_id text references public.topics(id) on delete set null,
  platform text not null check (platform in ('INSTAGRAM', 'FACEBOOK')),
  post_external_id text,
  comment_id text not null,
  commenter_id text,
  commenter_name text,
  comment_text text,
  matched_keyword text,
  dm_status text not null default 'SKIPPED' check (dm_status in ('SENT', 'ERROR', 'SKIPPED')),
  public_reply_status text not null default 'SKIPPED' check (public_reply_status in ('SENT', 'ERROR', 'SKIPPED')),
  error_message text,
  created_at timestamptz not null default now()
);

create unique index if not exists comment_automation_logs_dedup_idx
  on public.comment_automation_logs(company_id, platform, comment_id);

create index if not exists comment_automation_logs_company_created_idx
  on public.comment_automation_logs(company_id, created_at desc);

-- Permissões para service_role / API REST
grant all on public.comment_automations to service_role;
grant all on public.comment_automation_logs to service_role;
