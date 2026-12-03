-- STK and EK (periodic technical / emission inspections) renew from the completion date,
-- not the previous due date: in Slovakia the new validity runs from the day the inspection
-- is passed. Completing one early must therefore move the next term forward by the same amount.
-- Insurance (pzp, comprehensive_insurance) intentionally stays FIXED_INTERVAL — its term is
-- anchored to the policy date regardless of when it is renewed.
UPDATE "event_templates"
SET "recurrence_type" = 'AFTER_COMPLETION', "updated_at" = now()
WHERE "key" IN ('stk', 'ek');

-- Fix events already activated from these templates that still carry the old default.
UPDATE "recurring_events"
SET "recurrence_type" = 'AFTER_COMPLETION', "updated_at" = now()
WHERE "recurrence_type" = 'FIXED_INTERVAL'
  AND "template_id" IN (SELECT "id" FROM "event_templates" WHERE "key" IN ('stk', 'ek'));
