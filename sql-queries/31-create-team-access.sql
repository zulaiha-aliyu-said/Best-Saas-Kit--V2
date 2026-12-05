-- Team access seats. The app also creates these tables on first use.
-- Tier 3: 1 seat. Tier 4: 3 seats with roles.

CREATE TABLE IF NOT EXISTS team_access_invites (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  owner_email TEXT,
  owner_name TEXT,
  invitee_email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  UNIQUE (owner_id, invitee_email)
);

CREATE TABLE IF NOT EXISTS team_access_members (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  owner_email TEXT,
  owner_name TEXT,
  member_user_id TEXT,
  member_email TEXT NOT NULL,
  member_name TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, member_email)
);

CREATE INDEX IF NOT EXISTS idx_team_access_invites_owner ON team_access_invites (owner_id);
CREATE INDEX IF NOT EXISTS idx_team_access_members_owner ON team_access_members (owner_id);
CREATE INDEX IF NOT EXISTS idx_team_access_members_user ON team_access_members (member_user_id);
CREATE INDEX IF NOT EXISTS idx_team_access_members_email ON team_access_members (member_email);
