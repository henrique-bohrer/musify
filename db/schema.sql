-- Musify — Schema Relacional PostgreSQL + Row Level Security (RLS)
-- Baseado em arquitetura_t_cnica_e_schema_de_banco_de_dados.md

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ==========================================
-- 1. ENUMS
-- ==========================================
CREATE TYPE media_type AS ENUM ('music', 'podcast_episode', 'audiobook_chapter');
CREATE TYPE collection_type AS ENUM ('album', 'single', 'podcast_show', 'audiobook');
CREATE TYPE creator_role AS ENUM ('artist', 'podcaster', 'author', 'narrator');

-- ==========================================
-- 2. PERFIS DE USUÁRIO
-- ==========================================
CREATE TABLE profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
    avatar_url TEXT,
    preferred_visualizer TEXT DEFAULT 'wave' CHECK (preferred_visualizer IN ('wave', 'bars', 'orb')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 3. CRIADORES
-- ==========================================
CREATE TABLE creators (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    role creator_role NOT NULL,
    bio TEXT,
    image_url TEXT,
    verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 4. COLEÇÕES
-- ==========================================
CREATE TABLE collections (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    creator_id UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    type collection_type NOT NULL,
    description TEXT,
    cover_url TEXT NOT NULL,
    dominant_color VARCHAR(7) CHECK (dominant_color ~ '^#[0-9A-Fa-f]{6}$'),
    release_date DATE,
    language VARCHAR(10) DEFAULT 'pt-BR',
    is_explicit BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 5. ITENS DE MÍDIA
-- ==========================================
CREATE TABLE media_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    creator_id UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type media_type NOT NULL,
    track_number INT NOT NULL DEFAULT 1,
    duration_seconds INT NOT NULL CHECK (duration_seconds > 0),
    audio_url TEXT NOT NULL,
    video_url TEXT,
    cover_url TEXT,
    description TEXT,
    play_count BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_audio_url CHECK (audio_url ~ '^(https://|/)'),
    CONSTRAINT valid_video_url CHECK (video_url IS NULL OR video_url ~ '^(https://|/)')
);

-- ==========================================
-- 6. LETRAS SINCRONIZADAS
-- ==========================================
CREATE TABLE synchronized_lyrics (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    media_item_id UUID UNIQUE NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    language VARCHAR(10) DEFAULT 'pt-BR',
    is_synced BOOLEAN NOT NULL DEFAULT TRUE,
    lines JSONB NOT NULL,
    source_attribution TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 7. CAPÍTULOS INTERNOS
-- ==========================================
CREATE TABLE media_chapters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    media_item_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    start_seconds INT NOT NULL CHECK (start_seconds >= 0),
    end_seconds INT CHECK (end_seconds IS NULL OR end_seconds > start_seconds),
    chapter_order INT NOT NULL
);

-- ==========================================
-- 8. PLAYLISTS DO USUÁRIO
-- ==========================================
CREATE TABLE playlists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
    description TEXT,
    cover_url TEXT,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE playlist_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    playlist_id UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    media_item_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    position INT NOT NULL,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (playlist_id, media_item_id)
);

-- ==========================================
-- 9. PROGRESSO DE REPRODUÇÃO
-- ==========================================
CREATE TABLE user_playback_progress (
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_item_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    position_seconds INT NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
    playback_rate NUMERIC(3,2) NOT NULL DEFAULT 1.00 CHECK (playback_rate BETWEEN 0.50 AND 3.00),
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    last_played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, media_item_id)
);

-- ==========================================
-- 10. MARCADORES (BOOKMARKS)
-- ==========================================
CREATE TABLE user_bookmarks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_item_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    timestamp_seconds INT NOT NULL CHECK (timestamp_seconds >= 0),
    note TEXT CHECK (char_length(note) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- 11. ÍNDICES
-- ==========================================
CREATE INDEX idx_media_items_collection ON media_items(collection_id, track_number);
CREATE INDEX idx_media_items_type ON media_items(type);
CREATE INDEX idx_media_items_title_trgm ON media_items USING gin (title gin_trgm_ops);
CREATE INDEX idx_collections_title_trgm ON collections USING gin (title gin_trgm_ops);
CREATE INDEX idx_progress_user_recent ON user_playback_progress(user_id, last_played_at DESC);
CREATE INDEX idx_chapters_media ON media_chapters(media_item_id, start_seconds);

-- ==========================================
-- 12. ROW LEVEL SECURITY (ANTI-IDOR)
-- ==========================================
ALTER TABLE user_playback_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE playlists ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own progress"
ON user_playback_progress
FOR ALL
USING (user_id = current_setting('app.current_user_id', true)::uuid)
WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

CREATE POLICY "Users manage own bookmarks"
ON user_bookmarks
FOR ALL
USING (user_id = current_setting('app.current_user_id', true)::uuid)
WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

CREATE POLICY "Read public or own playlists"
ON playlists
FOR SELECT
USING (is_public = TRUE OR user_id = current_setting('app.current_user_id', true)::uuid);

CREATE POLICY "Modify own playlists"
ON playlists
FOR ALL
USING (user_id = current_setting('app.current_user_id', true)::uuid)
WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);
