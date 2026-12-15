-- Hazards a skater flags alongside the grade (tester feedback, Dec 2026), comma separated:
-- cracks, ridges, thin, open_water, snow. NULL when none were flagged.
ALTER TABLE reports ADD COLUMN hazards TEXT;
