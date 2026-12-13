-- Per-user Gmail sync. The Node API uses the service role.
-- Refresh tokens and PDF passwords are ciphertext produced by the API (AES-256-GCM).
-- Row Level Security stays on with no policies, so the anon key cannot read tokens.

create table public.gmail_connections (
  user_id text primary key,
  google_sub text not null,
  email text not null,
  refresh_token_encrypted text not null,
  history_id text,
  watch_expiration timestamptz,
  connected_at timestamptz not null default now()
);

create table public.issuer_pdf_passwords (
  user_id text not null,
  issuer text not null check (issuer in ('kbank', 'scb', 'bbl', 'krungsri', 'ktc', 'ttb', 'uob', 'citi')),
  password_encrypted text not null,
  primary key (user_id, issuer)
);

create table public.synced_cards (
  id text primary key,
  user_id text not null,
  issuer text not null check (issuer in ('kbank', 'scb', 'bbl', 'krungsri', 'ktc', 'ttb', 'uob', 'citi')),
  name_en text not null,
  name_th text not null,
  network text not null check (network in ('visa', 'mastercard')),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  statement_day smallint check (statement_day between 1 and 31),
  unique (user_id, issuer, last4)
);

create table public.synced_statements (
  id text primary key,
  user_id text not null,
  card_id text not null references public.synced_cards (id),
  gmail_message_id text not null,
  fingerprint text not null,
  period_start date not null,
  period_end date not null,
  statement_date date not null,
  due_date date not null,
  full_due_satang bigint not null check (full_due_satang >= 0),
  min_due_satang bigint not null check (min_due_satang >= 0),
  network text not null check (network in ('visa', 'mastercard')),
  review_state text not null check (review_state in ('needs_review', 'confirmed')),
  settlement_state text not null check (
    settlement_state in ('open', 'payment_pending', 'settled', 'payment_failed')
  ),
  created_at timestamptz not null default now(),
  unique (user_id, gmail_message_id),
  unique (user_id, fingerprint),
  check (min_due_satang <= full_due_satang),
  check (period_start <= period_end),
  check (statement_date <= due_date)
);

create table public.statement_alerts (
  id text primary key,
  user_id text not null,
  issuer text not null,
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  cycle text not null,
  kind text not null check (kind = 'statement_missing'),
  created_at timestamptz not null default now(),
  unique (user_id, issuer, last4, cycle, kind)
);

alter table public.gmail_connections enable row level security;
alter table public.issuer_pdf_passwords enable row level security;
alter table public.synced_cards enable row level security;
alter table public.synced_statements enable row level security;
alter table public.statement_alerts enable row level security;
