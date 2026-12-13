-- Bill tracking. Billo does not send payments.
-- A bill's status is derived from these events plus the due date:
-- open, overdue, partial, paid_manual, paid_detected.

create table public.bill_payment_events (
  id text primary key,
  user_id text not null,
  statement_id text not null,
  kind text not null check (kind in ('manual', 'detected')),
  state text not null check (state in ('applied', 'rejected')),
  amount_satang bigint not null check (amount_satang > 0),
  paid_on date not null,
  gmail_message_id text,
  created_at timestamptz not null default now()
);

create unique index bill_payment_events_message_idx
  on public.bill_payment_events (user_id, gmail_message_id)
  where gmail_message_id is not null and state = 'applied';

create table public.possible_payments (
  id text primary key,
  user_id text not null,
  gmail_message_id text not null,
  issuer text,
  last4 text,
  amount_satang bigint,
  paid_on date,
  candidate_statement_ids text[] not null default '{}',
  state text not null check (state in ('open', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  unique (user_id, gmail_message_id)
);

alter table public.cards add column if not exists credit_limit_satang bigint check (credit_limit_satang > 0);
alter table public.synced_cards add column if not exists credit_limit_satang bigint check (credit_limit_satang > 0);

alter table public.bill_payment_events enable row level security;
alter table public.possible_payments enable row level security;
