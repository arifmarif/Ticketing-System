-- Sistem Ticketing IT Support - database schema
-- Source of entities: design doc §7.3 (Tiket, Aktivitas, Komentar, Lampiran, Pengguna)
-- Task 2 scope: Tiket + Aktivitas. Task 6 adds: Komentar. Task 7 adds: Lampiran. Pengguna DDL in later tasks.

CREATE TABLE IF NOT EXISTS tiket (
    id BIGSERIAL PRIMARY KEY,
    nomor_tiket VARCHAR(20) NOT NULL,
    judul VARCHAR(120) NOT NULL,
    deskripsi TEXT NOT NULL,
    kategori VARCHAR(50) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'Baru',
    dampak VARCHAR(50),
    urgensi_awal VARCHAR(20) NOT NULL,
    urgensi_triage VARCHAR(20),
    prioritas VARCHAR(20) NOT NULL DEFAULT 'Belum ditentukan',
    lokasi VARCHAR(120),
    penanggung_jawab VARCHAR(120),
    created_by VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    first_assigned_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ,
    tenggat TIMESTAMPTZ,
    cancelled_reason TEXT,
    reopen_reason TEXT,
    duplicate_of_ticket_id VARCHAR(20),
    design_output_type VARCHAR(120),
    design_purpose TEXT,
    design_size_format VARCHAR(120),
    design_final_text TEXT,
    design_materials TEXT,
    design_brief_status VARCHAR(50),
    design_draft_version INT,
    CONSTRAINT tiket_nomor_tiket_key UNIQUE (nomor_tiket)
);

CREATE INDEX IF NOT EXISTS tiket_status_idx ON tiket (status);

CREATE TABLE IF NOT EXISTS aktivitas (
    id BIGSERIAL PRIMARY KEY,
    ticket_id VARCHAR(20) NOT NULL,
    actor VARCHAR(120) NOT NULL,
    type VARCHAR(50) NOT NULL,
    "before" JSONB,
    "after" JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT aktivitas_ticket_fkey
        FOREIGN KEY (ticket_id) REFERENCES tiket (nomor_tiket) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS aktivitas_ticket_created_idx ON aktivitas (ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS komentar (
    id BIGSERIAL PRIMARY KEY,
    ticket_id VARCHAR(20) NOT NULL,
    author_id VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    visibility VARCHAR(20) NOT NULL DEFAULT 'public',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attachment_ids JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT komentar_ticket_fkey
        FOREIGN KEY (ticket_id) REFERENCES tiket (nomor_tiket) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS komentar_ticket_created_idx ON komentar (ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lampiran (
    id VARCHAR(64) PRIMARY KEY,
    ticket_id VARCHAR(20) NOT NULL,
    uploaded_by VARCHAR(120) NOT NULL,
    original_file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes BIGINT NOT NULL,
    storage_key VARCHAR(255) NOT NULL,
    visibility VARCHAR(20) NOT NULL DEFAULT 'public',
    validation_status VARCHAR(30) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT lampiran_ticket_fkey
        FOREIGN KEY (ticket_id) REFERENCES tiket (nomor_tiket) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS lampiran_ticket_created_idx ON lampiran (ticket_id, created_at DESC);
