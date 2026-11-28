-- Migration: vincula cada anúncio ao seu Conjunto de Anúncios (AdSet) da Meta
-- Permite campanhas com MÚLTIPLOS conjuntos no relatório hierárquico (Campanha → Conjunto → Anúncio)
-- Execute no SQL Editor do Supabase (idempotente)

alter table if exists public.ad_campaign_ads
  add column if not exists meta_adset_id text,
  add column if not exists adset_name text;

create index if not exists idx_ad_campaign_ads_campaign_adset
  on public.ad_campaign_ads (campaign_id, meta_adset_id);
