-- How many times visitors have clicked the sprout mascot. One row, always id 1.
-- Additive only: no existing table or row changes, and it holds no personal data.
CREATE TABLE Sprout_clicks (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0)
);
INSERT INTO Sprout_clicks (id, count) VALUES (1, 0);
