-- Public skater pages: each member gets a short random id for links (#skater=<id>),
-- so the internal account id never shows in the app.
ALTER TABLE friends ADD COLUMN public_id TEXT;
UPDATE friends SET public_id = lower(hex(randomblob(5))) WHERE public_id IS NULL;
CREATE UNIQUE INDEX friends_public_id ON friends (public_id) WHERE public_id IS NOT NULL;
