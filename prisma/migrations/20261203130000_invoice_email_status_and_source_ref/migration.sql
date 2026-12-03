-- Invoice email delivery tracking (so a failed send is visible and retried) and an idempotency
-- reference to the Stripe checkout session / Stripe invoice that produced the invoice.
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "locale" VARCHAR(5) NOT NULL DEFAULT 'sk';
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "source_ref" VARCHAR(255);
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "email_sent_at" TIMESTAMP(3);
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "email_attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "email_last_attempt_at" TIMESTAMP(3);
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "email_last_error" VARCHAR(500);

CREATE UNIQUE INDEX IF NOT EXISTS "invoices_source_ref_key" ON "invoices"("source_ref");
