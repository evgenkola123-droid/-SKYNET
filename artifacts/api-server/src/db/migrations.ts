// Append migrations; never edit an applied version.
export const migrations = [{
  version: 1,
  sql: `
    CREATE TABLE accounts (
      id uuid PRIMARY KEY, username text UNIQUE NOT NULL,
      salt text NOT NULL, password_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE workspaces (
      user_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      data jsonb NOT NULL, control jsonb NOT NULL DEFAULT '{"leases":[],"calls":[]}',
      revision bigint NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE sessions (
      token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at bigint NOT NULL
    );
    CREATE INDEX sessions_owner ON sessions(user_id);
    CREATE INDEX sessions_expiry ON sessions(expires_at);
    CREATE TABLE rate_buckets (key text PRIMARY KEY, hits integer NOT NULL, expires_at bigint NOT NULL);
    CREATE TABLE legacy_imports (
      source_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES accounts(id),
      imported_revision bigint NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(),
      rolled_back boolean NOT NULL DEFAULT false
    );
  `,
}, {
  version: 2,
  sql: `
    CREATE TABLE telegram_links (
      user_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      chat_id text NOT NULL UNIQUE,
      sender_id text NOT NULL,
      linked_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE telegram_pairing (
      user_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      token_hash text NOT NULL UNIQUE,
      expires_at bigint NOT NULL
    );
    CREATE INDEX telegram_pairing_expiry ON telegram_pairing(expires_at);
  `,
}, {
  version: 3,
  sql: `
    CREATE TABLE telegram_updates (
      update_id bigint PRIMARY KEY,
      chat_id text NOT NULL,
      received_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX telegram_updates_received_at ON telegram_updates(received_at);
  `,
}, {
  version: 4,
  sql: `
    CREATE TABLE telegram_outbox (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      chat_id text NOT NULL,
      text text NOT NULL,
      next_chunk integer NOT NULL DEFAULT 0 CHECK (next_chunk >= 0),
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed','uncertain')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX telegram_outbox_pending ON telegram_outbox(status, created_at);
  `,
}, {
  version: 5,
  sql: `
    CREATE TABLE telegram_inbox (
      update_id bigint PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      chat_id text NOT NULL,
      sender_id text NOT NULL,
      message_text text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed')),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX telegram_inbox_pending ON telegram_inbox(status,created_at);
  `,
}, {
  version: 6,
  sql: `
    INSERT INTO telegram_updates(update_id,chat_id)
      SELECT update_id,chat_id FROM telegram_inbox ON CONFLICT DO NOTHING;
    CREATE TABLE ai_test_permit (
      singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
      user_id uuid NOT NULL REFERENCES accounts(id),
      model text NOT NULL,
      max_tokens integer NOT NULL CHECK(max_tokens BETWEEN 128 AND 8192),
      created_at timestamptz NOT NULL DEFAULT now(),
      used_at timestamptz,
      request_id text
    );
  `,
}];

