CREATE TABLE rag.chunks (
    id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    document_id     BIGINT NOT NULL REFERENCES rag.documents(id) ON DELETE CASCADE,
    chunk_index     INT NOT NULL,
    heading     TEXT NOT NULL,
    content     TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (document_id, chunk_index)
);