CREATE TABLE rag.chunk_embeddings (
    chunk_id BIGINT NOT NULL REFERENCES rag.chunks(id) ON DELETE CASCADE,
    model TEXT NOT NULL,
    dimensions INT NOT NULL,
    embedding REAL[] NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (chunk_id, model, dimensions),
    CHECK (cardinality(embedding) = dimensions)
);