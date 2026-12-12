-- ============================================================
-- KKH OS — TEAM LOGINS (users, invites, sessions, activity log).
-- Safe to re-run. Passwords are stored ONLY as scrypt hashes; invite/reset
-- links and session cookies are stored ONLY as SHA-256 hashes.
-- ============================================================
create table if not exists app_users (
  id             bigint generated always as identity primary key,
  email          text        not null unique,
  name           text        not null default '',
  role           text        not null check (role in ('owner','manager','executive','advisor')),
  status         text        not null default 'invited' check (status in ('invited','active','disabled')),
  password_hash  text,
  invited_by     bigint references app_users(id) on delete set null,
  created_at     timestamptz not null default now(),
  last_login_at  timestamptz
);

create table if not exists app_tokens (
  id          bigint generated always as identity primary key,
  user_id     bigint      not null references app_users(id) on delete cascade,
  token_hash  text        not null unique,
  kind        text        not null check (kind in ('invite','reset')),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists app_sessions (
  id            bigint generated always as identity primary key,
  user_id       bigint      not null references app_users(id) on delete cascade,
  token_hash    text        not null unique,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  last_seen_at  timestamptz not null default now()
);

create table if not exists app_activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     bigint      references app_users(id) on delete set null,
  user_email  text,
  action      text        not null,
  detail      jsonb       not null default '{}'::jsonb
);

create index if not exists app_activity_at_idx on app_activity (at desc);
create index if not exists app_sessions_user_idx on app_sessions (user_id);
create index if not exists app_tokens_user_idx on app_tokens (user_id);

-- Locked to the server key only: RLS on, no policies → the public anon key sees nothing.
alter table app_users    enable row level security;
alter table app_tokens   enable row level security;
alter table app_sessions enable row level security;
alter table app_activity enable row level security;

grant all on app_users, app_tokens, app_sessions, app_activity to service_role;
grant all on all sequences in schema public to service_role;
notify pgrst, 'reload schema';

-- ── Roles v2 (Owner / Manager / Executive / Advisor) — safe to re-run ──
alter table app_users drop constraint if exists app_users_role_check;
update app_users set role = 'advisor' where role in ('staff','viewer');
alter table app_users add constraint app_users_role_check check (role in ('owner','manager','executive','advisor'));
notify pgrst, 'reload schema';
