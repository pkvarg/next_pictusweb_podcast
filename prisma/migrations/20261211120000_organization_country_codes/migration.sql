-- Organisations store their country as a two-letter code since signup switched to a
-- dropdown (2026-11-02). Older rows hold the country typed as a word, or nothing at all.
-- The STK/EK check links and the country-specific event templates need the code.

-- Typed-out Slovakia becomes the code.
UPDATE "organizations"
SET "country" = 'SK', "updated_at" = now()
WHERE lower(btrim("country")) IN ('sk', 'slovensko', 'slovakia', 'slovenská republika', 'slovenska republika');

-- Organisations that never gave a country are assumed Slovak: FleetSync and PicDocs
-- have only been sold in Slovakia.
UPDATE "organizations"
SET "country" = 'SK', "updated_at" = now()
WHERE "country" IS NULL OR btrim("country") = '';
