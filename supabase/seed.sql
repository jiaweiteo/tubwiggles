-- Tubwiggles — Local PostgreSQL / Supabase Seed Script (`supabase db reset`)
-- Deterministic UUIDs matching src/lib/data/seedData.ts (4 Singapore clubs,
-- recurring series, upcoming & past runs, pace groups, RSVPs, chat, and recaps).

DO $$
DECLARE
  u_weilin uuid := '11111111-1111-4111-8111-111111111101';
  u_marcus uuid := '11111111-1111-4111-8111-111111111102';
  u_priya  uuid := '11111111-1111-4111-8111-111111111103';
  u_daniel uuid := '11111111-1111-4111-8111-111111111104';

  c_marina uuid := '22222222-2222-4222-8222-222222222201';
  c_ecp    uuid := '22222222-2222-4222-8222-222222222202';
  c_macr   uuid := '22222222-2222-4222-8222-222222222203';
  c_kall   uuid := '22222222-2222-4222-8222-222222222204';

  s_marina uuid := '33333333-3333-4333-8333-333333333301';
  s_ecp    uuid := '33333333-3333-4333-8333-333333333302';
  s_macr   uuid := '33333333-3333-4333-8333-333333333303';
  s_kall   uuid := '33333333-3333-4333-8333-333333333304';

  r_mb_up   uuid := '44444444-4444-4444-8444-444444444401';
  r_mb_past uuid := '44444444-4444-4444-8444-444444444402';
  r_ecp_up  uuid := '44444444-4444-4444-8444-444444444403';
  r_rq_cas  uuid := '44444444-4444-4444-8444-444444444404';
  r_fc_cas  uuid := '44444444-4444-4444-8444-444444444405';
  r_kr_cas  uuid := '44444444-4444-4444-8444-444444444406';

  pg_mb_1 uuid := '55555555-5555-4555-8555-555555555501';
  pg_mb_2 uuid := '55555555-5555-4555-8555-555555555502';
  pg_mb_3 uuid := '55555555-5555-4555-8555-555555555503';

  rec_1 uuid := '66666666-6666-4666-8666-666666666601';
  v_pw text := crypt('RunnerPass123!', gen_salt('bf'));
BEGIN
  -- 1. Auth users (with empty-string GoTrue token columns rather than NULL)
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    created_at, updated_at
  )
  VALUES
    ('00000000-0000-0000-0000-000000000000', u_weilin, 'authenticated', 'authenticated', 'weilin@tubwiggles.sg', v_pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{"handle":"weilin","display_name":"Wei Lin Tan"}'::jsonb,
      '', '', '', '', now(), now()),
    ('00000000-0000-0000-0000-000000000000', u_marcus, 'authenticated', 'authenticated', 'marcus@tubwiggles.sg', v_pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{"handle":"marcus","display_name":"Marcus Lim"}'::jsonb,
      '', '', '', '', now(), now()),
    ('00000000-0000-0000-0000-000000000000', u_priya, 'authenticated', 'authenticated', 'priya@tubwiggles.sg', v_pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{"handle":"priya","display_name":"Priya Nair"}'::jsonb,
      '', '', '', '', now(), now()),
    ('00000000-0000-0000-0000-000000000000', u_daniel, 'authenticated', 'authenticated', 'daniel@tubwiggles.sg', v_pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{"handle":"daniel","display_name":"Daniel Koh"}'::jsonb,
      '', '', '', '', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES
    (u_weilin, u_weilin, jsonb_build_object('sub', u_weilin::text, 'email', 'weilin@tubwiggles.sg'), 'email', 'weilin@tubwiggles.sg', now(), now(), now()),
    (u_marcus, u_marcus, jsonb_build_object('sub', u_marcus::text, 'email', 'marcus@tubwiggles.sg'), 'email', 'marcus@tubwiggles.sg', now(), now(), now()),
    (u_priya,  u_priya,  jsonb_build_object('sub', u_priya::text,  'email', 'priya@tubwiggles.sg'),  'email', 'priya@tubwiggles.sg',  now(), now(), now()),
    (u_daniel, u_daniel, jsonb_build_object('sub', u_daniel::text, 'email', 'daniel@tubwiggles.sg'), 'email', 'daniel@tubwiggles.sg', now(), now(), now())
  ON CONFLICT DO NOTHING;

  -- 2. Update trigger-created profiles with clean handles and bio metadata
  UPDATE public.profiles SET
    handle = 'weilin',
    display_name = 'Wei Lin Tan',
    bio = 'Founder of Marina Bay Striders. Chasing sub-3:10 marathon and good post-run kopi.',
    home_area = 'Marina Bay',
    preferred_pace_sec_per_km = 300,
    preferred_distance_km = 12.0,
    dm_privacy = 'connections'
  WHERE id = u_weilin;

  UPDATE public.profiles SET
    handle = 'marcus',
    display_name = 'Marcus Lim',
    bio = '5:15 pacer and Fort Canning hill repeat enthusiast. Always down for recovery shakes.',
    home_area = 'Robertson Quay',
    preferred_pace_sec_per_km = 315,
    preferred_distance_km = 10.0,
    dm_privacy = 'connections'
  WHERE id = u_marcus;

  UPDATE public.profiles SET
    handle = 'priya',
    display_name = 'Priya Nair',
    bio = 'Weekend trail & East Coast Park sunrise runner training for Sundown Half.',
    home_area = 'East Coast Park',
    preferred_pace_sec_per_km = 360,
    preferred_distance_km = 8.0,
    dm_privacy = 'mutual_follows'
  WHERE id = u_priya;

  UPDATE public.profiles SET
    handle = 'daniel',
    display_name = 'Daniel Koh',
    bio = 'Kallang track regular and 10k tempo pacer.',
    home_area = 'Kallang',
    preferred_pace_sec_per_km = 280,
    preferred_distance_km = 10.0,
    dm_privacy = 'anyone'
  WHERE id = u_daniel;

  -- 3. Social follows
  INSERT INTO public.user_follows (follower_id, following_id)
  VALUES
    (u_weilin, u_marcus), (u_marcus, u_weilin),
    (u_weilin, u_priya),  (u_priya, u_weilin),
    (u_marcus, u_priya)
  ON CONFLICT DO NOTHING;

  -- 4. Clubs (4 Singapore clubs)
  INSERT INTO public.clubs (id, slug, name, tagline, description, home_area, city, cover_image_url, join_policy, created_by)
  VALUES
    (c_marina, 'marina-bay-striders', 'Marina Bay Striders', 'Midweek bay loops for every pace.',
      'Singapore''s waterfront social running club. Three paced groups every Wednesday evening with secure bag drop and post-run supper.',
      'Marina Bay', 'Singapore', '/images/club-marina-bay.png', 'open', u_weilin),
    (c_ecp, 'east-coast-sunrise-crew', 'East Coast Sunrise Crew', 'Coastal long runs before the humidity hits.',
      'Saturday sunrise coastal miles along Parkland Green with hydration drops and iced kopi socials.',
      'East Coast Park', 'Singapore', '/images/club-east-coast.png', 'open', u_weilin),
    (c_macr, 'macritchie-trail-pack', 'MacRitchie Trail Pack', 'Boardwalks, roots, and rainforest tempo.',
      'Small-group trail sessions around MacRitchie Reservoir. Approval required so new runners get a trail safety briefing.',
      'MacRitchie Reservoir', 'Singapore', '/images/club-macritchie.png', 'approval', u_marcus),
    (c_kall, 'kallang-track-project', 'Kallang Track Project', 'Structured Tuesday track intervals.',
      '400m to 1600m paced repeats under the lights at Kallang Practice Track. All speed tiers welcome.',
      'Kallang', 'Singapore', '/images/club-kallang.png', 'open', u_daniel)
  ON CONFLICT (id) DO NOTHING;

  -- Club members (ON CONFLICT DO NOTHING avoids collision with handle_new_club)
  INSERT INTO public.club_members (club_id, user_id, role, status)
  VALUES
    (c_marina, u_weilin, 'owner', 'active'),
    (c_marina, u_marcus, 'pacer', 'active'),
    (c_marina, u_priya,  'member', 'active'),
    (c_marina, u_daniel, 'admin', 'active'),
    (c_ecp,    u_weilin, 'owner', 'active'),
    (c_ecp,    u_priya,  'member', 'active'),
    (c_macr,   u_marcus, 'owner', 'active'),
    (c_macr,   u_priya,  'member', 'pending'),
    (c_kall,   u_daniel, 'owner', 'active'),
    (c_kall,   u_marcus, 'pacer', 'active')
  ON CONFLICT (club_id, user_id) DO NOTHING;

  -- 5. Recurring series
  INSERT INTO public.run_series (
    id, club_id, created_by, title, description, recurrence_freq, day_of_week,
    start_time_local, timezone, anchor_date, duration_est_min, distance_km,
    target_pace_sec_per_km, meeting_point_name, meeting_point_notes, area,
    lat, lng, route_polyline, elevation_gain_m, max_capacity, tags, default_pace_groups, materialized_through
  )
  VALUES
    (s_marina, c_marina, u_weilin, 'Wednesday Waterfront Social 8K',
      'Scenic double loop past Helix Bridge, Esplanade, and Marina Barrage.',
      'weekly', 3, '19:00', 'Asia/Singapore', current_date, 55, 8.0, 345,
      'Helix Bridge Waterfront Promenade', 'Meet under the red pavilion near ArtScience Museum steps. Bag drop van parked by 18:45.',
      'Marina Bay', 1.2876, 103.8607,
      '[[1.2876,103.8607],[1.2892,103.8570],[1.2886,103.8543],[1.2842,103.8548],[1.2816,103.8588],[1.2805,103.8709],[1.2848,103.8662],[1.2876,103.8607]]'::jsonb,
      24, 60, ARRAY['bag_drop','hydration','post_run_social','beginner_friendly','night_lights'],
      jsonb_build_array(
        jsonb_build_object('label','Tempo 5:00','pace_sec_per_km',300,'pace_range_label','4:50–5:10 /km','pacer_id',u_marcus::text,'max_capacity',20,'sort_order',0),
        jsonb_build_object('label','Cruisers 5:45','pace_sec_per_km',345,'pace_range_label','5:35–5:55 /km','pacer_id',u_weilin::text,'max_capacity',25,'sort_order',1),
        jsonb_build_object('label','Party Pace 6:30','pace_sec_per_km',390,'pace_range_label','6:20–6:45 /km','pacer_id',NULL,'max_capacity',20,'sort_order',2)
      ),
      current_date + 42),
    (s_ecp, c_ecp, u_weilin, 'Saturday Sunrise 12K Coastal Long Run',
      'Flat sunrise cruise out to Bedok Jetty and back for iced kopi.',
      'weekly', 6, '06:30', 'Asia/Singapore', current_date, 75, 12.0, 350,
      'East Coast Park Parkland Green', 'Meet outside Starbucks Parkland Green.',
      'East Coast Park', 1.3005, 103.9086,
      '[[1.3005,103.9086],[1.3032,103.9188],[1.3065,103.9301],[1.3082,103.9412],[1.3065,103.9301],[1.3005,103.9086]]'::jsonb,
      15, 50, ARRAY['hydration','post_run_social','beginner_friendly'],
      jsonb_build_array(
        jsonb_build_object('label','Steady 5:30','pace_sec_per_km',330,'pace_range_label','5:20–5:40 /km','pacer_id',u_weilin::text,'max_capacity',25,'sort_order',0),
        jsonb_build_object('label','Easy 6:15','pace_sec_per_km',375,'pace_range_label','6:05–6:30 /km','pacer_id',NULL,'max_capacity',25,'sort_order',1)
      ),
      current_date + 42),
    (s_macr, c_macr, u_marcus, 'Sunday MacRitchie 10K Trail Loop',
      'Rolling rainforest trail via Prunus boardwalk and Jelutong Tower.',
      'biweekly', 0, '07:00', 'Asia/Singapore', current_date, 70, 10.2, 390,
      'MacRitchie Reservoir Park Amenities Centre', 'Trail shoes recommended after rain. Bring at least 500ml water.',
      'MacRitchie Reservoir', 1.3447, 103.8350,
      '[[1.3447,103.8350],[1.3472,103.8305],[1.3518,103.8256],[1.3555,103.8208],[1.3490,103.8280],[1.3447,103.8350]]'::jsonb,
      148, 24, ARRAY['trail','hydration'],
      jsonb_build_array(
        jsonb_build_object('label','Trail Explorers','pace_sec_per_km',390,'pace_range_label','6:15–6:45 /km','pacer_id',u_marcus::text,'max_capacity',24,'sort_order',0)
      ),
      current_date + 42),
    (s_kall, c_kall, u_daniel, 'Tuesday Track 8x400m Intervals',
      'Dynamic warm-up, 8x400m repeats with 200m jog recovery, cooldown.',
      'weekly', 2, '19:30', 'Asia/Singapore', current_date, 60, 7.5, 290,
      'Kallang Practice Track Gate A', 'Meet at the sheltered bleachers by the 100m start line.',
      'Kallang', 1.3029, 103.8758, NULL, 8, 40,
      ARRAY['track_intervals','hydration','night_lights'],
      jsonb_build_array(
        jsonb_build_object('label','Lane 1–2 Fast','pace_sec_per_km',265,'pace_range_label','4:15–4:35 /km','pacer_id',u_daniel::text,'max_capacity',20,'sort_order',0),
        jsonb_build_object('label','Lane 3–4 Tempo','pace_sec_per_km',310,'pace_range_label','5:00–5:20 /km','pacer_id',u_marcus::text,'max_capacity',20,'sort_order',1)
      ),
      current_date + 42)
  ON CONFLICT (id) DO NOTHING;

  -- 6. Concrete runs (upcoming club runs, 1 seeded past club run for recaps, 3 casual runs)
  INSERT INTO public.runs (
    id, slug, run_type, club_id, series_id, series_occurrence_date, host_id,
    title, description, starts_at, duration_est_min, distance_km, target_pace_sec_per_km,
    meeting_point_name, meeting_point_notes, area, lat, lng, route_polyline,
    elevation_gain_m, max_capacity, requires_host_approval, tags, status
  )
  VALUES
    (r_mb_up, 'marina-bay-wed-social-1', 'club', c_marina, s_marina, current_date + 2, u_weilin,
      'Wednesday Waterfront Social 8K', 'Scenic double loop past Helix Bridge, Esplanade, and Marina Barrage.',
      ((current_date + 2) + time '19:00') AT TIME ZONE 'Asia/Singapore', 55, 8.0, 345,
      'Helix Bridge Waterfront Promenade', 'Meet under the red pavilion near ArtScience Museum steps. Bag drop van parked by 18:45.',
      'Marina Bay', 1.2876, 103.8607,
      '[[1.2876,103.8607],[1.2892,103.8570],[1.2886,103.8543],[1.2842,103.8548],[1.2816,103.8588],[1.2805,103.8709],[1.2848,103.8662],[1.2876,103.8607]]'::jsonb,
      24, 60, false, ARRAY['bag_drop','hydration','post_run_social','beginner_friendly','night_lights'], 'scheduled'),

    (r_mb_past, 'marina-bay-wed-social-past', 'club', c_marina, s_marina, current_date - 5, u_weilin,
      'Last Week Waterfront Sunset 8K', 'Completed sunset social run around Marina Bay.',
      ((current_date - 5) + time '19:00') AT TIME ZONE 'Asia/Singapore', 55, 8.0, 345,
      'Helix Bridge Waterfront Promenade', 'Bag drop by ArtScience steps.',
      'Marina Bay', 1.2876, 103.8607,
      '[[1.2876,103.8607],[1.2892,103.8570],[1.2842,103.8548],[1.2805,103.8709],[1.2876,103.8607]]'::jsonb,
      24, 60, false, ARRAY['bag_drop','post_run_social','night_lights'], 'scheduled'),

    (r_ecp_up, 'east-coast-sunrise-12k-1', 'club', c_ecp, s_ecp, current_date + 4, u_weilin,
      'Saturday Sunrise 12K Coastal Long Run', 'Flat sunrise cruise out to Bedok Jetty and back for iced kopi.',
      ((current_date + 4) + time '06:30') AT TIME ZONE 'Asia/Singapore', 75, 12.0, 350,
      'East Coast Park Parkland Green', 'Meet outside Starbucks Parkland Green.',
      'East Coast Park', 1.3005, 103.9086,
      '[[1.3005,103.9086],[1.3032,103.9188],[1.3065,103.9301],[1.3082,103.9412],[1.3005,103.9086]]'::jsonb,
      15, 50, false, ARRAY['hydration','post_run_social','beginner_friendly'], 'scheduled'),

    (r_rq_cas, 'robertson-quay-shakeout-1', 'casual', NULL, NULL, NULL, u_marcus,
      'Robertson Quay Dawn 6K Shakeout', 'Small conversational river shakeout before work. Approval required to keep group tight.',
      ((current_date + 1) + time '06:45') AT TIME ZONE 'Asia/Singapore', 40, 6.0, 335,
      'Alkaff Bridge South Bench (Robertson Quay)', 'Wait beside the colorful Alkaff Bridge steps.',
      'Robertson Quay', 1.2903, 103.8384,
      '[[1.2903,103.8384],[1.2896,103.8442],[1.2882,103.8495],[1.2896,103.8442],[1.2903,103.8384]]'::jsonb,
      18, 6, true, ARRAY['beginner_friendly','post_run_social'], 'scheduled'),

    (r_fc_cas, 'fort-canning-hills-1', 'casual', NULL, NULL, NULL, u_marcus,
      'Fort Canning Morning Hill Repeats', 'Short sharp hill climbs up Cox Terrace — 1 spot left before waitlist.',
      ((current_date + 3) + time '07:00') AT TIME ZONE 'Asia/Singapore', 45, 5.5, 340,
      'Fort Canning Park Jubilee Park Entrance', 'Meet at the wooden amphitheater steps.',
      'Fort Canning Park', 1.2944, 103.8466, NULL, 112, 2, false, ARRAY['hydration'], 'scheduled'),

    (r_kr_cas, 'kallang-riverside-recovery-1', 'casual', NULL, NULL, NULL, u_priya,
      'Kallang Riverside Easy 5K Recovery', 'Super chill conversational jog along the river park connector.',
      ((current_date + 5) + time '18:30') AT TIME ZONE 'Asia/Singapore', 35, 5.0, 380,
      'Kallang Riverside Park Jetty', 'Meet by the drinking fountain next to the kayak shed.',
      'Kallang', 1.3051, 103.8682, NULL, 12, 10, false, ARRAY['beginner_friendly','hydration'], 'scheduled')
  ON CONFLICT (id) DO NOTHING;

  -- Pace groups for r_mb_up
  INSERT INTO public.run_pace_groups (id, run_id, label, pace_sec_per_km, pace_range_label, pacer_id, max_capacity, sort_order)
  VALUES
    (pg_mb_1, r_mb_up, 'Tempo 5:00', 300, '4:50–5:10 /km', u_marcus, 20, 0),
    (pg_mb_2, r_mb_up, 'Cruisers 5:45', 345, '5:35–5:55 /km', u_weilin, 25, 1),
    (pg_mb_3, r_mb_up, 'Party Pace 6:30', 390, '6:20–6:45 /km', NULL, 20, 2)
  ON CONFLICT (id) DO NOTHING;

  -- RSVPs
  INSERT INTO public.run_rsvps (run_id, user_id, pace_group_id, status)
  VALUES
    (r_mb_up,   u_weilin, pg_mb_2, 'going'),
    (r_mb_up,   u_marcus, pg_mb_1, 'going'),
    (r_mb_up,   u_priya,  pg_mb_2, 'going'),
    (r_mb_past, u_weilin, NULL,    'going'),
    (r_mb_past, u_marcus, NULL,    'going'),
    (r_mb_past, u_priya,  NULL,    'going'),
    (r_ecp_up,  u_weilin, NULL,    'going'),
    (r_rq_cas,  u_marcus, NULL,    'going'),
    (r_rq_cas,  u_priya,  NULL,    'pending_approval'),
    (r_fc_cas,  u_marcus, NULL,    'going'),
    (r_kr_cas,  u_priya,  NULL,    'going')
  ON CONFLICT (run_id, user_id) DO NOTHING;

  -- Pinned announcement & chat
  INSERT INTO public.run_messages (run_id, author_id, body, is_announcement, is_pinned)
  VALUES
    (r_mb_up, u_weilin, 'Bag drop van opens at 18:45 beside ArtScience steps. Lights on after 19:00!', true, true),
    (r_mb_up, u_marcus, 'Tempo 5:00 group will warm up for 1 km at 5:30 before settling into rhythm.', false, false)
  ON CONFLICT DO NOTHING;

  -- Past run recap
  INSERT INTO public.run_recaps (id, run_id, author_id, caption, photo_urls, actual_distance_km)
  VALUES
    (rec_1, r_mb_past, u_weilin, 'Golden hour skies over the bay and zero rain! Huge thanks to every pacer.',
      ARRAY['/images/recap-marina-sunset.png'], 8.15)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.recap_kudos (recap_id, user_id)
  VALUES (rec_1, u_marcus), (rec_1, u_priya)
  ON CONFLICT DO NOTHING;
END $$;
