ALTER TABLE rag.chunks ADD COLUMN token_count INT NOT NULL DEFAULT 0;

CREATE TABLE rag.chunk_terms (
  term  TEXT NOT NULL,
  chunk_id  BIGINT NOT NULL REFERENCES rag.chunks(id) ON DELETE CASCADE,
  tf       INT NOT NULL,
  PRIMARY KEY   (term, chunk_id)  
);

CREATE INDEX chunk_terms_chunk_id_idx ON rag.chunk_terms (chunk_id);
