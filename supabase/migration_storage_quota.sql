-- ============================================================================
-- Migration: Cota de Armazenamento em Nuvem PilotFlow (R2) + Valor por GB Extra
-- ============================================================================
-- Execute este script no SQL Editor do Supabase.

alter table public.plans
  add column if not exists max_storage_mb integer not null default 500;

alter table public.plans
  add column if not exists extra_storage_price_per_gb_brl numeric not null default 9.90;

alter table public.companies
  add column if not exists extra_storage_mb integer not null default 0;
