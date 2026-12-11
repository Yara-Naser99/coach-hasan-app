-- Coach Hasan app: initial schema. Money is stored in minor units (agorot / cents).
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role          text NOT NULL CHECK (role IN ('coach','client')),
  username      text NOT NULL,
  password_hash text NOT NULL,
  lang          text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar','en')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gyms (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name     text NOT NULL,
  logo_url text,
  active   boolean NOT NULL DEFAULT true
);

CREATE TABLE package_types (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  classes     int  NOT NULL CHECK (classes > 0),
  price_minor int  NOT NULL CHECK (price_minor >= 0),
  valid_days  int  NOT NULL CHECK (valid_days > 0),
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE clients (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  name        text NOT NULL,
  phone       text,
  lang        text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar','en')),
  currency    text NOT NULL DEFAULT 'ILS' CHECK (currency IN ('ILS','USD')),
  gym_id      uuid REFERENCES gyms(id),
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One-time links: first setup and password reset. Only a hash of the token is stored.
CREATE TABLE invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('setup','reset')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE packages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  type_id      uuid REFERENCES package_types(id),
  classes_total int NOT NULL,
  price_minor  int NOT NULL,
  starts_on    date NOT NULL,
  valid_until  date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  package_id  uuid REFERENCES packages(id),
  amount_minor int NOT NULL CHECK (amount_minor > 0),
  paid_on     date NOT NULL,
  note        text,
  voided_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE classes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  package_id   uuid NOT NULL REFERENCES packages(id),
  gym_id       uuid REFERENCES gyms(id),
  starts_at    timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'scheduled'
               CHECK (status IN ('scheduled','pending','completed','cancelled','no_show')),
  confirmed_by text CHECK (confirmed_by IN ('coach','client','auto')),
  confirmed_at timestamptz
);
CREATE INDEX classes_starts_idx ON classes (starts_at);

CREATE TABLE memberships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  gym_id        uuid NOT NULL REFERENCES gyms(id),
  kind          text NOT NULL CHECK (kind IN ('monthly','entries')),
  starts_on     date NOT NULL,
  ends_on       date,
  entries_total int,
  entries_used  int NOT NULL DEFAULT 0,
  entry_rule    text CHECK (entry_rule IN ('class_completed','coach_marks')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE history (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor      text NOT NULL CHECK (actor IN ('coach','client','auto')),
  kind       text NOT NULL,
  summary    text NOT NULL,
  details    jsonb NOT NULL DEFAULT '{}',
  undo       jsonb,
  undone_at  timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE push_subscriptions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   text NOT NULL UNIQUE,
  keys       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
