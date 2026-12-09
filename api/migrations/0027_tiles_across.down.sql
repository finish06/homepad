-- 0027_tiles_across.down.sql — reverse of 0027_tiles_across.up.sql.
-- grid_width was kept in step, so each box keeps its nearest span.
-- Run by hand (the runner never runs downs). It deletes its own
-- schema_migrations row, so a later 18.18.0 boot adds the column back.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_tiles_across_check;
ALTER TABLE categories DROP COLUMN IF EXISTS tiles_across;
DELETE FROM schema_migrations WHERE name = '0027_tiles_across.up.sql';
