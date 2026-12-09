-- 0027_tiles_across.up.sql — SPEC-box-layout-fill §5: a box's width setting
-- becomes "tiles across", the most tiles in one row: 0 = Auto, 1–6.
-- grid_width (the 12-column span) stays, kept in step by the API, so 18.17.0
-- still runs on this database after a rollback (§5.6).
--
--   span 3 → 2   span 4 → 3   span 6 → 4   span 12 → 0 (Auto)
--
-- The two column defaults are out of step on purpose (tiles_across 0,
-- grid_width 6): a box 18.17.0 creates after a rollback is Half there, and
-- reads back as 4 here. So every insert 18.18.0 makes names both columns
-- (AC-066, category_inserts_test.go).
--
-- The runner records each file and runs it once. The mapping is still guarded
-- (it runs only in the batch that adds the CHECK), so a re-run after a lost
-- record never remaps a later choice.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS tiles_across INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'categories_tiles_across_check'
          AND conrelid = 'categories'::regclass
    ) THEN
        UPDATE categories
           SET tiles_across = CASE grid_width
                   WHEN 3 THEN 2
                   WHEN 4 THEN 3
                   WHEN 6 THEN 4
                   ELSE 0
               END
         WHERE tiles_across IS NULL;
        ALTER TABLE categories ALTER COLUMN tiles_across SET DEFAULT 0;
        ALTER TABLE categories ALTER COLUMN tiles_across SET NOT NULL;
        ALTER TABLE categories
            ADD CONSTRAINT categories_tiles_across_check
            CHECK (tiles_across BETWEEN 0 AND 6);
    END IF;
END $$;
