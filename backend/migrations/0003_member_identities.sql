-- One row per school address (lowercase, without a +tag). Its primary key is
-- what stops a second submission with the same address from adding a member.
CREATE TABLE Member_identities (
  email TEXT PRIMARY KEY NOT NULL,
  person_id TEXT NOT NULL REFERENCES People(person_id)
);
CREATE INDEX member_identities_person_id ON Member_identities(person_id);

-- Set when an earlier member already holds this person's address. These rows are
-- kept for officers to reconcile and are left off the public member wall.
ALTER TABLE People ADD COLUMN duplicate_of TEXT REFERENCES People(person_id);

-- Backfill: the earliest member to use an address owns it.
CREATE TABLE Legacy_email_claims (person_id TEXT NOT NULL, email TEXT NOT NULL, join_date TEXT);
-- Remove a +tag from the local part, matching canonicalEmail() in the API.
INSERT INTO Legacy_email_claims (person_id, email, join_date)
SELECT person_id,
  CASE WHEN instr(raw, '+') BETWEEN 2 AND instr(raw, '@') - 1
    THEN substr(raw, 1, instr(raw, '+') - 1) || substr(raw, instr(raw, '@'))
    ELSE raw END,
  join_date
FROM (
  SELECT person_id, join_date, lower(trim(uw_email)) AS raw FROM People WHERE uw_email IS NOT NULL
  UNION ALL
  SELECT person_id, join_date, lower(trim(cs_email)) FROM People WHERE cs_email IS NOT NULL
);
INSERT OR IGNORE INTO Member_identities (email, person_id)
SELECT email, person_id FROM Legacy_email_claims ORDER BY join_date, person_id;
UPDATE People SET duplicate_of = (
  SELECT i.person_id FROM Legacy_email_claims c
  JOIN Member_identities i ON i.email = c.email
  WHERE c.person_id = People.person_id AND i.person_id != People.person_id
  LIMIT 1
);
DROP TABLE Legacy_email_claims;
-- Hidden duplicates change the wall, so the next daily rebuild picks them up.
UPDATE Member_wall_sync SET revision = revision + 1 WHERE singleton = 1;
