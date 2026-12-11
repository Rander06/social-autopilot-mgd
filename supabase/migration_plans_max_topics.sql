-- Adiciona controle da quantidade máxima de Assuntos/Produtos por plano
alter table public.plans
  add column if not exists max_topics integer not null default 15;

update public.plans set max_topics = 3 where id = 'plan-starter' and max_topics = 15;
update public.plans set max_topics = 15 where id = 'plan-pro' and max_topics = 15;
update public.plans set max_topics = 999 where id = 'plan-agency' and max_topics = 15;
