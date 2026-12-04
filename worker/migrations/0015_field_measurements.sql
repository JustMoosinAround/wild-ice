-- Optional field measurements on a report, for the ice model: thickness of clear and white
-- ice, snow on the ice, water temperature near shore, and how far freeze-up has got.
-- Stored metric; the form takes inches and degrees F.
ALTER TABLE reports ADD COLUMN ice_cm REAL;
ALTER TABLE reports ADD COLUMN white_ice_cm REAL;
ALTER TABLE reports ADD COLUMN snow_cm REAL;
ALTER TABLE reports ADD COLUMN water_c REAL;
ALTER TABLE reports ADD COLUMN stage TEXT;  -- open | edges | partial | full
