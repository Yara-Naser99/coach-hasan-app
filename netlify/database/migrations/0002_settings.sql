CREATE TABLE settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO settings (key, value) VALUES ('default_currency', 'ILS'), ('auto_confirm_hours', '48');
