ALTER TABLE rag.chunks
    ADD COLUMN start_line INT,
    ADD COLUMN end_line INT,
    ADD CONSTRAINT chunks_lines_in_order CHECK (start_line <= end_line);