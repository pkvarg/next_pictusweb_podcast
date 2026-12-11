-- Vehicle details that can be filled from a register lookup by plate (overenie.digital),
-- plus the tyre size, which no lookup returns and the user types in.
-- register_checked_at records when a lookup last answered for the vehicle.
ALTER TABLE "my_vehicles"
  ADD COLUMN "first_registration_year" INTEGER,
  ADD COLUMN "color" VARCHAR(60),
  ADD COLUMN "body_type" VARCHAR(80),
  ADD COLUMN "vehicle_kind" VARCHAR(160),
  ADD COLUMN "category" VARCHAR(10),
  ADD COLUMN "gearbox" VARCHAR(40),
  ADD COLUMN "engine_ccm" INTEGER,
  ADD COLUMN "power_kw" INTEGER,
  ADD COLUMN "seats" INTEGER,
  ADD COLUMN "doors" INTEGER,
  ADD COLUMN "max_weight_kg" INTEGER,
  ADD COLUMN "tyre_size" VARCHAR(40),
  ADD COLUMN "register_checked_at" TIMESTAMP(3);
