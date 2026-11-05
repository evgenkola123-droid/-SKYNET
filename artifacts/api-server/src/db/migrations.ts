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
}];
