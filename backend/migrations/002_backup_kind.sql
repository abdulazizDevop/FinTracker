-- Zaxira turi: avtomatik yoki qo'lda.
--
-- Avtomatik nusxalar tez-tez keladi (ilovada o'zgarish bo'lgan sayin), qo'lda
-- bosilganlari kam. Ularni ajratmasak, avtomatiklari jadvalni to'ldirib
-- yuboradi va «kechagi holat» ni tiklab bo'lmay qoladi.

ALTER TABLE backups
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'manual';

CREATE INDEX IF NOT EXISTS backups_kind_created_idx
  ON backups (kind, created_at DESC);
