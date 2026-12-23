-- Holds Notion's one-time webhook verification token between the moment Notion sends it and
-- the moment the owner stores it as the NOTION_WEBHOOK_TOKEN secret. Normally empty.
CREATE TABLE Notion_webhook_setup (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  verification_token TEXT NOT NULL,
  received_at TEXT NOT NULL
);
