-- The Discord account a member verified with, written by the Discord bot. Additive only.
-- person_id is deliberately not unique: merging two linked members in the officer dashboard leaves
-- both accounts on the member who stays. discord_id is text because JavaScript rounds such numbers.
CREATE TABLE Member_discord (
  discord_id TEXT PRIMARY KEY NOT NULL,
  person_id TEXT NOT NULL REFERENCES People(person_id),
  username TEXT NOT NULL
);
CREATE INDEX member_discord_person_id ON Member_discord(person_id);
