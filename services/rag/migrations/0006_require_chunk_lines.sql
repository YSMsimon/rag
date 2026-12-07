ALTER TABLE rag.chunks
    ALTER COLUMN start_line SET NOT NULL,
    ALTER COLUMN end_line SET NOT NULL;

    