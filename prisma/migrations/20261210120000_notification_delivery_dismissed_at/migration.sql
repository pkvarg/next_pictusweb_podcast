-- In-app inbox: "delete" hides the delivery instead of removing the row. A removed row was
-- recreated by the planner (dedupe key missing) and the same reminder was sent again.
ALTER TABLE "notification_deliveries" ADD COLUMN IF NOT EXISTS "dismissed_at" TIMESTAMP(3);
