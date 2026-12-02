-- Tubwiggles — Initial PostgreSQL & Supabase Schema
-- 18 Tables, 4 Security-Barrier Definer Views, 13 private helpers, 10 Triggers,
-- 16 public RPCs (14 authenticated + 2 service_role), RLS, 3 Storage Buckets, Realtime.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;

-- =============================================================================
-- 1. TABLES (18)
-- =============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  handle text UNIQUE NOT NULL CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  avatar_url text CHECK (avatar_url IS NULL OR avatar_url ~ '^(https?://|/images/)'),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  home_area text NOT NULL DEFAULT 'Marina Bay' CHECK (char_length(home_area) <= 80),
  preferred_pace_sec_per_km int CHECK (preferred_pace_sec_per_km BETWEEN 150 AND 1200),
  preferred_distance_km numeric(5,2) CHECK (preferred_distance_km BETWEEN 1 AND 200),
  unit_preference text NOT NULL DEFAULT 'km' CHECK (unit_preference IN ('km', 'mi')),
  dm_privacy text NOT NULL DEFAULT 'connections' CHECK (dm_privacy IN ('anyone', 'connections', 'mutual_follows', 'nobody')),
  theme_preference text NOT NULL DEFAULT 'system' CHECK (theme_preference IN ('system', 'light', 'dark')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_follows (
  follower_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX idx_user_follows_following ON public.user_follows (following_id);

CREATE TABLE public.user_blocks (
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_user_blocks_blocked ON public.user_blocks (blocked_id);

CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('user', 'run', 'club', 'message', 'recap')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('spam', 'harassment', 'unsafe_meetup', 'inappropriate_content', 'other')),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  tagline text NOT NULL DEFAULT '' CHECK (char_length(tagline) <= 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  home_area text NOT NULL CHECK (char_length(trim(home_area)) BETWEEN 1 AND 80),
  city text NOT NULL DEFAULT 'Singapore' CHECK (char_length(city) <= 80),
  cover_image_url text CHECK (cover_image_url IS NULL OR cover_image_url ~ '^(https?://|/images/)'),
  join_policy text NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open', 'approval')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.club_members (
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'pacer', 'member')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX idx_club_members_user_status ON public.club_members (user_id, status);
CREATE INDEX idx_club_members_club_status ON public.club_members (club_id, status);

CREATE TABLE public.run_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  recurrence_freq text NOT NULL CHECK (recurrence_freq IN ('weekly', 'biweekly')),
  day_of_week int NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time_local text NOT NULL CHECK (start_time_local ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone text NOT NULL DEFAULT 'Asia/Singapore',
  anchor_date date NOT NULL,
  duration_est_min int NOT NULL DEFAULT 60 CHECK (duration_est_min BETWEEN 10 AND 720),
  distance_km numeric(5,2) NOT NULL CHECK (distance_km > 0 AND distance_km <= 250),
  target_pace_sec_per_km int NOT NULL CHECK (target_pace_sec_per_km BETWEEN 150 AND 1200),
  meeting_point_name text NOT NULL CHECK (char_length(trim(meeting_point_name)) BETWEEN 1 AND 160),
  meeting_point_notes text NOT NULL DEFAULT '' CHECK (char_length(meeting_point_notes) <= 1000),
  area text NOT NULL CHECK (char_length(trim(area)) BETWEEN 1 AND 80),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  route_polyline jsonb CHECK (
    route_polyline IS NULL OR (
      jsonb_typeof(route_polyline) = 'array'
      AND jsonb_array_length(route_polyline) <= 400
      AND octet_length(route_polyline::text) <= 32768
    )
  ),
  elevation_gain_m int NOT NULL DEFAULT 0 CHECK (elevation_gain_m >= 0),
  max_capacity int CHECK (max_capacity IS NULL OR max_capacity > 0),
  tags text[] NOT NULL DEFAULT '{}' CHECK (
    tags <@ ARRAY[
      'bag_drop', 'hydration', 'post_run_social', 'beginner_friendly',
      'track_intervals', 'trail', 'night_lights'
    ]::text[]
  ),
  default_pace_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_paused boolean NOT NULL DEFAULT false,
  materialized_through date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_run_series_club_paused ON public.run_series (club_id, is_paused);

CREATE TABLE public.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  run_type text NOT NULL CHECK (run_type IN ('casual', 'club')),
  club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  series_id uuid REFERENCES public.run_series(id) ON DELETE SET NULL,
  series_occurrence_date date,
  is_series_override boolean NOT NULL DEFAULT false,
  host_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  starts_at timestamptz NOT NULL,
  duration_est_min int NOT NULL DEFAULT 60 CHECK (duration_est_min BETWEEN 10 AND 720),
  distance_km numeric(5,2) NOT NULL CHECK (distance_km > 0 AND distance_km <= 250),
  target_pace_sec_per_km int NOT NULL CHECK (target_pace_sec_per_km BETWEEN 150 AND 1200),
  meeting_point_name text NOT NULL CHECK (char_length(trim(meeting_point_name)) BETWEEN 1 AND 160),
  meeting_point_notes text NOT NULL DEFAULT '' CHECK (char_length(meeting_point_notes) <= 1000),
  area text NOT NULL CHECK (char_length(trim(area)) BETWEEN 1 AND 80),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  route_polyline jsonb CHECK (
    route_polyline IS NULL OR (
      jsonb_typeof(route_polyline) = 'array'
      AND jsonb_array_length(route_polyline) <= 400
      AND octet_length(route_polyline::text) <= 32768
    )
  ),
  elevation_gain_m int NOT NULL DEFAULT 0 CHECK (elevation_gain_m >= 0),
  max_capacity int CHECK (max_capacity IS NULL OR max_capacity > 0),
  requires_host_approval boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}' CHECK (
    tags <@ ARRAY[
      'bag_drop', 'hydration', 'post_run_social', 'beginner_friendly',
      'track_intervals', 'trail', 'night_lights'
    ]::text[]
  ),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (run_type = 'casual' OR requires_host_approval = false),
  CHECK (run_type <> 'casual' OR club_id IS NULL),
  UNIQUE (series_id, series_occurrence_date)
);
CREATE INDEX idx_runs_status_starts ON public.runs (status, starts_at);
CREATE INDEX idx_runs_club_starts ON public.runs (club_id, starts_at);
CREATE INDEX idx_runs_area ON public.runs (area);

CREATE TABLE public.run_pace_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 60),
  pace_sec_per_km int NOT NULL CHECK (pace_sec_per_km BETWEEN 150 AND 1200),
  pace_range_label text NOT NULL CHECK (char_length(trim(pace_range_label)) BETWEEN 1 AND 40),
  pacer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  max_capacity int CHECK (max_capacity IS NULL OR max_capacity > 0),
  sort_order int NOT NULL DEFAULT 0
);
CREATE INDEX idx_run_pace_groups_run_sort ON public.run_pace_groups (run_id, sort_order);

CREATE TABLE public.run_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pace_group_id uuid REFERENCES public.run_pace_groups(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('going', 'waitlisted', 'pending_approval', 'cancelled')),
  waitlisted_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, user_id)
);
CREATE INDEX idx_run_rsvps_run_status_fifo ON public.run_rsvps (run_id, status, waitlisted_at, id);
CREATE INDEX idx_run_rsvps_pace_group_status ON public.run_rsvps (pace_group_id, status);
CREATE INDEX idx_run_rsvps_user_status ON public.run_rsvps (user_id, status);

CREATE TABLE public.run_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  is_announcement boolean NOT NULL DEFAULT false,
  is_pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_run_messages_run_pin_created ON public.run_messages (run_id, is_pinned DESC, created_at ASC);
ALTER TABLE public.run_messages REPLICA IDENTITY FULL;

CREATE TABLE public.run_recaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 1000),
  photo_urls text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photo_urls) <= 4),
  actual_distance_km numeric(5,2) CHECK (actual_distance_km IS NULL OR actual_distance_km > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_run_recaps_run_created ON public.run_recaps (run_id, created_at DESC);

CREATE TABLE public.recap_kudos (
  recap_id uuid NOT NULL REFERENCES public.run_recaps(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recap_id, user_id)
);

CREATE TABLE public.dm_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_a uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  participant_b uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (participant_a < participant_b),
  UNIQUE (participant_a, participant_b)
);
CREATE INDEX idx_dm_threads_a_last ON public.dm_threads (participant_a, last_message_at DESC);
CREATE INDEX idx_dm_threads_b_last ON public.dm_threads (participant_b, last_message_at DESC);

CREATE TABLE public.dm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_dm_messages_thread_created ON public.dm_messages (thread_id, created_at ASC);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (
    type IN (
      'rsvp_waitlisted', 'waitlist_promoted', 'rsvp_request', 'rsvp_approved',
      'announcement', 'club_join_request', 'club_approved', 'new_dm',
      'new_follower', 'recap_kudos', 'run_cancelled', 'run_schedule_changed'
    )
  ),
  title text NOT NULL,
  body text NOT NULL,
  link_url text NOT NULL DEFAULT '/',
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user_read_created ON public.notifications (user_id, read, created_at DESC);
CREATE INDEX idx_notifications_dedup ON public.notifications (user_id, actor_id, type, link_url, created_at DESC);

CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text UNIQUE NOT NULL CHECK (
    endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/.+'
  ),
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_push_subscriptions_user ON public.push_subscriptions (user_id);

CREATE TABLE public.push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_ids uuid[] NOT NULL CHECK (cardinality(target_user_ids) BETWEEN 1 AND 20),
  type text NOT NULL CHECK (
    type IN (
      'rsvp_waitlisted', 'waitlist_promoted', 'rsvp_request', 'rsvp_approved',
      'announcement', 'club_join_request', 'club_approved', 'new_dm',
      'new_follower', 'recap_kudos', 'run_cancelled', 'run_schedule_changed'
    )
  ),
  title text NOT NULL,
  body text NOT NULL,
  link_url text NOT NULL DEFAULT '/',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_push_outbox_created ON public.push_outbox (created_at);

-- =============================================================================
-- 2. PRIVATE SCHEMA INTERNAL HELPERS (13)
-- =============================================================================

CREATE OR REPLACE FUNCTION private.is_club_owner(p_club_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_club_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.club_members cm
      WHERE cm.club_id = p_club_id
        AND cm.user_id = p_user_id
        AND cm.role = 'owner'
        AND cm.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION private.is_club_captain(p_club_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_club_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.club_members cm
      WHERE cm.club_id = p_club_id
        AND cm.user_id = p_user_id
        AND cm.role IN ('owner', 'admin')
        AND cm.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION private.is_active_club_member(p_club_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_club_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.club_members cm
      WHERE cm.club_id = p_club_id
        AND cm.user_id = p_user_id
        AND cm.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION private.is_going_on_run(p_run_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_run_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.run_rsvps rr
      WHERE rr.run_id = p_run_id
        AND rr.user_id = p_user_id
        AND rr.status = 'going'
    );
$$;

CREATE OR REPLACE FUNCTION private.is_active_run_pacer(p_run_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_run_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.runs r
      JOIN public.run_pace_groups pg ON pg.run_id = r.id
      JOIN public.club_members cm
        ON cm.club_id = r.club_id
        AND cm.user_id = p_user_id
        AND cm.status = 'active'
        AND cm.role IN ('owner', 'admin', 'pacer')
      WHERE r.id = p_run_id
        AND pg.pacer_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION private.has_user_block(p_user_a uuid, p_user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_a IS NOT NULL
    AND p_user_b IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.user_blocks ub
      WHERE (ub.blocker_id = p_user_a AND ub.blocked_id = p_user_b)
         OR (ub.blocker_id = p_user_b AND ub.blocked_id = p_user_a)
    );
$$;

CREATE OR REPLACE FUNCTION private.is_open_run(p_run_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.runs r
    WHERE r.id = p_run_id
      AND (r.run_type = 'club' OR NOT r.requires_host_approval)
  );
$$;

CREATE OR REPLACE FUNCTION private.can_view_run_details(p_run_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.runs r
    WHERE r.id = p_run_id
      AND (
        r.run_type = 'club'
        OR NOT r.requires_host_approval
        OR (
          p_user_id IS NOT NULL AND (
            r.host_id = p_user_id
            OR private.is_going_on_run(r.id, p_user_id)
            OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, p_user_id))
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.can_moderate_recap_object(p_object_name text, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_object_name IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.run_recaps rr
      JOIN public.runs r ON r.id = rr.run_id
      WHERE rr.author_id::text = (storage.foldername(p_object_name))[1]
        AND p_object_name = ANY(rr.photo_urls)
        AND (
          (r.run_type = 'casual' AND r.host_id = p_user_id)
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, p_user_id))
        )
    );
$$;

CREATE OR REPLACE FUNCTION private.can_dm_user(p_sender uuid, p_recipient uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_privacy text;
  v_a uuid;
  v_b uuid;
  v_is_mutual boolean;
  v_shared_club boolean;
  v_shared_run boolean;
BEGIN
  IF p_sender IS NULL OR p_recipient IS NULL THEN
    RETURN 'privacy_restricted';
  END IF;
  IF p_sender = p_recipient THEN
    RETURN 'self';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE blocker_id = p_sender AND blocked_id = p_recipient
  ) THEN
    RETURN 'blocked_by_viewer';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE blocker_id = p_recipient AND blocked_id = p_sender
  ) THEN
    RETURN 'blocked_by_target';
  END IF;

  v_a := LEAST(p_sender, p_recipient);
  v_b := GREATEST(p_sender, p_recipient);
  IF EXISTS (
    SELECT 1 FROM public.dm_threads
    WHERE participant_a = v_a AND participant_b = v_b
  ) THEN
    RETURN 'ok';
  END IF;

  SELECT dm_privacy INTO v_privacy
  FROM public.profiles
  WHERE id = p_recipient;

  IF v_privacy IS NULL OR v_privacy = 'nobody' THEN
    RETURN 'privacy_restricted';
  END IF;
  IF v_privacy = 'anyone' THEN
    RETURN 'ok';
  END IF;

  v_is_mutual := EXISTS (
    SELECT 1 FROM public.user_follows WHERE follower_id = p_sender AND following_id = p_recipient
  ) AND EXISTS (
    SELECT 1 FROM public.user_follows WHERE follower_id = p_recipient AND following_id = p_sender
  );

  IF v_is_mutual THEN
    RETURN 'ok';
  END IF;
  IF v_privacy = 'mutual_follows' THEN
    RETURN 'privacy_restricted';
  END IF;

  v_shared_club := EXISTS (
    SELECT 1
    FROM public.club_members cm1
    JOIN public.club_members cm2 ON cm1.club_id = cm2.club_id
    WHERE cm1.user_id = p_sender AND cm1.status = 'active'
      AND cm2.user_id = p_recipient AND cm2.status = 'active'
  );
  IF v_shared_club THEN
    RETURN 'ok';
  END IF;

  v_shared_run := EXISTS (
    SELECT 1
    FROM public.run_rsvps r1
    JOIN public.run_rsvps r2 ON r1.run_id = r2.run_id
    WHERE r1.user_id = p_sender AND r1.status = 'going'
      AND r2.user_id = p_recipient AND r2.status = 'going'
  );
  IF v_shared_run THEN
    RETURN 'ok';
  END IF;

  RETURN 'privacy_restricted';
END;
$$;
REVOKE EXECUTE ON FUNCTION private.can_dm_user(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.enqueue_push_outbox(
  p_recipient_ids uuid[],
  p_type text,
  p_title text,
  p_body text,
  p_link_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_subscribed uuid[];
  v_len int;
  v_idx int := 1;
  v_chunk uuid[];
BEGIN
  IF p_recipient_ids IS NULL OR cardinality(p_recipient_ids) = 0 THEN
    RETURN;
  END IF;

  SELECT array_agg(DISTINCT u.id)
  INTO v_subscribed
  FROM unnest(p_recipient_ids) AS u(id)
  WHERE u.id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = u.id
    );

  IF v_subscribed IS NULL OR cardinality(v_subscribed) = 0 THEN
    RETURN;
  END IF;

  v_len := cardinality(v_subscribed);
  WHILE v_idx <= v_len LOOP
    v_chunk := v_subscribed[v_idx : LEAST(v_idx + 19, v_len)];
    INSERT INTO public.push_outbox (target_user_ids, type, title, body, link_url)
    VALUES (v_chunk, p_type, p_title, p_body, COALESCE(p_link_url, '/'));
    v_idx := v_idx + 20;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.enqueue_push_outbox(uuid[], text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.promote_waitlisted_for_run(
  p_run_id uuid,
  p_preferred_pace_group_id uuid DEFAULT NULL,
  p_max_promotions int DEFAULT 1
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_run public.runs%ROWTYPE;
  v_total_going int;
  v_promoted int := 0;
  v_cand record;
  v_pg_cap int;
  v_pg_going int;
BEGIN
  SELECT * INTO v_run FROM public.runs WHERE id = p_run_id;
  IF NOT FOUND OR v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RETURN 0;
  END IF;

  LOOP
    EXIT WHEN p_max_promotions IS NOT NULL AND v_promoted >= p_max_promotions;

    SELECT COUNT(*) INTO v_total_going
    FROM public.run_rsvps
    WHERE run_id = p_run_id AND status = 'going';

    EXIT WHEN v_run.max_capacity IS NOT NULL AND v_total_going >= v_run.max_capacity;

    v_cand := NULL;
    FOR v_cand IN
      SELECT rr.*
      FROM public.run_rsvps rr
      WHERE rr.run_id = p_run_id
        AND rr.status = 'waitlisted'
      ORDER BY
        CASE
          WHEN p_preferred_pace_group_id IS NOT NULL AND rr.pace_group_id = p_preferred_pace_group_id THEN 0
          ELSE 1
        END,
        rr.waitlisted_at ASC NULLS LAST,
        rr.id ASC
    LOOP
      IF v_run.run_type = 'casual' AND private.has_user_block(v_run.host_id, v_cand.user_id) THEN
        CONTINUE;
      END IF;

      IF v_cand.pace_group_id IS NOT NULL THEN
        SELECT max_capacity INTO v_pg_cap
        FROM public.run_pace_groups
        WHERE id = v_cand.pace_group_id AND run_id = p_run_id;

        IF v_pg_cap IS NOT NULL THEN
          SELECT COUNT(*) INTO v_pg_going
          FROM public.run_rsvps
          WHERE run_id = p_run_id
            AND pace_group_id = v_cand.pace_group_id
            AND status = 'going';
          IF v_pg_going >= v_pg_cap THEN
            CONTINUE;
          END IF;
        END IF;
      END IF;

      UPDATE public.run_rsvps
      SET status = 'going', waitlisted_at = NULL, updated_at = now()
      WHERE id = v_cand.id;

      INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
      VALUES (
        v_cand.user_id,
        NULL,
        'waitlist_promoted',
        'You''re off the waitlist!',
        'A spot opened up for ' || v_run.title || '. You are now confirmed.',
        '/runs/' || v_run.slug
      );

      PERFORM private.enqueue_push_outbox(
        ARRAY[v_cand.user_id],
        'waitlist_promoted',
        'You''re off the waitlist!',
        'A spot opened up for ' || v_run.title || '. You are now confirmed.',
        '/runs/' || v_run.slug
      );

      v_promoted := v_promoted + 1;
      EXIT;
    END LOOP;

    EXIT WHEN NOT FOUND OR v_cand.id IS NULL;
  END LOOP;

  RETURN v_promoted;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.promote_waitlisted_for_run(uuid, uuid, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.validate_run_series_config(
  p_club_id uuid,
  p_timezone text,
  p_max_capacity int,
  p_default_pace_groups jsonb
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_elem jsonb;
  v_pg_cap int;
  v_pacer_text text;
BEGIN
  IF p_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_timezone_names WHERE name = p_timezone
  ) THEN
    RAISE EXCEPTION 'Invalid IANA timezone: %', COALESCE(p_timezone, '<null>');
  END IF;

  IF p_default_pace_groups IS NULL OR jsonb_typeof(p_default_pace_groups) <> 'array' THEN
    RAISE EXCEPTION 'default_pace_groups must be a JSON array';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_default_pace_groups) LOOP
    IF NULLIF(trim(COALESCE(v_elem->>'label', '')), '') IS NULL THEN
      RAISE EXCEPTION 'Each pace group requires a label';
    END IF;
    IF COALESCE((v_elem->>'pace_sec_per_km')::int, 0) NOT BETWEEN 150 AND 1200 THEN
      RAISE EXCEPTION 'Invalid pace_sec_per_km in pace group';
    END IF;
    IF v_elem ? 'max_capacity' AND v_elem->>'max_capacity' IS NOT NULL THEN
      v_pg_cap := (v_elem->>'max_capacity')::int;
      IF v_pg_cap <= 0 THEN
        RAISE EXCEPTION 'Pace group max_capacity must be positive';
      END IF;
      IF p_max_capacity IS NOT NULL AND v_pg_cap > p_max_capacity THEN
        RAISE EXCEPTION 'Pace group capacity cannot exceed run max_capacity';
      END IF;
    END IF;
    IF v_elem ? 'pacer_id' AND NULLIF(v_elem->>'pacer_id', '') IS NOT NULL THEN
      v_pacer_text := v_elem->>'pacer_id';
      IF v_pacer_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Invalid pacer_id UUID format';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.club_members cm
        WHERE cm.club_id = p_club_id
          AND cm.user_id = v_pacer_text::uuid
          AND cm.status = 'active'
          AND cm.role IN ('owner', 'admin', 'pacer')
      ) THEN
        RAISE EXCEPTION 'Assigned pacer must be an active pacer, admin, or owner of the club';
      END IF;
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.validate_run_series_config(uuid, text, int, jsonb) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 3. SECURITY-BARRIER DEFINER VIEWS (4)
-- =============================================================================

CREATE OR REPLACE VIEW public.public_profiles
WITH (security_barrier = true, security_invoker = false) AS
SELECT
  p.id,
  p.handle,
  p.display_name,
  p.avatar_url,
  p.bio,
  p.home_area,
  p.preferred_pace_sec_per_km,
  p.preferred_distance_km,
  p.created_at,
  (SELECT COUNT(*)::int FROM public.user_follows uf WHERE uf.following_id = p.id) AS follower_count,
  (SELECT COUNT(*)::int FROM public.user_follows uf WHERE uf.follower_id = p.id) AS following_count
FROM public.profiles p;

CREATE OR REPLACE VIEW public.public_clubs
WITH (security_barrier = true, security_invoker = false) AS
SELECT
  c.id,
  c.slug,
  c.name,
  c.tagline,
  c.description,
  c.home_area,
  c.city,
  c.cover_image_url,
  c.join_policy,
  c.created_by,
  c.created_at,
  (
    SELECT COUNT(*)::int
    FROM public.club_members cm
    WHERE cm.club_id = c.id AND cm.status = 'active'
  ) AS member_count
FROM public.clubs c;

CREATE OR REPLACE VIEW public.public_runs
WITH (security_barrier = true, security_invoker = false) AS
SELECT
  r.id,
  r.slug,
  r.run_type,
  r.club_id,
  r.series_id,
  r.series_occurrence_date,
  r.is_series_override,
  r.host_id,
  r.title,
  r.description,
  r.starts_at,
  r.duration_est_min,
  r.distance_km,
  r.target_pace_sec_per_km,
  CASE
    WHEN r.run_type = 'casual' AND r.requires_host_approval
      AND NOT (auth.uid() = r.host_id OR private.is_going_on_run(r.id, auth.uid()))
    THEN 'Location shared upon approval'
    ELSE r.meeting_point_name
  END AS meeting_point_name,
  CASE
    WHEN r.run_type = 'casual' AND r.requires_host_approval
      AND NOT (auth.uid() = r.host_id OR private.is_going_on_run(r.id, auth.uid()))
    THEN ''
    ELSE r.meeting_point_notes
  END AS meeting_point_notes,
  r.area,
  CASE
    WHEN r.run_type = 'casual' AND r.requires_host_approval
      AND NOT (auth.uid() = r.host_id OR private.is_going_on_run(r.id, auth.uid()))
    THEN round(r.lat::numeric, 2)::double precision
    ELSE r.lat
  END AS lat,
  CASE
    WHEN r.run_type = 'casual' AND r.requires_host_approval
      AND NOT (auth.uid() = r.host_id OR private.is_going_on_run(r.id, auth.uid()))
    THEN round(r.lng::numeric, 2)::double precision
    ELSE r.lng
  END AS lng,
  CASE
    WHEN r.run_type = 'casual' AND r.requires_host_approval
      AND NOT (auth.uid() = r.host_id OR private.is_going_on_run(r.id, auth.uid()))
    THEN NULL
    ELSE r.route_polyline
  END AS route_polyline,
  r.elevation_gain_m,
  r.max_capacity,
  r.requires_host_approval,
  r.tags,
  r.status,
  r.cancellation_reason,
  r.created_at,
  r.updated_at,
  (
    SELECT COUNT(*)::int
    FROM public.run_rsvps rr
    WHERE rr.run_id = r.id AND rr.status = 'going'
  ) AS going_count,
  (
    SELECT COUNT(*)::int
    FROM public.run_rsvps rr
    WHERE rr.run_id = r.id AND rr.status = 'waitlisted'
  ) AS waitlist_count
FROM public.runs r;

CREATE OR REPLACE VIEW public.public_pace_groups
WITH (security_barrier = true, security_invoker = false) AS
SELECT
  pg.id,
  pg.run_id,
  pg.label,
  pg.pace_sec_per_km,
  pg.pace_range_label,
  pg.pacer_id,
  pg.max_capacity,
  pg.sort_order,
  (
    SELECT COUNT(*)::int
    FROM public.run_rsvps rr
    WHERE rr.pace_group_id = pg.id AND rr.status = 'going'
  ) AS going_count,
  (
    SELECT COUNT(*)::int
    FROM public.run_rsvps rr
    WHERE rr.pace_group_id = pg.id AND rr.status = 'waitlisted'
  ) AS waitlist_count
FROM public.run_pace_groups pg;

GRANT SELECT ON public.public_profiles, public.public_clubs, public.public_runs, public.public_pace_groups TO anon, authenticated;
REVOKE SELECT ON public.runs FROM anon;

-- =============================================================================
-- 4. TRIGGER FUNCTIONS (10)
-- =============================================================================

-- Trigger #1: handle_new_user
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_base text;
  v_handle text;
  v_display text;
BEGIN
  v_base := lower(regexp_replace(
    COALESCE(
      NEW.raw_user_meta_data->>'handle',
      NEW.raw_user_meta_data->>'full_name',
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      ''
    ),
    '[^a-z0-9_]',
    '',
    'g'
  ));
  v_base := COALESCE(NULLIF(v_base, ''), 'runner');
  v_handle := left(v_base, 23) || '_' || substr(NEW.id::text, 1, 6);
  v_display := COALESCE(
    NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', '')), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Runner'
  );

  INSERT INTO public.profiles (id, handle, display_name)
  VALUES (NEW.id, v_handle, left(v_display, 80))
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Trigger #2: handle_new_club
CREATE OR REPLACE FUNCTION public.handle_new_club()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.club_members (club_id, user_id, role, status)
  VALUES (NEW.id, NEW.created_by, 'owner', 'active')
  ON CONFLICT (club_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_club_created
  AFTER INSERT ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_club();

-- Trigger #3: enforce_club_limits_and_delete
CREATE OR REPLACE FUNCTION public.enforce_club_limits_and_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owned_count int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM public.profiles WHERE id = NEW.created_by FOR UPDATE;
    SELECT COUNT(*) INTO v_owned_count
    FROM public.club_members
    WHERE user_id = NEW.created_by
      AND role = 'owner'
      AND status = 'active';
    IF v_owned_count >= 10 THEN
      RAISE EXCEPTION 'Each runner may own at most 10 clubs';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    PERFORM 1 FROM public.clubs WHERE id = OLD.id FOR UPDATE;
    DELETE FROM public.run_series WHERE club_id = OLD.id;
    IF EXISTS (
      SELECT 1 FROM public.runs
      WHERE club_id = OLD.id
        AND status = 'scheduled'
        AND starts_at > now()
    ) THEN
      RAISE EXCEPTION 'Cancel all upcoming scheduled club runs before deleting the club';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_enforce_club_limits_and_delete
  BEFORE INSERT OR DELETE ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_club_limits_and_delete();

-- Trigger #4: enforce_club_member_invariants
CREATE OR REPLACE FUNCTION public.enforce_club_member_invariants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_other_owners int;
  v_lost_pacer_cap boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.club_id IS DISTINCT FROM OLD.club_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'club_id and user_id are immutable on club_members';
    END IF;
  END IF;

  PERFORM 1 FROM public.clubs WHERE id = OLD.club_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF OLD.role = 'owner' AND OLD.status = 'active' AND (
    TG_OP = 'DELETE' OR NEW.role <> 'owner' OR NEW.status <> 'active'
  ) THEN
    SELECT COUNT(*) INTO v_other_owners
    FROM public.club_members
    WHERE club_id = OLD.club_id
      AND user_id <> OLD.user_id
      AND role = 'owner'
      AND status = 'active';
    IF v_other_owners = 0 THEN
      RAISE EXCEPTION 'A club must retain at least one active owner';
    END IF;
  END IF;

  IF OLD.role IN ('owner', 'admin', 'pacer') AND (
    TG_OP = 'DELETE' OR NEW.role = 'member' OR NEW.status <> 'active'
  ) THEN
    v_lost_pacer_cap := true;
  END IF;

  IF v_lost_pacer_cap THEN
    PERFORM r.id
    FROM public.runs r
    WHERE r.club_id = OLD.club_id
      AND r.status = 'scheduled'
      AND r.starts_at > now()
    ORDER BY r.id ASC
    FOR UPDATE;

    PERFORM pg.id
    FROM public.run_pace_groups pg
    JOIN public.runs r ON r.id = pg.run_id
    WHERE r.club_id = OLD.club_id
      AND r.status = 'scheduled'
      AND r.starts_at > now()
      AND pg.pacer_id = OLD.user_id
    ORDER BY pg.id ASC
    FOR UPDATE;

    UPDATE public.run_pace_groups pg
    SET pacer_id = NULL
    FROM public.runs r
    WHERE pg.run_id = r.id
      AND r.club_id = OLD.club_id
      AND r.status = 'scheduled'
      AND r.starts_at > now()
      AND pg.pacer_id = OLD.user_id;

    UPDATE public.run_series rs
    SET default_pace_groups = (
      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN elem->>'pacer_id' = OLD.user_id::text
            THEN elem || jsonb_build_object('pacer_id', NULL)
            ELSE elem
          END
        ),
        '[]'::jsonb
      )
      FROM jsonb_array_elements(rs.default_pace_groups) AS elem
    ),
    updated_at = now()
    WHERE rs.club_id = OLD.club_id
      AND rs.default_pace_groups::text LIKE '%' || OLD.user_id::text || '%';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_enforce_club_member_invariants
  BEFORE UPDATE OR DELETE ON public.club_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_club_member_invariants();

-- Trigger #5: on_user_block_cleanup
CREATE OR REPLACE FUNCTION public.on_user_block_cleanup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rec record;
BEGIN
  DELETE FROM public.user_follows
  WHERE (follower_id = NEW.blocker_id AND following_id = NEW.blocked_id)
     OR (follower_id = NEW.blocked_id AND following_id = NEW.blocker_id);

  FOR v_rec IN
    SELECT r.id AS run_id, rr.id AS rsvp_id, rr.status AS old_status, rr.pace_group_id AS old_pg
    FROM public.runs r
    JOIN public.run_rsvps rr ON rr.run_id = r.id
    WHERE r.run_type = 'casual'
      AND r.status = 'scheduled'
      AND r.starts_at > now()
      AND rr.status IN ('going', 'waitlisted', 'pending_approval')
      AND (
        (r.host_id = NEW.blocker_id AND rr.user_id = NEW.blocked_id)
        OR (r.host_id = NEW.blocked_id AND rr.user_id = NEW.blocker_id)
      )
    ORDER BY r.id ASC
  LOOP
    PERFORM 1 FROM public.runs WHERE id = v_rec.run_id FOR UPDATE;
    PERFORM 1 FROM public.run_pace_groups WHERE run_id = v_rec.run_id ORDER BY id ASC FOR UPDATE;

    UPDATE public.run_rsvps
    SET status = 'cancelled', waitlisted_at = NULL, updated_at = now()
    WHERE id = v_rec.rsvp_id
      AND status IN ('going', 'waitlisted', 'pending_approval');

    IF FOUND AND v_rec.old_status = 'going' THEN
      PERFORM private.promote_waitlisted_for_run(v_rec.run_id, v_rec.old_pg, 1);
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_on_user_block_cleanup
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.on_user_block_cleanup();

-- Trigger #6: notify_on_club_member_change
CREATE OR REPLACE FUNCTION public.notify_on_club_member_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_club public.clubs%ROWTYPE;
  v_actor_handle text;
  v_captains uuid[];
  v_link text;
BEGIN
  SELECT * INTO v_club FROM public.clubs WHERE id = NEW.club_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  v_link := '/clubs/' || v_club.slug;

  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    SELECT handle INTO v_actor_handle FROM public.profiles WHERE id = NEW.user_id;

    SELECT array_agg(cm.user_id)
    INTO v_captains
    FROM public.club_members cm
    WHERE cm.club_id = NEW.club_id
      AND cm.role IN ('owner', 'admin')
      AND cm.status = 'active'
      AND cm.user_id <> NEW.user_id
      AND NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = cm.user_id
          AND n.actor_id = NEW.user_id
          AND n.type = 'club_join_request'
          AND n.link_url = v_link
          AND n.created_at > now() - interval '10 minutes'
      );

    IF v_captains IS NOT NULL AND cardinality(v_captains) > 0 THEN
      INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
      SELECT
        uid,
        NEW.user_id,
        'club_join_request',
        'New join request for ' || v_club.name,
        '@' || COALESCE(v_actor_handle, 'runner') || ' requested to join ' || v_club.name || '.',
        v_link
      FROM unnest(v_captains) AS uid;

      PERFORM private.enqueue_push_outbox(
        v_captains,
        'club_join_request',
        'New join request for ' || v_club.name,
        '@' || COALESCE(v_actor_handle, 'runner') || ' requested to join ' || v_club.name || '.',
        v_link
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status = 'active' THEN
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
    VALUES (
      NEW.user_id,
      auth.uid(),
      'club_approved',
      'Welcome to ' || v_club.name,
      'Your membership request for ' || v_club.name || ' was approved.',
      v_link
    );

    PERFORM private.enqueue_push_outbox(
      ARRAY[NEW.user_id],
      'club_approved',
      'Welcome to ' || v_club.name,
      'Your membership request for ' || v_club.name || ' was approved.',
      v_link
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_on_club_member_change
  AFTER INSERT OR UPDATE ON public.club_members
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_club_member_change();

-- Trigger #7: notify_on_run_announcement
CREATE OR REPLACE FUNCTION public.notify_on_run_announcement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_run public.runs%ROWTYPE;
  v_recipients uuid[];
  v_link text;
  v_title text;
  v_body text;
BEGIN
  IF NOT NEW.is_announcement THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = NEW.run_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT array_agg(DISTINCT rr.user_id)
  INTO v_recipients
  FROM public.run_rsvps rr
  WHERE rr.run_id = NEW.run_id
    AND rr.status = 'going'
    AND rr.user_id <> NEW.author_id;

  IF v_recipients IS NULL OR cardinality(v_recipients) = 0 THEN
    RETURN NEW;
  END IF;

  v_link := '/runs/' || v_run.slug;
  v_title := 'Announcement: ' || v_run.title;
  v_body := left(NEW.body, 160);

  INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
  SELECT uid, NEW.author_id, 'announcement', v_title, v_body, v_link
  FROM unnest(v_recipients) AS uid;

  PERFORM private.enqueue_push_outbox(v_recipients, 'announcement', v_title, v_body, v_link);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_on_run_announcement
  AFTER INSERT ON public.run_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_run_announcement();

-- Trigger #8: notify_on_run_cancelled
CREATE OR REPLACE FUNCTION public.notify_on_run_cancelled()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recipients uuid[];
  v_link text;
  v_title text;
  v_body text;
BEGIN
  IF OLD.status = 'cancelled' OR NEW.status <> 'cancelled' THEN
    RETURN NEW;
  END IF;

  SELECT array_agg(DISTINCT rr.user_id)
  INTO v_recipients
  FROM public.run_rsvps rr
  WHERE rr.run_id = NEW.id
    AND rr.status IN ('going', 'waitlisted', 'pending_approval')
    AND rr.user_id IS DISTINCT FROM auth.uid();

  IF v_recipients IS NULL OR cardinality(v_recipients) = 0 THEN
    RETURN NEW;
  END IF;

  v_link := '/runs/' || NEW.slug;
  v_title := 'Run cancelled: ' || NEW.title;
  v_body := COALESCE(NULLIF(trim(NEW.cancellation_reason), ''), 'The organizer cancelled this run.');

  INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
  SELECT uid, auth.uid(), 'run_cancelled', v_title, v_body, v_link
  FROM unnest(v_recipients) AS uid;

  PERFORM private.enqueue_push_outbox(v_recipients, 'run_cancelled', v_title, v_body, v_link);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_on_run_cancelled
  AFTER UPDATE ON public.runs
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_run_cancelled();

-- Trigger #9: on_dm_message_insert
CREATE OR REPLACE FUNCTION public.on_dm_message_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread public.dm_threads%ROWTYPE;
  v_recipient uuid;
  v_sender_handle text;
  v_body text;
  v_link text;
BEGIN
  UPDATE public.dm_threads
  SET last_message_at = NEW.created_at
  WHERE id = NEW.thread_id
  RETURNING * INTO v_thread;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_recipient := CASE
    WHEN v_thread.participant_a = NEW.sender_id THEN v_thread.participant_b
    ELSE v_thread.participant_a
  END;

  SELECT handle INTO v_sender_handle FROM public.profiles WHERE id = NEW.sender_id;
  v_body := 'New message from @' || COALESCE(v_sender_handle, 'runner');
  v_link := '/messages/' || NEW.thread_id::text;

  INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
  VALUES (v_recipient, NEW.sender_id, 'new_dm', 'Direct Message', v_body, v_link);

  PERFORM private.enqueue_push_outbox(ARRAY[v_recipient], 'new_dm', 'Direct Message', v_body, v_link);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_on_dm_message_insert
  AFTER INSERT ON public.dm_messages
  FOR EACH ROW EXECUTE FUNCTION public.on_dm_message_insert();

-- Trigger #10: notify_on_social_interaction
CREATE OR REPLACE FUNCTION public.notify_on_social_interaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target uuid;
  v_actor uuid;
  v_actor_handle text;
  v_type text;
  v_title text;
  v_body text;
  v_link text;
  v_run_slug text;
BEGIN
  IF TG_TABLE_NAME = 'user_follows' THEN
    v_target := NEW.following_id;
    v_actor := NEW.follower_id;
    IF v_target = v_actor OR private.has_user_block(v_target, v_actor) THEN
      RETURN NEW;
    END IF;
    SELECT handle INTO v_actor_handle FROM public.profiles WHERE id = v_actor;
    v_type := 'new_follower';
    v_title := 'New follower';
    v_body := '@' || COALESCE(v_actor_handle, 'runner') || ' started following you.';
    v_link := '/runners/' || COALESCE(v_actor_handle, '');
  ELSIF TG_TABLE_NAME = 'recap_kudos' THEN
    SELECT rr.author_id, r.slug INTO v_target, v_run_slug
    FROM public.run_recaps rr
    JOIN public.runs r ON r.id = rr.run_id
    WHERE rr.id = NEW.recap_id;

    v_actor := NEW.user_id;
    IF v_target IS NULL OR v_target = v_actor OR private.has_user_block(v_target, v_actor) THEN
      RETURN NEW;
    END IF;
    SELECT handle INTO v_actor_handle FROM public.profiles WHERE id = v_actor;
    v_type := 'recap_kudos';
    v_title := 'Recap kudos';
    v_body := '@' || COALESCE(v_actor_handle, 'runner') || ' gave kudos to your run recap.';
    v_link := '/runs/' || COALESCE(v_run_slug, '');
  ELSE
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.user_id = v_target
      AND n.actor_id = v_actor
      AND n.type = v_type
      AND n.link_url = v_link
      AND n.created_at > now() - interval '10 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
  VALUES (v_target, v_actor, v_type, v_title, v_body, v_link);

  PERFORM private.enqueue_push_outbox(ARRAY[v_target], v_type, v_title, v_body, v_link);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_on_follow
  AFTER INSERT ON public.user_follows
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_social_interaction();

CREATE TRIGGER trg_notify_on_recap_kudos
  AFTER INSERT ON public.recap_kudos
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_social_interaction();

-- =============================================================================
-- 5. PUBLIC RPCs (16: 14 Client-Callable + 2 Service-Role-Only)
-- =============================================================================

-- RPC #1: create_run_occurrence
CREATE OR REPLACE FUNCTION public.create_run_occurrence(
  p_input jsonb,
  p_pace_groups jsonb DEFAULT NULL
)
RETURNS public.runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run_type text;
  v_club_id uuid;
  v_starts_at timestamptz;
  v_distance_km numeric(5,2);
  v_max_cap int;
  v_requires_approval boolean;
  v_tags text[];
  v_run public.runs%ROWTYPE;
  v_pg jsonb;
  v_pg_cap int;
  v_pacer_text text;
  v_pacer_id uuid;
  v_idx int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_run_type := p_input->>'run_type';
  IF v_run_type NOT IN ('casual', 'club') THEN
    RAISE EXCEPTION 'Invalid run_type';
  END IF;

  v_starts_at := (p_input->>'starts_at')::timestamptz;
  IF v_starts_at IS NULL OR v_starts_at <= now() THEN
    RAISE EXCEPTION 'starts_at must be in the future';
  END IF;

  v_distance_km := (p_input->>'distance_km')::numeric(5,2);
  IF v_distance_km IS NULL OR v_distance_km <= 0 THEN
    RAISE EXCEPTION 'distance_km must be positive';
  END IF;

  IF p_input ? 'max_capacity' AND p_input->>'max_capacity' IS NOT NULL THEN
    v_max_cap := (p_input->>'max_capacity')::int;
    IF v_max_cap <= 0 THEN
      RAISE EXCEPTION 'max_capacity must be positive';
    END IF;
  END IF;

  v_tags := COALESCE(
    (SELECT array_agg(x) FROM jsonb_array_elements_text(COALESCE(p_input->'tags', '[]'::jsonb)) AS x),
    '{}'::text[]
  );

  IF v_run_type = 'casual' THEN
    IF NULLIF(p_input->>'club_id', '') IS NOT NULL THEN
      RAISE EXCEPTION 'Casual runs cannot belong to a club';
    END IF;
    IF p_pace_groups IS NOT NULL AND jsonb_typeof(p_pace_groups) = 'array' AND jsonb_array_length(p_pace_groups) > 0 THEN
      RAISE EXCEPTION 'Casual runs do not support pace groups';
    END IF;
    v_club_id := NULL;
    v_requires_approval := COALESCE((p_input->>'requires_host_approval')::boolean, false);
  ELSE
    IF NULLIF(p_input->>'club_id', '') IS NULL THEN
      RAISE EXCEPTION 'Club runs require a club_id';
    END IF;
    v_club_id := (p_input->>'club_id')::uuid;
    IF NOT private.is_club_captain(v_club_id, v_uid) THEN
      RAISE EXCEPTION 'Only active Club Captains can create club runs';
    END IF;
    v_requires_approval := false;
  END IF;

  INSERT INTO public.runs (
    slug, run_type, club_id, host_id, title, description, starts_at,
    duration_est_min, distance_km, target_pace_sec_per_km,
    meeting_point_name, meeting_point_notes, area, lat, lng,
    route_polyline, elevation_gain_m, max_capacity, requires_host_approval, tags
  )
  VALUES (
    p_input->>'slug',
    v_run_type,
    v_club_id,
    v_uid,
    p_input->>'title',
    COALESCE(p_input->>'description', ''),
    v_starts_at,
    COALESCE((p_input->>'duration_est_min')::int, 60),
    v_distance_km,
    (p_input->>'target_pace_sec_per_km')::int,
    p_input->>'meeting_point_name',
    COALESCE(p_input->>'meeting_point_notes', ''),
    p_input->>'area',
    (p_input->>'lat')::double precision,
    (p_input->>'lng')::double precision,
    CASE WHEN p_input ? 'route_polyline' AND p_input->'route_polyline' <> 'null'::jsonb THEN p_input->'route_polyline' ELSE NULL END,
    COALESCE((p_input->>'elevation_gain_m')::int, 0),
    v_max_cap,
    v_requires_approval,
    v_tags
  )
  RETURNING * INTO v_run;

  IF v_run_type = 'casual' THEN
    INSERT INTO public.run_rsvps (run_id, user_id, pace_group_id, status)
    VALUES (v_run.id, v_uid, NULL, 'going');
  ELSIF p_pace_groups IS NOT NULL AND jsonb_typeof(p_pace_groups) = 'array' THEN
    FOR v_pg IN SELECT * FROM jsonb_array_elements(p_pace_groups) LOOP
      v_pg_cap := CASE WHEN v_pg ? 'max_capacity' AND v_pg->>'max_capacity' IS NOT NULL THEN (v_pg->>'max_capacity')::int ELSE NULL END;
      IF v_pg_cap IS NOT NULL AND v_max_cap IS NOT NULL AND v_pg_cap > v_max_cap THEN
        RAISE EXCEPTION 'Pace group capacity cannot exceed run max_capacity';
      END IF;
      v_pacer_id := NULL;
      v_pacer_text := NULLIF(v_pg->>'pacer_id', '');
      IF v_pacer_text IS NOT NULL THEN
        IF v_pacer_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RAISE EXCEPTION 'Invalid pacer_id UUID';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM public.club_members cm
          WHERE cm.club_id = v_club_id
            AND cm.user_id = v_pacer_text::uuid
            AND cm.status = 'active'
            AND cm.role IN ('owner', 'admin', 'pacer')
        ) THEN
          RAISE EXCEPTION 'Assigned pacer must be an active pacer, admin, or owner of the club';
        END IF;
        v_pacer_id := v_pacer_text::uuid;
      END IF;

      INSERT INTO public.run_pace_groups (
        run_id, label, pace_sec_per_km, pace_range_label, pacer_id, max_capacity, sort_order
      )
      VALUES (
        v_run.id,
        v_pg->>'label',
        (v_pg->>'pace_sec_per_km')::int,
        v_pg->>'pace_range_label',
        v_pacer_id,
        v_pg_cap,
        COALESCE((v_pg->>'sort_order')::int, v_idx)
      );
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  RETURN v_run;
END;
$$;

-- RPC #2: rsvp_to_run
CREATE OR REPLACE FUNCTION public.rsvp_to_run(
  p_run_id uuid,
  p_pace_group_id uuid DEFAULT NULL
)
RETURNS public.run_rsvps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run public.runs%ROWTYPE;
  v_existing public.run_rsvps%ROWTYPE;
  v_has_existing boolean := false;
  v_pg_count int;
  v_target_pg public.run_pace_groups%ROWTYPE;
  v_total_going int;
  v_pg_going int;
  v_new_status text;
  v_waitlisted_at timestamptz;
  v_old_pg uuid;
  v_result public.run_rsvps%ROWTYPE;
  v_caller_handle text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found';
  END IF;
  IF v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RAISE EXCEPTION 'Run is not open for RSVP';
  END IF;

  PERFORM 1 FROM public.run_pace_groups WHERE run_id = p_run_id ORDER BY id ASC FOR UPDATE;

  IF v_run.run_type = 'casual' AND private.has_user_block(v_run.host_id, v_uid) THEN
    RAISE EXCEPTION 'Unable to RSVP to this run';
  END IF;

  SELECT COUNT(*) INTO v_pg_count FROM public.run_pace_groups WHERE run_id = p_run_id;
  IF v_pg_count > 0 THEN
    IF p_pace_group_id IS NULL THEN
      RAISE EXCEPTION 'Please select a pace group for this club run';
    END IF;
    SELECT * INTO v_target_pg FROM public.run_pace_groups WHERE id = p_pace_group_id AND run_id = p_run_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected pace group does not belong to this run';
    END IF;
  ELSE
    IF p_pace_group_id IS NOT NULL THEN
      RAISE EXCEPTION 'This run does not define pace groups';
    END IF;
  END IF;

  SELECT * INTO v_existing FROM public.run_rsvps WHERE run_id = p_run_id AND user_id = v_uid;
  v_has_existing := FOUND;

  -- Pace-group switch while already going
  IF v_has_existing AND v_existing.status = 'going' THEN
    IF v_existing.pace_group_id IS NOT DISTINCT FROM p_pace_group_id THEN
      RETURN v_existing;
    END IF;
    IF p_pace_group_id IS NOT NULL AND v_target_pg.max_capacity IS NOT NULL THEN
      SELECT COUNT(*) INTO v_pg_going
      FROM public.run_rsvps
      WHERE run_id = p_run_id AND pace_group_id = p_pace_group_id AND status = 'going';
      IF v_pg_going >= v_target_pg.max_capacity THEN
        RAISE EXCEPTION 'Selected pace group is full';
      END IF;
    END IF;

    v_old_pg := v_existing.pace_group_id;
    UPDATE public.run_rsvps
    SET pace_group_id = p_pace_group_id, updated_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;

    IF v_old_pg IS NOT NULL THEN
      PERFORM private.promote_waitlisted_for_run(p_run_id, v_old_pg, 1);
    END IF;
    RETURN v_result;
  END IF;

  -- Approval-required casual run
  IF v_run.run_type = 'casual' AND v_run.requires_host_approval AND v_uid <> v_run.host_id THEN
    IF v_has_existing AND v_existing.status = 'pending_approval' THEN
      RETURN v_existing;
    END IF;

    IF v_has_existing THEN
      UPDATE public.run_rsvps
      SET pace_group_id = NULL, status = 'pending_approval', waitlisted_at = NULL, updated_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_result;
    ELSE
      INSERT INTO public.run_rsvps (run_id, user_id, pace_group_id, status)
      VALUES (p_run_id, v_uid, NULL, 'pending_approval')
      RETURNING * INTO v_result;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = v_run.host_id
        AND n.actor_id = v_uid
        AND n.type = 'rsvp_request'
        AND n.link_url = '/runs/' || v_run.slug
        AND n.created_at > now() - interval '10 minutes'
    ) THEN
      SELECT handle INTO v_caller_handle FROM public.profiles WHERE id = v_uid;
      INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
      VALUES (
        v_run.host_id,
        v_uid,
        'rsvp_request',
        'New RSVP request for ' || v_run.title,
        '@' || COALESCE(v_caller_handle, 'runner') || ' requested to join your run.',
        '/runs/' || v_run.slug
      );
      PERFORM private.enqueue_push_outbox(
        ARRAY[v_run.host_id],
        'rsvp_request',
        'New RSVP request for ' || v_run.title,
        '@' || COALESCE(v_caller_handle, 'runner') || ' requested to join your run.',
        '/runs/' || v_run.slug
      );
    END IF;

    RETURN v_result;
  END IF;

  -- Open Run join, re-join, or waitlisted pace switch
  SELECT COUNT(*) INTO v_total_going
  FROM public.run_rsvps
  WHERE run_id = p_run_id AND status = 'going';

  v_pg_going := 0;
  IF p_pace_group_id IS NOT NULL THEN
    SELECT COUNT(*) INTO v_pg_going
    FROM public.run_rsvps
    WHERE run_id = p_run_id AND pace_group_id = p_pace_group_id AND status = 'going';
  END IF;

  IF (v_run.max_capacity IS NULL OR v_total_going < v_run.max_capacity)
    AND (p_pace_group_id IS NULL OR v_target_pg.max_capacity IS NULL OR v_pg_going < v_target_pg.max_capacity)
  THEN
    v_new_status := 'going';
    v_waitlisted_at := NULL;
  ELSE
    v_new_status := 'waitlisted';
    v_waitlisted_at := CASE
      WHEN v_has_existing AND v_existing.status = 'waitlisted' AND v_existing.waitlisted_at IS NOT NULL
      THEN v_existing.waitlisted_at
      ELSE now()
    END;
  END IF;

  IF v_has_existing THEN
    UPDATE public.run_rsvps
    SET pace_group_id = p_pace_group_id, status = v_new_status, waitlisted_at = v_waitlisted_at, updated_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    INSERT INTO public.run_rsvps (run_id, user_id, pace_group_id, status, waitlisted_at)
    VALUES (p_run_id, v_uid, p_pace_group_id, v_new_status, v_waitlisted_at)
    RETURNING * INTO v_result;
  END IF;

  IF v_new_status = 'waitlisted' AND (NOT v_has_existing OR v_existing.status <> 'waitlisted') THEN
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
    VALUES (
      v_uid,
      NULL,
      'rsvp_waitlisted',
      'Added to waitlist',
      'You are on the waitlist for ' || v_run.title || '. We will alert you if a spot opens.',
      '/runs/' || v_run.slug
    );
    PERFORM private.enqueue_push_outbox(
      ARRAY[v_uid],
      'rsvp_waitlisted',
      'Added to waitlist',
      'You are on the waitlist for ' || v_run.title || '.',
      '/runs/' || v_run.slug
    );
  END IF;

  RETURN v_result;
END;
$$;

-- RPC #3: cancel_rsvp_and_promote
CREATE OR REPLACE FUNCTION public.cancel_rsvp_and_promote(p_run_id uuid)
RETURNS public.run_rsvps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run public.runs%ROWTYPE;
  v_existing public.run_rsvps%ROWTYPE;
  v_result public.run_rsvps%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found';
  END IF;
  IF v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RAISE EXCEPTION 'Run is not open for RSVP changes';
  END IF;

  PERFORM 1 FROM public.run_pace_groups WHERE run_id = p_run_id ORDER BY id ASC FOR UPDATE;

  IF v_run.run_type = 'casual' AND v_run.host_id = v_uid THEN
    RAISE EXCEPTION 'Casual run hosts cannot leave their own run; cancel the run instead';
  END IF;

  SELECT * INTO v_existing FROM public.run_rsvps WHERE run_id = p_run_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RSVP not found';
  END IF;
  IF v_existing.status = 'cancelled' THEN
    RETURN v_existing;
  END IF;

  UPDATE public.run_rsvps
  SET status = 'cancelled', waitlisted_at = NULL, updated_at = now()
  WHERE id = v_existing.id
  RETURNING * INTO v_result;

  IF v_existing.status = 'going' THEN
    PERFORM private.promote_waitlisted_for_run(p_run_id, v_existing.pace_group_id, 1);
  END IF;

  RETURN v_result;
END;
$$;

-- RPC #4: decide_rsvp_request
CREATE OR REPLACE FUNCTION public.decide_rsvp_request(
  p_rsvp_id uuid,
  p_approve boolean
)
RETURNS public.run_rsvps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run_id uuid;
  v_run public.runs%ROWTYPE;
  v_rsvp public.run_rsvps%ROWTYPE;
  v_total_going int;
  v_new_status text;
  v_waitlisted_at timestamptz;
  v_result public.run_rsvps%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Resolve run_id without locking run_rsvps first to preserve runs -> run_rsvps lock order
  SELECT run_id INTO v_run_id FROM public.run_rsvps WHERE id = p_rsvp_id;
  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'RSVP request not found';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = v_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found';
  END IF;
  IF v_run.run_type <> 'casual' OR v_run.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the casual run host can decide RSVP requests';
  END IF;
  IF v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RAISE EXCEPTION 'Run is no longer upcoming';
  END IF;

  SELECT * INTO v_rsvp FROM public.run_rsvps WHERE id = p_rsvp_id AND run_id = v_run_id;
  IF NOT FOUND OR v_rsvp.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'RSVP is not pending approval';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.run_rsvps
    SET status = 'cancelled', waitlisted_at = NULL, updated_at = now()
    WHERE id = v_rsvp.id
    RETURNING * INTO v_result;
    RETURN v_result;
  END IF;

  IF private.has_user_block(v_run.host_id, v_rsvp.user_id) THEN
    RAISE EXCEPTION 'Cannot approve a blocked user';
  END IF;

  SELECT COUNT(*) INTO v_total_going
  FROM public.run_rsvps
  WHERE run_id = v_run_id AND status = 'going';

  IF v_run.max_capacity IS NULL OR v_total_going < v_run.max_capacity THEN
    v_new_status := 'going';
    v_waitlisted_at := NULL;
  ELSE
    v_new_status := 'waitlisted';
    v_waitlisted_at := now();
  END IF;

  UPDATE public.run_rsvps
  SET status = v_new_status, waitlisted_at = v_waitlisted_at, updated_at = now()
  WHERE id = v_rsvp.id
  RETURNING * INTO v_result;

  IF v_new_status = 'going' THEN
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
    VALUES (
      v_rsvp.user_id,
      v_uid,
      'rsvp_approved',
      'RSVP approved!',
      'You''re confirmed for ' || v_run.title || '. Exact meetup details are now unlocked.',
      '/runs/' || v_run.slug
    );
    PERFORM private.enqueue_push_outbox(
      ARRAY[v_rsvp.user_id],
      'rsvp_approved',
      'RSVP approved!',
      'You''re confirmed for ' || v_run.title || '.',
      '/runs/' || v_run.slug
    );
  ELSE
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
    VALUES (
      v_rsvp.user_id,
      v_uid,
      'rsvp_waitlisted',
      'Approved onto waitlist',
      v_run.title || ' is currently full, so you were approved onto the waitlist.',
      '/runs/' || v_run.slug
    );
    PERFORM private.enqueue_push_outbox(
      ARRAY[v_rsvp.user_id],
      'rsvp_waitlisted',
      'Approved onto waitlist',
      v_run.title || ' is full — you are on the waitlist.',
      '/runs/' || v_run.slug
    );
  END IF;

  RETURN v_result;
END;
$$;

-- RPC #5: update_run_occurrence_and_promote
CREATE OR REPLACE FUNCTION public.update_run_occurrence_and_promote(
  p_run_id uuid,
  p_patch jsonb,
  p_pace_groups jsonb DEFAULT NULL
)
RETURNS public.runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run public.runs%ROWTYPE;
  v_updated public.runs%ROWTYPE;
  v_new_starts_at timestamptz;
  v_new_max_cap int;
  v_total_going int;
  v_existing_pg_count int;
  v_keep_ids uuid[] := '{}';
  v_pg jsonb;
  v_pg_id uuid;
  v_pg_cap int;
  v_pg_going int;
  v_pacer_text text;
  v_pacer_id uuid;
  v_idx int := 0;
  v_tags text[];
  v_recipients uuid[];
  v_schedule_changed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found';
  END IF;
  IF NOT (
    (v_run.run_type = 'casual' AND v_run.host_id = v_uid)
    OR (v_run.run_type = 'club' AND v_run.club_id IS NOT NULL AND private.is_club_captain(v_run.club_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Not authorized to edit this run';
  END IF;
  IF v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RAISE EXCEPTION 'Only upcoming scheduled runs can be edited';
  END IF;

  PERFORM 1 FROM public.run_pace_groups WHERE run_id = p_run_id ORDER BY id ASC FOR UPDATE;

  v_new_starts_at := CASE
    WHEN p_patch ? 'starts_at' THEN (p_patch->>'starts_at')::timestamptz
    ELSE v_run.starts_at
  END;
  IF v_new_starts_at IS NULL OR v_new_starts_at <= now() THEN
    RAISE EXCEPTION 'starts_at must be in the future';
  END IF;

  v_new_max_cap := CASE
    WHEN p_patch ? 'max_capacity' THEN
      CASE WHEN p_patch->>'max_capacity' IS NULL THEN NULL ELSE (p_patch->>'max_capacity')::int END
    ELSE v_run.max_capacity
  END;

  IF v_new_max_cap IS NOT NULL AND v_new_max_cap <= 0 THEN
    RAISE EXCEPTION 'max_capacity must be positive';
  END IF;

  SELECT COUNT(*) INTO v_total_going FROM public.run_rsvps WHERE run_id = p_run_id AND status = 'going';
  IF v_new_max_cap IS NOT NULL AND v_new_max_cap < v_total_going THEN
    RAISE EXCEPTION 'Cannot reduce max_capacity below current going count (%)', v_total_going;
  END IF;

  IF p_pace_groups IS NOT NULL THEN
    IF jsonb_typeof(p_pace_groups) <> 'array' THEN
      RAISE EXCEPTION 'p_pace_groups must be a JSON array';
    END IF;
    IF v_run.run_type = 'casual' AND jsonb_array_length(p_pace_groups) > 0 THEN
      RAISE EXCEPTION 'Casual runs cannot define pace groups';
    END IF;

    SELECT COUNT(*) INTO v_existing_pg_count FROM public.run_pace_groups WHERE run_id = p_run_id;
    IF v_existing_pg_count = 0 AND jsonb_array_length(p_pace_groups) > 0 THEN
      IF EXISTS (
        SELECT 1 FROM public.run_rsvps
        WHERE run_id = p_run_id
          AND status IN ('going', 'waitlisted', 'pending_approval')
          AND pace_group_id IS NULL
      ) THEN
        RAISE EXCEPTION 'Cannot add pace groups while ungrouped active RSVPs exist';
      END IF;
    END IF;

    FOR v_pg IN SELECT * FROM jsonb_array_elements(p_pace_groups) LOOP
      v_pg_cap := CASE WHEN v_pg ? 'max_capacity' AND v_pg->>'max_capacity' IS NOT NULL THEN (v_pg->>'max_capacity')::int ELSE NULL END;
      IF v_pg_cap IS NOT NULL AND v_pg_cap <= 0 THEN
        RAISE EXCEPTION 'Pace group max_capacity must be positive';
      END IF;
      IF v_pg_cap IS NOT NULL AND v_new_max_cap IS NOT NULL AND v_pg_cap > v_new_max_cap THEN
        RAISE EXCEPTION 'Pace group capacity cannot exceed run max_capacity';
      END IF;

      v_pacer_id := NULL;
      v_pacer_text := NULLIF(v_pg->>'pacer_id', '');
      IF v_pacer_text IS NOT NULL THEN
        IF v_pacer_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RAISE EXCEPTION 'Invalid pacer_id UUID';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM public.club_members cm
          WHERE cm.club_id = v_run.club_id
            AND cm.user_id = v_pacer_text::uuid
            AND cm.status = 'active'
            AND cm.role IN ('owner', 'admin', 'pacer')
        ) THEN
          RAISE EXCEPTION 'Assigned pacer must be an active pacer, admin, or owner of the club';
        END IF;
        v_pacer_id := v_pacer_text::uuid;
      END IF;

      IF NULLIF(v_pg->>'id', '') IS NOT NULL THEN
        v_pg_id := (v_pg->>'id')::uuid;
        IF NOT EXISTS (
          SELECT 1 FROM public.run_pace_groups WHERE id = v_pg_id AND run_id = p_run_id
        ) THEN
          RAISE EXCEPTION 'Pace group does not belong to this run';
        END IF;
        IF v_pg_cap IS NOT NULL THEN
          SELECT COUNT(*) INTO v_pg_going
          FROM public.run_rsvps
          WHERE run_id = p_run_id AND pace_group_id = v_pg_id AND status = 'going';
          IF v_pg_cap < v_pg_going THEN
            RAISE EXCEPTION 'Cannot reduce pace group capacity below current going count';
          END IF;
        END IF;

        UPDATE public.run_pace_groups
        SET
          label = v_pg->>'label',
          pace_sec_per_km = (v_pg->>'pace_sec_per_km')::int,
          pace_range_label = v_pg->>'pace_range_label',
          pacer_id = v_pacer_id,
          max_capacity = v_pg_cap,
          sort_order = COALESCE((v_pg->>'sort_order')::int, v_idx)
        WHERE id = v_pg_id AND run_id = p_run_id;

        v_keep_ids := array_append(v_keep_ids, v_pg_id);
      ELSE
        INSERT INTO public.run_pace_groups (
          run_id, label, pace_sec_per_km, pace_range_label, pacer_id, max_capacity, sort_order
        )
        VALUES (
          p_run_id,
          v_pg->>'label',
          (v_pg->>'pace_sec_per_km')::int,
          v_pg->>'pace_range_label',
          v_pacer_id,
          v_pg_cap,
          COALESCE((v_pg->>'sort_order')::int, v_idx)
        )
        RETURNING id INTO v_pg_id;
        v_keep_ids := array_append(v_keep_ids, v_pg_id);
      END IF;

      v_idx := v_idx + 1;
    END LOOP;

    IF EXISTS (
      SELECT 1
      FROM public.run_pace_groups pg
      JOIN public.run_rsvps rr ON rr.pace_group_id = pg.id
      WHERE pg.run_id = p_run_id
        AND NOT (pg.id = ANY(v_keep_ids))
        AND rr.status IN ('going', 'waitlisted', 'pending_approval')
    ) THEN
      RAISE EXCEPTION 'Cannot remove a pace group referenced by active RSVPs';
    END IF;

    DELETE FROM public.run_pace_groups
    WHERE run_id = p_run_id
      AND NOT (id = ANY(v_keep_ids));
  END IF;

  -- Enforce pace_group.max_capacity <= runs.max_capacity across all resulting pace groups
  IF v_new_max_cap IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.run_pace_groups
    WHERE run_id = p_run_id AND max_capacity IS NOT NULL AND max_capacity > v_new_max_cap
  ) THEN
    RAISE EXCEPTION 'Run max_capacity cannot be smaller than an existing pace group cap';
  END IF;

  v_tags := CASE
    WHEN p_patch ? 'tags' THEN
      COALESCE((SELECT array_agg(x) FROM jsonb_array_elements_text(p_patch->'tags') AS x), '{}'::text[])
    ELSE v_run.tags
  END;

  UPDATE public.runs
  SET
    title = CASE WHEN p_patch ? 'title' THEN p_patch->>'title' ELSE title END,
    description = CASE WHEN p_patch ? 'description' THEN COALESCE(p_patch->>'description', '') ELSE description END,
    starts_at = v_new_starts_at,
    duration_est_min = CASE WHEN p_patch ? 'duration_est_min' THEN (p_patch->>'duration_est_min')::int ELSE duration_est_min END,
    distance_km = CASE WHEN p_patch ? 'distance_km' THEN (p_patch->>'distance_km')::numeric(5,2) ELSE distance_km END,
    target_pace_sec_per_km = CASE WHEN p_patch ? 'target_pace_sec_per_km' THEN (p_patch->>'target_pace_sec_per_km')::int ELSE target_pace_sec_per_km END,
    meeting_point_name = CASE WHEN p_patch ? 'meeting_point_name' THEN p_patch->>'meeting_point_name' ELSE meeting_point_name END,
    meeting_point_notes = CASE WHEN p_patch ? 'meeting_point_notes' THEN COALESCE(p_patch->>'meeting_point_notes', '') ELSE meeting_point_notes END,
    area = CASE WHEN p_patch ? 'area' THEN p_patch->>'area' ELSE area END,
    lat = CASE WHEN p_patch ? 'lat' THEN (p_patch->>'lat')::double precision ELSE lat END,
    lng = CASE WHEN p_patch ? 'lng' THEN (p_patch->>'lng')::double precision ELSE lng END,
    route_polyline = CASE
      WHEN p_patch ? 'route_polyline' THEN
        CASE WHEN p_patch->'route_polyline' = 'null'::jsonb THEN NULL ELSE p_patch->'route_polyline' END
      ELSE route_polyline
    END,
    elevation_gain_m = CASE WHEN p_patch ? 'elevation_gain_m' THEN (p_patch->>'elevation_gain_m')::int ELSE elevation_gain_m END,
    max_capacity = v_new_max_cap,
    tags = v_tags,
    is_series_override = CASE WHEN series_id IS NOT NULL THEN true ELSE is_series_override END,
    updated_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_updated;

  PERFORM private.promote_waitlisted_for_run(p_run_id, NULL, NULL);

  v_schedule_changed := (
    v_updated.starts_at IS DISTINCT FROM v_run.starts_at
    OR v_updated.meeting_point_name IS DISTINCT FROM v_run.meeting_point_name
    OR v_updated.lat IS DISTINCT FROM v_run.lat
    OR v_updated.lng IS DISTINCT FROM v_run.lng
  );

  IF v_schedule_changed AND LEAST(v_run.starts_at, v_updated.starts_at) <= now() + interval '7 days' THEN
    SELECT array_agg(DISTINCT rr.user_id)
    INTO v_recipients
    FROM public.run_rsvps rr
    WHERE rr.run_id = p_run_id
      AND rr.status = 'going'
      AND rr.user_id <> v_uid;

    IF v_recipients IS NOT NULL AND cardinality(v_recipients) > 0 THEN
      INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
      SELECT
        uid,
        v_uid,
        'run_schedule_changed',
        'Run details updated: ' || v_updated.title,
        'Start time or meeting point changed. Check the updated meetup details.',
        '/runs/' || v_updated.slug
      FROM unnest(v_recipients) AS uid;

      PERFORM private.enqueue_push_outbox(
        v_recipients,
        'run_schedule_changed',
        'Run details updated: ' || v_updated.title,
        'Start time or meeting point changed. Check the updated meetup details.',
        '/runs/' || v_updated.slug
      );
    END IF;
  END IF;

  RETURN v_updated;
END;
$$;

-- RPC #6: cancel_run_occurrence
CREATE OR REPLACE FUNCTION public.cancel_run_occurrence(
  p_run_id uuid,
  p_reason text DEFAULT ''
)
RETURNS public.runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run public.runs%ROWTYPE;
  v_updated public.runs%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found';
  END IF;
  IF NOT (
    (v_run.run_type = 'casual' AND v_run.host_id = v_uid)
    OR (v_run.run_type = 'club' AND v_run.club_id IS NOT NULL AND private.is_club_captain(v_run.club_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Not authorized to cancel this run';
  END IF;
  IF v_run.status <> 'scheduled' OR v_run.starts_at <= now() THEN
    RAISE EXCEPTION 'Only upcoming scheduled runs can be cancelled';
  END IF;

  UPDATE public.runs
  SET
    status = 'cancelled',
    cancellation_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
    is_series_override = CASE WHEN series_id IS NOT NULL THEN true ELSE is_series_override END,
    updated_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- RPC #7: create_run_series
CREATE OR REPLACE FUNCTION public.create_run_series(p_input jsonb)
RETURNS public.run_series
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_active_count int;
  v_max_cap int;
  v_timezone text;
  v_default_pgs jsonb;
  v_tags text[];
  v_series public.run_series%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_club_id := (p_input->>'club_id')::uuid;
  IF NOT private.is_club_captain(v_club_id, v_uid) THEN
    RAISE EXCEPTION 'Only active Club Captains can create recurring schedules';
  END IF;

  PERFORM 1 FROM public.clubs WHERE id = v_club_id FOR UPDATE;

  SELECT COUNT(*) INTO v_active_count
  FROM public.run_series
  WHERE club_id = v_club_id AND is_paused = false;

  IF v_active_count >= 20 THEN
    RAISE EXCEPTION 'A club may maintain at most 20 active recurring schedules';
  END IF;

  v_max_cap := CASE WHEN p_input ? 'max_capacity' AND p_input->>'max_capacity' IS NOT NULL THEN (p_input->>'max_capacity')::int ELSE NULL END;
  v_timezone := COALESCE(NULLIF(p_input->>'timezone', ''), 'Asia/Singapore');
  v_default_pgs := COALESCE(p_input->'default_pace_groups', '[]'::jsonb);

  PERFORM private.validate_run_series_config(v_club_id, v_timezone, v_max_cap, v_default_pgs);

  v_tags := COALESCE(
    (SELECT array_agg(x) FROM jsonb_array_elements_text(COALESCE(p_input->'tags', '[]'::jsonb)) AS x),
    '{}'::text[]
  );

  INSERT INTO public.run_series (
    club_id, created_by, title, description, recurrence_freq, day_of_week,
    start_time_local, timezone, anchor_date, duration_est_min, distance_km,
    target_pace_sec_per_km, meeting_point_name, meeting_point_notes, area,
    lat, lng, route_polyline, elevation_gain_m, max_capacity, tags, default_pace_groups
  )
  VALUES (
    v_club_id,
    v_uid,
    p_input->>'title',
    COALESCE(p_input->>'description', ''),
    p_input->>'recurrence_freq',
    (p_input->>'day_of_week')::int,
    p_input->>'start_time_local',
    v_timezone,
    (p_input->>'anchor_date')::date,
    COALESCE((p_input->>'duration_est_min')::int, 60),
    (p_input->>'distance_km')::numeric(5,2),
    (p_input->>'target_pace_sec_per_km')::int,
    p_input->>'meeting_point_name',
    COALESCE(p_input->>'meeting_point_notes', ''),
    p_input->>'area',
    (p_input->>'lat')::double precision,
    (p_input->>'lng')::double precision,
    CASE WHEN p_input ? 'route_polyline' AND p_input->'route_polyline' <> 'null'::jsonb THEN p_input->'route_polyline' ELSE NULL END,
    COALESCE((p_input->>'elevation_gain_m')::int, 0),
    v_max_cap,
    v_tags,
    v_default_pgs
  )
  RETURNING * INTO v_series;

  RETURN v_series;
END;
$$;

-- RPC #8: propagate_run_series_metadata
CREATE OR REPLACE FUNCTION public.propagate_run_series_metadata(
  p_series_id uuid,
  p_patch jsonb
)
RETURNS public.run_series
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_series public.run_series%ROWTYPE;
  v_updated public.run_series%ROWTYPE;
  v_active_count int;
  v_new_paused boolean;
  v_new_max_cap int;
  v_new_tz text;
  v_new_time text;
  v_new_pgs jsonb;
  v_new_tags text[];
  v_new_poly jsonb;
  v_time_or_loc_changed boolean := false;
  v_affected_runs record;
  v_recomputed_starts timestamptz;
  v_recipients uuid[] := '{}';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_patch ? 'recurrence_freq' OR p_patch ? 'day_of_week' OR p_patch ? 'anchor_date'
     OR p_patch ? 'club_id' OR p_patch ? 'created_by' OR p_patch ? 'materialized_through' THEN
    RAISE EXCEPTION 'Series cadence and ownership fields are immutable';
  END IF;

  SELECT club_id INTO v_club_id FROM public.run_series WHERE id = p_series_id;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'Run series not found';
  END IF;
  IF NOT private.is_club_captain(v_club_id, v_uid) THEN
    RAISE EXCEPTION 'Only active Club Captains can edit recurring schedules';
  END IF;

  -- Unconditionally lock parent club before reading series or updating runs
  PERFORM 1 FROM public.clubs WHERE id = v_club_id FOR UPDATE;
  SELECT * INTO v_series FROM public.run_series WHERE id = p_series_id FOR UPDATE;

  v_new_paused := CASE WHEN p_patch ? 'is_paused' THEN (p_patch->>'is_paused')::boolean ELSE v_series.is_paused END;
  IF v_series.is_paused = true AND v_new_paused = false THEN
    SELECT COUNT(*) INTO v_active_count
    FROM public.run_series
    WHERE club_id = v_club_id AND is_paused = false;
    IF v_active_count >= 20 THEN
      RAISE EXCEPTION 'A club may maintain at most 20 active recurring schedules';
    END IF;
  END IF;

  v_new_max_cap := CASE
    WHEN p_patch ? 'max_capacity' THEN
      CASE WHEN p_patch->>'max_capacity' IS NULL THEN NULL ELSE (p_patch->>'max_capacity')::int END
    ELSE v_series.max_capacity
  END;
  v_new_tz := CASE WHEN p_patch ? 'timezone' THEN p_patch->>'timezone' ELSE v_series.timezone END;
  v_new_time := CASE WHEN p_patch ? 'start_time_local' THEN p_patch->>'start_time_local' ELSE v_series.start_time_local END;
  v_new_pgs := CASE WHEN p_patch ? 'default_pace_groups' THEN p_patch->'default_pace_groups' ELSE v_series.default_pace_groups END;
  v_new_poly := CASE
    WHEN p_patch ? 'route_polyline' THEN
      CASE WHEN p_patch->'route_polyline' = 'null'::jsonb THEN NULL ELSE p_patch->'route_polyline' END
    ELSE v_series.route_polyline
  END;
  v_new_tags := CASE
    WHEN p_patch ? 'tags' THEN
      COALESCE((SELECT array_agg(x) FROM jsonb_array_elements_text(p_patch->'tags') AS x), '{}'::text[])
    ELSE v_series.tags
  END;

  PERFORM private.validate_run_series_config(v_club_id, v_new_tz, v_new_max_cap, v_new_pgs);

  UPDATE public.run_series
  SET
    is_paused = v_new_paused,
    max_capacity = v_new_max_cap,
    default_pace_groups = v_new_pgs,
    title = CASE WHEN p_patch ? 'title' THEN p_patch->>'title' ELSE title END,
    description = CASE WHEN p_patch ? 'description' THEN COALESCE(p_patch->>'description', '') ELSE description END,
    start_time_local = v_new_time,
    timezone = v_new_tz,
    duration_est_min = CASE WHEN p_patch ? 'duration_est_min' THEN (p_patch->>'duration_est_min')::int ELSE duration_est_min END,
    distance_km = CASE WHEN p_patch ? 'distance_km' THEN (p_patch->>'distance_km')::numeric(5,2) ELSE distance_km END,
    target_pace_sec_per_km = CASE WHEN p_patch ? 'target_pace_sec_per_km' THEN (p_patch->>'target_pace_sec_per_km')::int ELSE target_pace_sec_per_km END,
    meeting_point_name = CASE WHEN p_patch ? 'meeting_point_name' THEN p_patch->>'meeting_point_name' ELSE meeting_point_name END,
    meeting_point_notes = CASE WHEN p_patch ? 'meeting_point_notes' THEN COALESCE(p_patch->>'meeting_point_notes', '') ELSE meeting_point_notes END,
    area = CASE WHEN p_patch ? 'area' THEN p_patch->>'area' ELSE area END,
    lat = CASE WHEN p_patch ? 'lat' THEN (p_patch->>'lat')::double precision ELSE lat END,
    lng = CASE WHEN p_patch ? 'lng' THEN (p_patch->>'lng')::double precision ELSE lng END,
    route_polyline = v_new_poly,
    elevation_gain_m = CASE WHEN p_patch ? 'elevation_gain_m' THEN (p_patch->>'elevation_gain_m')::int ELSE elevation_gain_m END,
    tags = v_new_tags,
    updated_at = now()
  WHERE id = p_series_id
  RETURNING * INTO v_updated;

  v_time_or_loc_changed := (
    v_updated.start_time_local IS DISTINCT FROM v_series.start_time_local
    OR v_updated.timezone IS DISTINCT FROM v_series.timezone
    OR v_updated.meeting_point_name IS DISTINCT FROM v_series.meeting_point_name
    OR v_updated.lat IS DISTINCT FROM v_series.lat
    OR v_updated.lng IS DISTINCT FROM v_series.lng
  );

  FOR v_affected_runs IN
    SELECT * FROM public.runs
    WHERE series_id = p_series_id
      AND status = 'scheduled'
      AND starts_at > now()
      AND is_series_override = false
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    v_recomputed_starts := (v_affected_runs.series_occurrence_date + v_updated.start_time_local::time) AT TIME ZONE v_updated.timezone;
    IF v_recomputed_starts <= now() THEN
      RAISE EXCEPTION 'Updated start time falls in the past for an upcoming occurrence; override or cancel that date first';
    END IF;

    UPDATE public.runs
    SET
      title = v_updated.title,
      description = v_updated.description,
      starts_at = v_recomputed_starts,
      duration_est_min = v_updated.duration_est_min,
      distance_km = v_updated.distance_km,
      target_pace_sec_per_km = v_updated.target_pace_sec_per_km,
      meeting_point_name = v_updated.meeting_point_name,
      meeting_point_notes = v_updated.meeting_point_notes,
      area = v_updated.area,
      lat = v_updated.lat,
      lng = v_updated.lng,
      route_polyline = v_updated.route_polyline,
      elevation_gain_m = v_updated.elevation_gain_m,
      tags = v_updated.tags,
      updated_at = now()
    WHERE id = v_affected_runs.id;

    IF v_time_or_loc_changed AND LEAST(v_affected_runs.starts_at, v_recomputed_starts) <= now() + interval '7 days' THEN
      SELECT array_cat(v_recipients, COALESCE(array_agg(DISTINCT rr.user_id), '{}'))
      INTO v_recipients
      FROM public.run_rsvps rr
      WHERE rr.run_id = v_affected_runs.id
        AND rr.status = 'going'
        AND rr.user_id <> v_uid;
    END IF;
  END LOOP;

  IF v_time_or_loc_changed AND cardinality(v_recipients) > 0 THEN
    SELECT array_agg(DISTINCT uid) INTO v_recipients FROM unnest(v_recipients) AS uid;
    INSERT INTO public.notifications (user_id, actor_id, type, title, body, link_url)
    SELECT
      uid,
      v_uid,
      'run_schedule_changed',
      'Schedule updated: ' || v_updated.title,
      'Time or meeting point changed for an upcoming club run.',
      '/clubs/' || (SELECT slug FROM public.clubs WHERE id = v_club_id)
    FROM unnest(v_recipients) AS uid;

    PERFORM private.enqueue_push_outbox(
      v_recipients,
      'run_schedule_changed',
      'Schedule updated: ' || v_updated.title,
      'Time or meeting point changed for an upcoming club run.',
      '/clubs/' || (SELECT slug FROM public.clubs WHERE id = v_club_id)
    );
  END IF;

  RETURN v_updated;
END;
$$;

-- RPC #9: set_run_message_pinned
CREATE OR REPLACE FUNCTION public.set_run_message_pinned(
  p_message_id uuid,
  p_pinned boolean
)
RETURNS public.run_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_msg public.run_messages%ROWTYPE;
  v_run public.runs%ROWTYPE;
  v_updated public.run_messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_msg FROM public.run_messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found';
  END IF;

  SELECT * INTO v_run FROM public.runs WHERE id = v_msg.run_id;
  IF NOT (
    (v_run.run_type = 'casual' AND v_run.host_id = v_uid)
    OR (v_run.club_id IS NOT NULL AND private.is_club_captain(v_run.club_id, v_uid))
    OR private.is_active_run_pacer(v_run.id, v_uid)
  ) THEN
    RAISE EXCEPTION 'Not authorized to pin messages on this run';
  END IF;

  IF p_pinned AND NOT v_msg.is_announcement THEN
    RAISE EXCEPTION 'Only announcements can be pinned';
  END IF;

  UPDATE public.run_messages
  SET is_pinned = p_pinned
  WHERE id = p_message_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- RPC #10: transfer_club_ownership
CREATE OR REPLACE FUNCTION public.transfer_club_ownership(
  p_club_id uuid,
  p_target_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_owned int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_target_user_id = v_uid THEN
    RAISE EXCEPTION 'Target user must be another active club member';
  END IF;

  PERFORM 1 FROM public.clubs WHERE id = p_club_id FOR UPDATE;
  PERFORM 1 FROM public.profiles WHERE id = p_target_user_id FOR UPDATE;

  IF NOT private.is_club_owner(p_club_id, v_uid) THEN
    RAISE EXCEPTION 'Only an active club owner can transfer ownership';
  END IF;
  IF NOT private.is_active_club_member(p_club_id, p_target_user_id) THEN
    RAISE EXCEPTION 'Target runner must be an active member of this club';
  END IF;

  SELECT COUNT(*) INTO v_target_owned
  FROM public.club_members
  WHERE user_id = p_target_user_id AND role = 'owner' AND status = 'active';
  IF v_target_owned >= 10 THEN
    RAISE EXCEPTION 'Target runner already owns the maximum of 10 clubs';
  END IF;

  -- Promote target before demoting caller so the club always has >= 1 owner
  UPDATE public.club_members
  SET role = 'owner'
  WHERE club_id = p_club_id AND user_id = p_target_user_id;

  UPDATE public.club_members
  SET role = 'admin'
  WHERE club_id = p_club_id AND user_id = v_uid;
END;
$$;

-- RPC #11: check_dm_eligibility
CREATE OR REPLACE FUNCTION public.check_dm_eligibility(p_target_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'privacy_restricted';
  END IF;
  v_reason := private.can_dm_user(v_uid, p_target_user_id);
  IF v_reason = 'blocked_by_target' THEN
    RETURN 'privacy_restricted';
  END IF;
  RETURN v_reason;
END;
$$;

-- RPC #12: list_dm_candidates
CREATE OR REPLACE FUNCTION public.list_dm_candidates(
  p_query text DEFAULT '',
  p_limit int DEFAULT 30
)
RETURNS SETOF public.public_profiles
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_escaped text;
  v_lim int := LEAST(GREATEST(COALESCE(p_limit, 30), 1), 50);
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  v_escaped := replace(replace(replace(COALESCE(trim(p_query), ''), '\', '\\'), '%', '\%'), '_', '\_');

  RETURN QUERY
  WITH eligible_ids AS (
    -- Branch (a): existing dm_threads peers (any dm_privacy)
    SELECT CASE WHEN dt.participant_a = v_uid THEN dt.participant_b ELSE dt.participant_a END AS candidate_id
    FROM public.dm_threads dt
    WHERE dt.participant_a = v_uid OR dt.participant_b = v_uid

    UNION

    -- Branch (b): mutual follows (dm_privacy <> 'nobody')
    SELECT uf1.following_id AS candidate_id
    FROM public.user_follows uf1
    JOIN public.user_follows uf2
      ON uf2.follower_id = uf1.following_id AND uf2.following_id = v_uid
    JOIN public.profiles pr ON pr.id = uf1.following_id
    WHERE uf1.follower_id = v_uid
      AND pr.dm_privacy IN ('anyone', 'connections', 'mutual_follows')

    UNION

    -- Branch (c): shared active clubs (dm_privacy IN ('anyone', 'connections'))
    SELECT cm2.user_id AS candidate_id
    FROM public.club_members cm1
    JOIN public.club_members cm2
      ON cm2.club_id = cm1.club_id AND cm2.status = 'active' AND cm2.user_id <> v_uid
    JOIN public.profiles pr ON pr.id = cm2.user_id
    WHERE cm1.user_id = v_uid
      AND cm1.status = 'active'
      AND pr.dm_privacy IN ('anyone', 'connections')

    UNION

    -- Branch (d): shared going runs (dm_privacy IN ('anyone', 'connections'))
    SELECT rr2.user_id AS candidate_id
    FROM public.run_rsvps rr1
    JOIN public.run_rsvps rr2
      ON rr2.run_id = rr1.run_id AND rr2.status = 'going' AND rr2.user_id <> v_uid
    JOIN public.profiles pr ON pr.id = rr2.user_id
    WHERE rr1.user_id = v_uid
      AND rr1.status = 'going'
      AND pr.dm_privacy IN ('anyone', 'connections')

    UNION

    -- Branch (e): open dm_privacy = 'anyone'
    SELECT pr.id AS candidate_id
    FROM public.profiles pr
    WHERE pr.dm_privacy = 'anyone'
      AND pr.id <> v_uid
  ),
  filtered AS (
    SELECT p.id, p.handle, p.display_name, p.avatar_url, p.bio, p.home_area,
           p.preferred_pace_sec_per_km, p.preferred_distance_km, p.created_at
    FROM eligible_ids e
    JOIN public.profiles p ON p.id = e.candidate_id
    WHERE p.id <> v_uid
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_uid AND ub.blocked_id = p.id)
           OR (ub.blocker_id = p.id AND ub.blocked_id = v_uid)
      )
      AND (
        v_escaped = ''
        OR p.handle ILIKE '%' || v_escaped || '%' ESCAPE '\'
        OR p.display_name ILIKE '%' || v_escaped || '%' ESCAPE '\'
      )
    ORDER BY p.display_name ASC, p.handle ASC
    LIMIT v_lim
  )
  SELECT
    f.id,
    f.handle,
    f.display_name,
    f.avatar_url,
    f.bio,
    f.home_area,
    f.preferred_pace_sec_per_km,
    f.preferred_distance_km,
    f.created_at,
    (SELECT COUNT(*)::int FROM public.user_follows uf WHERE uf.following_id = f.id) AS follower_count,
    (SELECT COUNT(*)::int FROM public.user_follows uf WHERE uf.follower_id = f.id) AS following_count
  FROM filtered f;
END;
$$;

-- RPC #13: create_or_get_dm_thread
CREATE OR REPLACE FUNCTION public.create_or_get_dm_thread(p_target_user_id uuid)
RETURNS public.dm_threads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_elig text;
  v_a uuid;
  v_b uuid;
  v_thread public.dm_threads%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_elig := private.can_dm_user(v_uid, p_target_user_id);
  IF v_elig = 'blocked_by_target' THEN
    v_elig := 'privacy_restricted';
  END IF;
  IF v_elig <> 'ok' THEN
    RAISE EXCEPTION 'DM not allowed: %', v_elig;
  END IF;

  v_a := LEAST(v_uid, p_target_user_id);
  v_b := GREATEST(v_uid, p_target_user_id);

  INSERT INTO public.dm_threads (participant_a, participant_b)
  VALUES (v_a, v_b)
  ON CONFLICT (participant_a, participant_b) DO NOTHING;

  SELECT * INTO v_thread
  FROM public.dm_threads
  WHERE participant_a = v_a AND participant_b = v_b;

  RETURN v_thread;
END;
$$;

-- RPC #14: mark_dm_thread_read
CREATE OR REPLACE FUNCTION public.mark_dm_thread_read(p_thread_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_updated int;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.dm_threads
    WHERE id = p_thread_id AND v_uid IN (participant_a, participant_b)
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE public.dm_messages
  SET read_at = now()
  WHERE thread_id = p_thread_id
    AND sender_id <> v_uid
    AND read_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- RPC #15 (service_role only): materialize_run_occurrence
CREATE OR REPLACE FUNCTION public.materialize_run_occurrence(
  p_series_id uuid,
  p_occurrence_date date,
  p_slug text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_club_id uuid;
  v_series public.run_series%ROWTYPE;
  v_starts_at timestamptz;
  v_run_id uuid;
  v_pg jsonb;
  v_pacer_text text;
  v_pacer_id uuid;
  v_idx int := 0;
BEGIN
  SELECT club_id INTO v_club_id FROM public.run_series WHERE id = p_series_id;
  IF v_club_id IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM 1 FROM public.clubs WHERE id = v_club_id FOR UPDATE;
  SELECT * INTO v_series FROM public.run_series WHERE id = p_series_id FOR UPDATE;
  IF NOT FOUND OR v_series.is_paused THEN
    RETURN NULL;
  END IF;

  v_starts_at := (p_occurrence_date + v_series.start_time_local::time) AT TIME ZONE v_series.timezone;
  IF v_starts_at <= now() THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.runs (
    slug, run_type, club_id, series_id, series_occurrence_date, is_series_override,
    host_id, title, description, starts_at, duration_est_min, distance_km,
    target_pace_sec_per_km, meeting_point_name, meeting_point_notes, area,
    lat, lng, route_polyline, elevation_gain_m, max_capacity, requires_host_approval, tags
  )
  VALUES (
    p_slug, 'club', v_series.club_id, v_series.id, p_occurrence_date, false,
    v_series.created_by, v_series.title, v_series.description, v_starts_at,
    v_series.duration_est_min, v_series.distance_km, v_series.target_pace_sec_per_km,
    v_series.meeting_point_name, v_series.meeting_point_notes, v_series.area,
    v_series.lat, v_series.lng, v_series.route_polyline, v_series.elevation_gain_m,
    v_series.max_capacity, false, v_series.tags
  )
  ON CONFLICT (series_id, series_occurrence_date) DO NOTHING
  RETURNING id INTO v_run_id;

  IF v_run_id IS NOT NULL AND jsonb_typeof(v_series.default_pace_groups) = 'array' THEN
    FOR v_pg IN SELECT * FROM jsonb_array_elements(v_series.default_pace_groups) LOOP
      v_pacer_id := NULL;
      v_pacer_text := NULLIF(v_pg->>'pacer_id', '');
      IF v_pacer_text IS NOT NULL
         AND v_pacer_text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         AND EXISTS (
           SELECT 1 FROM public.club_members cm
           WHERE cm.club_id = v_series.club_id
             AND cm.user_id = v_pacer_text::uuid
             AND cm.status = 'active'
             AND cm.role IN ('owner', 'admin', 'pacer')
         ) THEN
        v_pacer_id := v_pacer_text::uuid;
      END IF;

      INSERT INTO public.run_pace_groups (
        run_id, label, pace_sec_per_km, pace_range_label, pacer_id, max_capacity, sort_order
      )
      VALUES (
        v_run_id,
        v_pg->>'label',
        (v_pg->>'pace_sec_per_km')::int,
        v_pg->>'pace_range_label',
        v_pacer_id,
        CASE WHEN v_pg ? 'max_capacity' AND v_pg->>'max_capacity' IS NOT NULL THEN (v_pg->>'max_capacity')::int ELSE NULL END,
        COALESCE((v_pg->>'sort_order')::int, v_idx)
      );
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  UPDATE public.run_series
  SET materialized_through = GREATEST(COALESCE(materialized_through, p_occurrence_date), p_occurrence_date),
      updated_at = now()
  WHERE id = p_series_id;

  RETURN v_run_id;
END;
$$;

-- RPC #16 (service_role only): claim_push_outbox_row
CREATE OR REPLACE FUNCTION public.claim_push_outbox_row(p_id uuid)
RETURNS SETOF public.push_outbox
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.push_outbox
  WHERE id = p_id
  RETURNING *;
$$;

-- Explicit RPC Execute Privileges
REVOKE EXECUTE ON FUNCTION
  public.create_run_occurrence(jsonb, jsonb),
  public.rsvp_to_run(uuid, uuid),
  public.cancel_rsvp_and_promote(uuid),
  public.decide_rsvp_request(uuid, boolean),
  public.update_run_occurrence_and_promote(uuid, jsonb, jsonb),
  public.cancel_run_occurrence(uuid, text),
  public.create_run_series(jsonb),
  public.propagate_run_series_metadata(uuid, jsonb),
  public.set_run_message_pinned(uuid, boolean),
  public.transfer_club_ownership(uuid, uuid),
  public.check_dm_eligibility(uuid),
  public.list_dm_candidates(text, int),
  public.create_or_get_dm_thread(uuid),
  public.mark_dm_thread_read(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.create_run_occurrence(jsonb, jsonb),
  public.rsvp_to_run(uuid, uuid),
  public.cancel_rsvp_and_promote(uuid),
  public.decide_rsvp_request(uuid, boolean),
  public.update_run_occurrence_and_promote(uuid, jsonb, jsonb),
  public.cancel_run_occurrence(uuid, text),
  public.create_run_series(jsonb),
  public.propagate_run_series_metadata(uuid, jsonb),
  public.set_run_message_pinned(uuid, boolean),
  public.transfer_club_ownership(uuid, uuid),
  public.check_dm_eligibility(uuid),
  public.list_dm_candidates(text, int),
  public.create_or_get_dm_thread(uuid),
  public.mark_dm_thread_read(uuid)
TO authenticated;

REVOKE EXECUTE ON FUNCTION
  public.materialize_run_occurrence(uuid, date, text),
  public.claim_push_outbox_row(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.materialize_run_occurrence(uuid, date, text),
  public.claim_push_outbox_row(uuid)
TO service_role;

-- =============================================================================
-- 6. ROW-LEVEL SECURITY POLICIES (18 TABLES)
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_pace_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_recaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recap_kudos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_outbox ENABLE ROW LEVEL SECURITY;

-- profiles
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- user_follows
CREATE POLICY user_follows_select_auth ON public.user_follows
  FOR SELECT TO authenticated USING (true);
CREATE POLICY user_follows_insert_own ON public.user_follows
  FOR INSERT TO authenticated
  WITH CHECK (follower_id = auth.uid() AND NOT private.has_user_block(auth.uid(), following_id));
CREATE POLICY user_follows_delete_own ON public.user_follows
  FOR DELETE TO authenticated USING (follower_id = auth.uid());

-- user_blocks
CREATE POLICY user_blocks_select_own ON public.user_blocks
  FOR SELECT TO authenticated USING (blocker_id = auth.uid());
CREATE POLICY user_blocks_insert_own ON public.user_blocks
  FOR INSERT TO authenticated WITH CHECK (blocker_id = auth.uid());
CREATE POLICY user_blocks_delete_own ON public.user_blocks
  FOR DELETE TO authenticated USING (blocker_id = auth.uid());

-- reports
CREATE POLICY reports_select_own ON public.reports
  FOR SELECT TO authenticated USING (reporter_id = auth.uid());
CREATE POLICY reports_insert_own ON public.reports
  FOR INSERT TO authenticated WITH CHECK (reporter_id = auth.uid() AND status = 'open');

-- clubs
CREATE POLICY clubs_select_public ON public.clubs
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY clubs_insert_auth ON public.clubs
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());
CREATE POLICY clubs_update_captain ON public.clubs
  FOR UPDATE TO authenticated
  USING (private.is_club_captain(id, auth.uid()))
  WITH CHECK (private.is_club_captain(id, auth.uid()));
CREATE POLICY clubs_delete_owner ON public.clubs
  FOR DELETE TO authenticated USING (private.is_club_owner(id, auth.uid()));

-- club_members
CREATE POLICY club_members_select_anon ON public.club_members
  FOR SELECT TO anon
  USING (
    status = 'active'
    AND EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = club_id AND c.join_policy = 'open')
  );
CREATE POLICY club_members_select_auth ON public.club_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR private.is_club_captain(club_id, auth.uid())
    OR (
      status = 'active'
      AND (
        private.is_active_club_member(club_id, auth.uid())
        OR EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = club_id AND c.join_policy = 'open')
      )
    )
  );
CREATE POLICY club_members_insert_self ON public.club_members
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND role = 'member'
    AND status = (
      SELECT CASE WHEN c.join_policy = 'open' THEN 'active' ELSE 'pending' END
      FROM public.clubs c WHERE c.id = club_id
    )
  );
CREATE POLICY club_members_update_captain ON public.club_members
  FOR UPDATE TO authenticated
  USING (
    (private.is_club_owner(club_id, auth.uid()) AND role <> 'owner')
    OR (private.is_club_captain(club_id, auth.uid()) AND role IN ('member', 'pacer'))
  )
  WITH CHECK (
    status = 'active'
    AND (
      (private.is_club_owner(club_id, auth.uid()) AND role <> 'owner')
      OR (private.is_club_captain(club_id, auth.uid()) AND role IN ('member', 'pacer'))
    )
  );
CREATE POLICY club_members_delete_self_or_captain ON public.club_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR private.is_club_owner(club_id, auth.uid())
    OR (private.is_club_captain(club_id, auth.uid()) AND role IN ('member', 'pacer'))
  );

-- run_series (writes via RPC only)
CREATE POLICY run_series_select_public ON public.run_series
  FOR SELECT TO anon, authenticated USING (true);

-- runs (anon revoked; writes via RPC only)
CREATE POLICY runs_select_auth ON public.runs
  FOR SELECT TO authenticated
  USING (private.can_view_run_details(id, auth.uid()));

-- run_pace_groups (writes via RPC only)
CREATE POLICY run_pace_groups_select_auth ON public.run_pace_groups
  FOR SELECT TO authenticated USING (true);

-- run_rsvps (writes via RPC only)
CREATE POLICY run_rsvps_select_auth ON public.run_rsvps
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      status = 'going'
      AND (private.is_open_run(run_id) OR private.is_going_on_run(run_id, auth.uid()))
    )
    OR EXISTS (
      SELECT 1 FROM public.runs r
      WHERE r.id = run_id
        AND (
          (r.run_type = 'casual' AND r.host_id = auth.uid())
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, auth.uid()))
        )
    )
  );

-- run_messages
CREATE POLICY run_messages_select_anon ON public.run_messages
  FOR SELECT TO anon
  USING (is_pinned AND is_announcement AND private.is_open_run(run_id));
CREATE POLICY run_messages_select_auth ON public.run_messages
  FOR SELECT TO authenticated
  USING (private.can_view_run_details(run_id, auth.uid()));
CREATE POLICY run_messages_insert_auth ON public.run_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND private.can_view_run_details(run_id, auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.runs r
      WHERE r.id = run_id
        AND (
          r.run_type = 'club'
          OR NOT private.has_user_block(auth.uid(), r.host_id)
        )
        AND (
          NOT (is_announcement OR is_pinned)
          OR (r.run_type = 'casual' AND r.host_id = auth.uid())
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, auth.uid()))
          OR private.is_active_run_pacer(run_id, auth.uid())
        )
    )
  );
CREATE POLICY run_messages_delete_auth ON public.run_messages
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.runs r
      WHERE r.id = run_id
        AND (
          (r.run_type = 'casual' AND r.host_id = auth.uid())
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, auth.uid()))
        )
    )
  );

-- run_recaps
CREATE POLICY run_recaps_select_anon ON public.run_recaps
  FOR SELECT TO anon USING (private.is_open_run(run_id));
CREATE POLICY run_recaps_select_auth ON public.run_recaps
  FOR SELECT TO authenticated USING (private.can_view_run_details(run_id, auth.uid()));
CREATE POLICY run_recaps_insert_auth ON public.run_recaps
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.runs r
      WHERE r.id = run_id
        AND r.status <> 'cancelled'
        AND r.starts_at <= now()
        AND (
          private.is_going_on_run(run_id, auth.uid())
          OR (r.run_type = 'casual' AND r.host_id = auth.uid())
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, auth.uid()))
        )
    )
    AND (cardinality(photo_urls) = 0 OR private.is_open_run(run_id))
    AND NOT EXISTS (
      SELECT 1 FROM unnest(photo_urls) AS u
      WHERE u IS NULL
         OR u !~ ('^' || auth.uid()::text || '/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$')
    )
  );
CREATE POLICY run_recaps_delete_auth ON public.run_recaps
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.runs r
      WHERE r.id = run_id
        AND (
          (r.run_type = 'casual' AND r.host_id = auth.uid())
          OR (r.club_id IS NOT NULL AND private.is_club_captain(r.club_id, auth.uid()))
        )
    )
  );

-- recap_kudos
CREATE POLICY recap_kudos_select_anon ON public.recap_kudos
  FOR SELECT TO anon
  USING (
    EXISTS (SELECT 1 FROM public.run_recaps rr WHERE rr.id = recap_id AND private.is_open_run(rr.run_id))
  );
CREATE POLICY recap_kudos_select_auth ON public.recap_kudos
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.run_recaps rr WHERE rr.id = recap_id AND private.can_view_run_details(rr.run_id, auth.uid()))
  );
CREATE POLICY recap_kudos_insert_auth ON public.recap_kudos
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.run_recaps rr
      WHERE rr.id = recap_id
        AND private.can_view_run_details(rr.run_id, auth.uid())
        AND NOT private.has_user_block(auth.uid(), rr.author_id)
    )
  );
CREATE POLICY recap_kudos_delete_own ON public.recap_kudos
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- dm_threads
CREATE POLICY dm_threads_select_participant ON public.dm_threads
  FOR SELECT TO authenticated USING (auth.uid() IN (participant_a, participant_b));

-- dm_messages
CREATE POLICY dm_messages_select_participant ON public.dm_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.dm_threads dt
      WHERE dt.id = thread_id AND auth.uid() IN (dt.participant_a, dt.participant_b)
    )
  );
CREATE POLICY dm_messages_insert_participant ON public.dm_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.dm_threads dt
      WHERE dt.id = thread_id
        AND auth.uid() IN (dt.participant_a, dt.participant_b)
        AND NOT private.has_user_block(dt.participant_a, dt.participant_b)
    )
  );

-- notifications (column-scoped UPDATE on read only)
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE TO authenticated USING (user_id = auth.uid());
REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (read) ON public.notifications TO authenticated;

-- push_subscriptions (writes via service_role route only)
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- push_outbox (no client policies => denied to anon and authenticated)

-- =============================================================================
-- 7. STORAGE BUCKETS & POLICIES (3 RASTER BUCKETS)
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('club-covers', 'club-covers', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('run-recaps', 'run-recaps', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_avatars_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY storage_avatars_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY storage_run_recaps_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'run-recaps' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY storage_run_recaps_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'run-recaps'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR private.can_moderate_recap_object(name, auth.uid())
    )
  );

CREATE POLICY storage_club_covers_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'club-covers'
    AND CASE
      WHEN (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN private.is_club_captain(((storage.foldername(name))[1])::uuid, auth.uid())
      ELSE false
    END
  );

CREATE POLICY storage_club_covers_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'club-covers'
    AND CASE
      WHEN (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN private.is_club_captain(((storage.foldername(name))[1])::uuid, auth.uid())
      ELSE false
    END
  );

-- =============================================================================
-- 8. SUPABASE REALTIME PUBLICATION
-- =============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE
  public.run_messages,
  public.run_rsvps,
  public.dm_messages,
  public.notifications;
