-- Make / Zapier webhook connections for scheduled auto-posting

CREATE TABLE IF NOT EXISTS schedule_webhook_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(255) NOT NULL,
  provider VARCHAR(20) NOT NULL CHECK (provider IN ('make', 'zapier')),
  webhook_url TEXT NOT NULL,
  signing_secret TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_tested_at TIMESTAMP WITH TIME ZONE,
  last_success_at TIMESTAMP WITH TIME ZONE,
  last_error TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_schedule_webhooks_user
  ON schedule_webhook_integrations(user_id);

CREATE INDEX IF NOT EXISTS idx_schedule_webhooks_enabled
  ON schedule_webhook_integrations(user_id, enabled);

-- Ensure scheduled_posts can store delivery metadata for webhook dispatch
ALTER TABLE scheduled_posts
  ADD COLUMN IF NOT EXISTS delivery_channel VARCHAR(40) DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS webhook_dispatched_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS webhook_last_error TEXT;

COMMENT ON TABLE schedule_webhook_integrations IS
  'Per-user Make and Zapier webhook URLs used to auto-post scheduled content';
