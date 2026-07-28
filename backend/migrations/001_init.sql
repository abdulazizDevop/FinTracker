-- «Имран Окна» — mini-backend sxemasi.
--
-- Backend biznes ma'lumotini saqlamaydi: mahsulotlar, nakladnoylar va
-- qarzlar brauzerdagi IndexedDB da qoladi. Bu yerda faqat uchta narsa:
--   1) hisob ma'lumotlari (parol/PIN),
--   2) push obunalari va eslatma navbati,
--   3) zaxira nusxalari.

CREATE TABLE IF NOT EXISTS account (
  id                 SMALLINT PRIMARY KEY DEFAULT 1,
  password_hash      TEXT        NOT NULL,
  pin_hash           TEXT,
  must_change_password BOOLEAN   NOT NULL DEFAULT TRUE,
  failed_attempts    INT         NOT NULL DEFAULT 0,
  locked_until       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Yagona qator kafolati: boshqa id bilan yozib bo'lmaydi.
  CONSTRAINT account_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  -- Endpoint brauzer bergan noyob manzil, u kalit bo'la oladi.
  endpoint   TEXT        PRIMARY KEY,
  p256dh     TEXT        NOT NULL,
  auth       TEXT        NOT NULL,
  user_agent TEXT        NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reminders (
  -- Client'dagi vazifa id si — takroriy yuborishda ustiga yoziladi.
  task_id    TEXT        NOT NULL,
  stage      TEXT        NOT NULL,
  title      TEXT        NOT NULL,
  body       TEXT        NOT NULL DEFAULT '',
  fire_at    TIMESTAMPTZ NOT NULL,
  sent_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, stage)
);

-- Scheduler har daqiqada shu indeks bo'yicha yuborilmaganlarni oladi.
CREATE INDEX IF NOT EXISTS reminders_pending_idx
  ON reminders (fire_at)
  WHERE sent_at IS NULL;

CREATE TABLE IF NOT EXISTS backups (
  id         BIGSERIAL   PRIMARY KEY,
  payload    JSONB       NOT NULL,
  size_bytes INT         NOT NULL,
  note       TEXT        NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS backups_created_idx ON backups (created_at DESC);
