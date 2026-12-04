-- Migração: Metas e Proteção de Lucro por Campanha (Multi-Ticket / Cascata Campanha -> Conta)
-- Execute no SQL Editor do seu projeto Supabase (Database -> SQL Editor -> New Query).

alter table public.ad_campaigns
  add column if not exists ticket_medio numeric(12, 2),
  add column if not exists tipo_conversao text check (tipo_conversao in ('whatsapp_lead', 'pixel_purchase')),
  add column if not exists leads_por_venda integer,
  add column if not exists margem_trafego_percent numeric(6, 2),
  add column if not exists cpa_maximo_custom numeric(10, 2),
  add column if not exists roas_minimo_custom numeric(10, 2),
  add column if not exists amostra_minima_cliques_custom integer;
