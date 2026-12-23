-- Sign-ups waiting for their school address to be confirmed (EMAIL_CHECK_ENABLED).
-- Nothing here is a member. Additive only: no existing table or row changes.
CREATE TABLE Pending_signups (
  -- Canonical address, as in Member_identities. One live link per address.
  email TEXT PRIMARY KEY NOT NULL,
  -- SHA-256 of the emailed token, in hex. The token itself is never stored.
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX pending_signups_expires_at ON Pending_signups(expires_at);

-- One row per email sent in the last day, to members and non-members alike. It caps
-- emails per address, so it has to outlive the pending row it was sent for.
CREATE TABLE Signup_emails (
  send_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  sent_at TEXT NOT NULL
);
CREATE INDEX signup_emails_email ON Signup_emails(email, sent_at);
CREATE INDEX signup_emails_sent_at ON Signup_emails(sent_at);
