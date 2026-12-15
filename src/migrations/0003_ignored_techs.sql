-- devlog schema v3: names the owner marked "not a technology". `devlog add` drops them, so an agent cannot
-- create them again. One row per normalized name; `tech` groups the names of one ignored technology
-- (its canonical name and aliases), so unignoring any of them restores the group. Forward-only.
CREATE TABLE ignored_techs (
  name_norm  TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  tech       TEXT NOT NULL,
  ignored_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX ignored_techs_tech ON ignored_techs(tech);
