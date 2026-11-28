-- Migration: cria tabela única de Categorias (`topic_categories`) e coluna `category_name` em `topics`
-- Usado apenas para organizar e agrupar assuntos/posts sem duplicar categorias parecidas (a IA nunca lê este campo).
-- Execute no SQL Editor do Supabase (idempotente)

create table if not exists public.topic_categories (
  id text primary key,
  company_id text not null references public.companies(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_topic_categories_company
  on public.topic_categories (company_id, name);

alter table if exists public.topics
  add column if not exists category_name text;

create index if not exists idx_topics_company_category
  on public.topics (company_id, category_name);
