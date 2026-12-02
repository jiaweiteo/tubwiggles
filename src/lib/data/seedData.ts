import {
  getDateInTimeZone,
  materializeSeriesOccurrences,
  zonedWallClockToUtc,
} from "@/lib/recurrence";
import type {
  Club,
  ClubMember,
  DmMessage,
  LatLngTuple,
  NotificationItem,
  Run,
  RunMessage,
  RunPaceGroup,
  RunRecap,
  RunRsvp,
  RunSeries,
  UserProfile,
} from "@/lib/types";

export const DEMO_IDS = {
  users: {
    weilin: "11111111-1111-4111-8111-111111111101",
    marcus: "11111111-1111-4111-8111-111111111102",
    priya: "11111111-1111-4111-8111-111111111103",
    daniel: "11111111-1111-4111-8111-111111111104",
  },
  clubs: {
    marina: "22222222-2222-4222-8222-222222222201",
    ecp: "22222222-2222-4222-8222-222222222202",
    macritchie: "22222222-2222-4222-8222-222222222203",
    kallang: "22222222-2222-4222-8222-222222222204",
  },
  series: {
    marina: "33333333-3333-4333-8333-333333333301",
    ecp: "33333333-3333-4333-8333-333333333302",
    macritchie: "33333333-3333-4333-8333-333333333303",
    kallang: "33333333-3333-4333-8333-333333333304",
  },
  runs: {
    mbPast: "44444444-4444-4444-8444-444444444402",
    rqCasual: "44444444-4444-4444-8444-444444444404",
    fcCasual: "44444444-4444-4444-8444-444444444405",
    krCasual: "44444444-4444-4444-8444-444444444406",
  },
} as const;

export interface DemoReportRecord {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: "open" | "reviewed" | "dismissed";
  createdAt: string;
}

export interface DemoDatabaseState {
  activeUserId: string | null;
  profiles: UserProfile[];
  follows: Array<{ followerId: string; followingId: string; createdAt: string }>;
  blocks: Array<{ blockerId: string; blockedId: string; createdAt: string }>;
  reports: DemoReportRecord[];
  clubs: Club[];
  clubMembers: ClubMember[];
  runSeries: RunSeries[];
  runs: Run[];
  paceGroups: RunPaceGroup[];
  rsvps: RunRsvp[];
  messages: RunMessage[];
  recaps: Array<Omit<RunRecap, "kudosCount" | "viewerHasKudoed" | "author">>;
  recapKudos: Array<{ recapId: string; userId: string; createdAt: string }>;
  dmThreads: Array<{
    id: string;
    participantA: string;
    participantB: string;
    lastMessageAt: string;
    createdAt: string;
  }>;
  dmMessages: DmMessage[];
  notifications: NotificationItem[];
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function sgtIso(baseYmd: string, offsetDays: number, timeLocal: string): string {
  const ymd = addDaysYmd(baseYmd, offsetDays);
  return zonedWallClockToUtc(ymd, timeLocal, "Asia/Singapore").toISOString();
}

const MARINA_POLYLINE: LatLngTuple[] = [
  [1.2876, 103.8607],
  [1.2892, 103.857],
  [1.2886, 103.8543],
  [1.2842, 103.8548],
  [1.2816, 103.8588],
  [1.2805, 103.8709],
  [1.2848, 103.8662],
  [1.2876, 103.8607],
];

const ECP_POLYLINE: LatLngTuple[] = [
  [1.3005, 103.9086],
  [1.3032, 103.9188],
  [1.3065, 103.9301],
  [1.3082, 103.9412],
  [1.3065, 103.9301],
  [1.3005, 103.9086],
];

const MACRITCHIE_POLYLINE: LatLngTuple[] = [
  [1.3447, 103.835],
  [1.3472, 103.8305],
  [1.3518, 103.8256],
  [1.3555, 103.8208],
  [1.349, 103.828],
  [1.3447, 103.835],
];

const RQ_POLYLINE: LatLngTuple[] = [
  [1.2903, 103.8384],
  [1.2896, 103.8442],
  [1.2882, 103.8495],
  [1.2896, 103.8442],
  [1.2903, 103.8384],
];

export function createSeedData(now: Date = new Date()): DemoDatabaseState {
  const todaySgt = getDateInTimeZone(now, "Asia/Singapore");
  const createdAt = sgtIso(todaySgt, -30, "08:00");
  const u = DEMO_IDS.users;
  const c = DEMO_IDS.clubs;
  const s = DEMO_IDS.series;

  const profiles: UserProfile[] = [
    {
      id: u.weilin,
      handle: "weilin",
      displayName: "Wei Lin Tan",
      avatarUrl: null,
      bio: "Founder of Marina Bay Striders. Chasing sub-3:10 marathon and good post-run kopi.",
      homeArea: "Marina Bay",
      preferredPaceSecPerKm: 300,
      preferredDistanceKm: 12,
      unitPreference: "km",
      dmPrivacy: "connections",
      themePreference: "system",
      email: "weilin@tubwiggles.sg",
      createdAt,
      followerCount: 2,
      followingCount: 2,
    },
    {
      id: u.marcus,
      handle: "marcus",
      displayName: "Marcus Lim",
      avatarUrl: null,
      bio: "5:00 pacer and Fort Canning hill repeat enthusiast. Always down for recovery shakes.",
      homeArea: "Robertson Quay",
      preferredPaceSecPerKm: 315,
      preferredDistanceKm: 10,
      unitPreference: "km",
      dmPrivacy: "connections",
      themePreference: "system",
      email: "marcus@tubwiggles.sg",
      createdAt,
      followerCount: 1,
      followingCount: 2,
    },
    {
      id: u.priya,
      handle: "priya",
      displayName: "Priya Nair",
      avatarUrl: null,
      bio: "Weekend trail & East Coast Park sunrise runner training for Sundown Half.",
      homeArea: "East Coast Park",
      preferredPaceSecPerKm: 360,
      preferredDistanceKm: 8,
      unitPreference: "km",
      dmPrivacy: "mutual_follows",
      themePreference: "system",
      email: "priya@tubwiggles.sg",
      createdAt,
      followerCount: 2,
      followingCount: 1,
    },
    {
      id: u.daniel,
      handle: "daniel",
      displayName: "Daniel Koh",
      avatarUrl: null,
      bio: "Kallang track regular and 10k tempo pacer.",
      homeArea: "Kallang",
      preferredPaceSecPerKm: 280,
      preferredDistanceKm: 10,
      unitPreference: "km",
      dmPrivacy: "anyone",
      themePreference: "system",
      email: "daniel@tubwiggles.sg",
      createdAt,
      followerCount: 0,
      followingCount: 0,
    },
  ];

  const follows = [
    { followerId: u.weilin, followingId: u.marcus, createdAt },
    { followerId: u.marcus, followingId: u.weilin, createdAt },
    { followerId: u.weilin, followingId: u.priya, createdAt },
    { followerId: u.priya, followingId: u.weilin, createdAt },
    { followerId: u.marcus, followingId: u.priya, createdAt },
  ];

  const clubs: Club[] = [
    {
      id: c.marina,
      slug: "marina-bay-striders",
      name: "Marina Bay Striders",
      tagline: "Midweek bay loops for every pace.",
      description:
        "Singapore's waterfront social running club. Three paced groups every Wednesday evening with secure bag drop and post-run supper.",
      homeArea: "Marina Bay",
      city: "Singapore",
      coverImageUrl: "/images/club-marina-bay.png",
      joinPolicy: "open",
      createdBy: u.weilin,
      createdAt,
      memberCount: 4,
    },
    {
      id: c.ecp,
      slug: "east-coast-sunrise-crew",
      name: "East Coast Sunrise Crew",
      tagline: "Coastal long runs before the humidity hits.",
      description:
        "Saturday sunrise coastal miles along Parkland Green with hydration drops and iced kopi socials.",
      homeArea: "East Coast Park",
      city: "Singapore",
      coverImageUrl: "/images/club-east-coast.png",
      joinPolicy: "open",
      createdBy: u.weilin,
      createdAt,
      memberCount: 2,
    },
    {
      id: c.macritchie,
      slug: "macritchie-trail-pack",
      name: "MacRitchie Trail Pack",
      tagline: "Boardwalks, roots, and rainforest tempo.",
      description:
        "Small-group trail sessions around MacRitchie Reservoir. Approval required so new runners get a trail safety briefing.",
      homeArea: "MacRitchie Reservoir",
      city: "Singapore",
      coverImageUrl: "/images/club-macritchie.png",
      joinPolicy: "approval",
      createdBy: u.marcus,
      createdAt,
      memberCount: 1,
    },
    {
      id: c.kallang,
      slug: "kallang-track-project",
      name: "Kallang Track Project",
      tagline: "Structured Tuesday track intervals.",
      description:
        "400m to 1600m paced repeats under the lights at Kallang Practice Track. All speed tiers welcome.",
      homeArea: "Kallang",
      city: "Singapore",
      coverImageUrl: "/images/club-kallang.png",
      joinPolicy: "open",
      createdBy: u.daniel,
      createdAt,
      memberCount: 2,
    },
  ];

  const clubMembers: ClubMember[] = [
    { clubId: c.marina, userId: u.weilin, role: "owner", status: "active", joinedAt: createdAt },
    { clubId: c.marina, userId: u.marcus, role: "pacer", status: "active", joinedAt: createdAt },
    { clubId: c.marina, userId: u.priya, role: "member", status: "active", joinedAt: createdAt },
    { clubId: c.marina, userId: u.daniel, role: "admin", status: "active", joinedAt: createdAt },
    { clubId: c.ecp, userId: u.weilin, role: "owner", status: "active", joinedAt: createdAt },
    { clubId: c.ecp, userId: u.priya, role: "member", status: "active", joinedAt: createdAt },
    { clubId: c.macritchie, userId: u.marcus, role: "owner", status: "active", joinedAt: createdAt },
    { clubId: c.macritchie, userId: u.priya, role: "member", status: "pending", joinedAt: createdAt },
    { clubId: c.kallang, userId: u.daniel, role: "owner", status: "active", joinedAt: createdAt },
    { clubId: c.kallang, userId: u.marcus, role: "pacer", status: "active", joinedAt: createdAt },
  ];

  const runSeries: RunSeries[] = [
    {
      id: s.marina,
      clubId: c.marina,
      createdBy: u.weilin,
      title: "Wednesday Waterfront Social 8K",
      description: "Scenic double loop past Helix Bridge, Esplanade, and Marina Barrage.",
      recurrenceFreq: "weekly",
      dayOfWeek: 3,
      startTimeLocal: "19:00",
      timezone: "Asia/Singapore",
      anchorDate: todaySgt,
      durationEstMin: 55,
      distanceKm: 8.0,
      targetPaceSecPerKm: 345,
      meetingPointName: "Helix Bridge Waterfront Promenade",
      meetingPointNotes:
        "Meet under the red pavilion near ArtScience Museum steps. Bag drop van parked by 18:45.",
      area: "Marina Bay",
      lat: 1.2876,
      lng: 103.8607,
      routePolyline: MARINA_POLYLINE,
      elevationGainM: 24,
      maxCapacity: 60,
      tags: ["bag_drop", "hydration", "post_run_social", "beginner_friendly", "night_lights"],
      defaultPaceGroups: [
        {
          label: "Tempo 5:00",
          paceSecPerKm: 300,
          paceRangeLabel: "4:50–5:10 /km",
          pacerId: u.marcus,
          maxCapacity: 20,
          sortOrder: 0,
        },
        {
          label: "Cruisers 5:45",
          paceSecPerKm: 345,
          paceRangeLabel: "5:35–5:55 /km",
          pacerId: u.weilin,
          maxCapacity: 25,
          sortOrder: 1,
        },
        {
          label: "Party Pace 6:30",
          paceSecPerKm: 390,
          paceRangeLabel: "6:20–6:45 /km",
          pacerId: null,
          maxCapacity: 20,
          sortOrder: 2,
        },
      ],
      isPaused: false,
      materializedThrough: addDaysYmd(todaySgt, 42),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: s.ecp,
      clubId: c.ecp,
      createdBy: u.weilin,
      title: "Saturday Sunrise 12K Coastal Long Run",
      description: "Flat sunrise cruise out to Bedok Jetty and back for iced kopi.",
      recurrenceFreq: "weekly",
      dayOfWeek: 6,
      startTimeLocal: "06:30",
      timezone: "Asia/Singapore",
      anchorDate: todaySgt,
      durationEstMin: 75,
      distanceKm: 12.0,
      targetPaceSecPerKm: 350,
      meetingPointName: "East Coast Park Parkland Green",
      meetingPointNotes: "Meet outside Starbucks Parkland Green.",
      area: "East Coast Park",
      lat: 1.3005,
      lng: 103.9086,
      routePolyline: ECP_POLYLINE,
      elevationGainM: 15,
      maxCapacity: 50,
      tags: ["hydration", "post_run_social", "beginner_friendly"],
      defaultPaceGroups: [
        {
          label: "Steady 5:30",
          paceSecPerKm: 330,
          paceRangeLabel: "5:20–5:40 /km",
          pacerId: u.weilin,
          maxCapacity: 25,
          sortOrder: 0,
        },
        {
          label: "Easy 6:15",
          paceSecPerKm: 375,
          paceRangeLabel: "6:05–6:30 /km",
          pacerId: null,
          maxCapacity: 25,
          sortOrder: 1,
        },
      ],
      isPaused: false,
      materializedThrough: addDaysYmd(todaySgt, 42),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: s.macritchie,
      clubId: c.macritchie,
      createdBy: u.marcus,
      title: "Sunday MacRitchie 10K Trail Loop",
      description: "Rolling rainforest trail via Prunus boardwalk and Jelutong Tower.",
      recurrenceFreq: "biweekly",
      dayOfWeek: 0,
      startTimeLocal: "07:00",
      timezone: "Asia/Singapore",
      anchorDate: todaySgt,
      durationEstMin: 70,
      distanceKm: 10.2,
      targetPaceSecPerKm: 390,
      meetingPointName: "MacRitchie Reservoir Park Amenities Centre",
      meetingPointNotes: "Trail shoes recommended after rain. Bring at least 500ml water.",
      area: "MacRitchie Reservoir",
      lat: 1.3447,
      lng: 103.835,
      routePolyline: MACRITCHIE_POLYLINE,
      elevationGainM: 148,
      maxCapacity: 24,
      tags: ["trail", "hydration"],
      defaultPaceGroups: [
        {
          label: "Trail Explorers",
          paceSecPerKm: 390,
          paceRangeLabel: "6:15–6:45 /km",
          pacerId: u.marcus,
          maxCapacity: 24,
          sortOrder: 0,
        },
      ],
      isPaused: false,
      materializedThrough: addDaysYmd(todaySgt, 42),
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: s.kallang,
      clubId: c.kallang,
      createdBy: u.daniel,
      title: "Tuesday Track 8x400m Intervals",
      description: "Dynamic warm-up, 8x400m repeats with 200m jog recovery, cooldown.",
      recurrenceFreq: "weekly",
      dayOfWeek: 2,
      startTimeLocal: "19:30",
      timezone: "Asia/Singapore",
      anchorDate: todaySgt,
      durationEstMin: 60,
      distanceKm: 7.5,
      targetPaceSecPerKm: 290,
      meetingPointName: "Kallang Practice Track Gate A",
      meetingPointNotes: "Meet at the sheltered bleachers by the 100m start line.",
      area: "Kallang",
      lat: 1.3029,
      lng: 103.8758,
      routePolyline: null,
      elevationGainM: 8,
      maxCapacity: 40,
      tags: ["track_intervals", "hydration", "night_lights"],
      defaultPaceGroups: [
        {
          label: "Lane 1–2 Fast",
          paceSecPerKm: 265,
          paceRangeLabel: "4:15–4:35 /km",
          pacerId: u.daniel,
          maxCapacity: 20,
          sortOrder: 0,
        },
        {
          label: "Lane 3–4 Tempo",
          paceSecPerKm: 310,
          paceRangeLabel: "5:00–5:20 /km",
          pacerId: u.marcus,
          maxCapacity: 20,
          sortOrder: 1,
        },
      ],
      isPaused: false,
      materializedThrough: addDaysYmd(todaySgt, 42),
      createdAt,
      updatedAt: createdAt,
    },
  ];

  const runs: Run[] = [];
  const paceGroups: RunPaceGroup[] = [];
  const clubById = new Map(clubs.map((cl) => [cl.id, cl]));
  let firstMarinaRunId = "";
  let firstMarinaPg1 = "";
  let firstMarinaPg2 = "";

  // Materialize upcoming 6-week club runs deterministically
  for (const series of runSeries) {
    const club = clubById.get(series.clubId)!;
    const occs = materializeSeriesOccurrences(series, [], {
      clubSlug: club.slug,
      fromDate: now,
      horizonWeeks: 6,
    });
    occs.forEach((occ, idx) => {
      const isFirstMarina = series.id === s.marina && idx === 0;
      const runId = isFirstMarina
        ? "44444444-4444-4444-8444-444444444401"
        : `44444444-${series.id.slice(-4)}-4444-8444-${String(idx + 10).padStart(12, "0")}`;
      const slug = isFirstMarina ? "marina-bay-wed-social-1" : occ.slug;
      if (isFirstMarina) firstMarinaRunId = runId;

      runs.push({
        id: runId,
        slug,
        runType: "club",
        clubId: series.clubId,
        seriesId: series.id,
        seriesOccurrenceDate: occ.occurrenceDate,
        isSeriesOverride: false,
        hostId: series.createdBy,
        title: series.title,
        description: series.description,
        startsAt: occ.startsAt,
        durationEstMin: series.durationEstMin,
        distanceKm: series.distanceKm,
        targetPaceSecPerKm: series.targetPaceSecPerKm,
        meetingPointName: series.meetingPointName,
        meetingPointNotes: series.meetingPointNotes,
        area: series.area,
        lat: series.lat,
        lng: series.lng,
        routePolyline: series.routePolyline,
        elevationGainM: series.elevationGainM,
        maxCapacity: series.maxCapacity,
        requiresHostApproval: false,
        tags: [...series.tags],
        status: "scheduled",
        cancellationReason: null,
        createdAt,
        updatedAt: createdAt,
        goingCount: 0,
        waitlistCount: 0,
      });

      series.defaultPaceGroups.forEach((tpl, pgIdx) => {
        const pgId = `55555555-${series.id.slice(-4)}-4555-8555-${String(
          idx * 10 + pgIdx + 1
        ).padStart(12, "0")}`;
        if (isFirstMarina && pgIdx === 0) firstMarinaPg1 = pgId;
        if (isFirstMarina && pgIdx === 1) firstMarinaPg2 = pgId;

        paceGroups.push({
          id: pgId,
          runId,
          label: tpl.label,
          paceSecPerKm: tpl.paceSecPerKm,
          paceRangeLabel: tpl.paceRangeLabel,
          pacerId: tpl.pacerId,
          maxCapacity: tpl.maxCapacity,
          sortOrder: tpl.sortOrder,
          goingCount: 0,
          waitlistCount: 0,
        });
      });
    });
  }

  // 1 seeded past non-cancelled club run (starts_at <= now()) for Post-Run Recaps
  const pastRun: Run = {
    id: DEMO_IDS.runs.mbPast,
    slug: "marina-bay-wed-social-past",
    runType: "club",
    clubId: c.marina,
    seriesId: s.marina,
    seriesOccurrenceDate: addDaysYmd(todaySgt, -5),
    isSeriesOverride: false,
    hostId: u.weilin,
    title: "Last Week Waterfront Sunset 8K",
    description: "Completed sunset social run around Marina Bay with all three pace groups.",
    startsAt: sgtIso(todaySgt, -5, "19:00"),
    durationEstMin: 55,
    distanceKm: 8.0,
    targetPaceSecPerKm: 345,
    meetingPointName: "Helix Bridge Waterfront Promenade",
    meetingPointNotes: "Bag drop by ArtScience Museum steps.",
    area: "Marina Bay",
    lat: 1.2876,
    lng: 103.8607,
    routePolyline: MARINA_POLYLINE,
    elevationGainM: 24,
    maxCapacity: 60,
    requiresHostApproval: false,
    tags: ["bag_drop", "post_run_social", "night_lights"],
    status: "scheduled",
    cancellationReason: null,
    createdAt,
    updatedAt: createdAt,
    goingCount: 0,
    waitlistCount: 0,
  };

  // 3 casual runs: approval-required, 1-spot-left waitlist test, and open recovery jog
  const rqCasual: Run = {
    id: DEMO_IDS.runs.rqCasual,
    slug: "robertson-quay-shakeout-1",
    runType: "casual",
    clubId: null,
    seriesId: null,
    seriesOccurrenceDate: null,
    isSeriesOverride: false,
    hostId: u.marcus,
    title: "Robertson Quay Dawn 6K Shakeout",
    description:
      "Small conversational river shakeout before work. Host approval keeps the group tight and pace-matched.",
    startsAt: sgtIso(todaySgt, 1, "06:45"),
    durationEstMin: 40,
    distanceKm: 6.0,
    targetPaceSecPerKm: 335,
    meetingPointName: "Alkaff Bridge South Bench (Robertson Quay)",
    meetingPointNotes: "Wait beside the colorful Alkaff Bridge steps.",
    area: "Robertson Quay",
    lat: 1.2903,
    lng: 103.8384,
    routePolyline: RQ_POLYLINE,
    elevationGainM: 18,
    maxCapacity: 6,
    requiresHostApproval: true,
    tags: ["beginner_friendly", "post_run_social"],
    status: "scheduled",
    cancellationReason: null,
    createdAt,
    updatedAt: createdAt,
    goingCount: 0,
    waitlistCount: 0,
  };

  const fcCasual: Run = {
    id: DEMO_IDS.runs.fcCasual,
    slug: "fort-canning-hills-1",
    runType: "casual",
    clubId: null,
    seriesId: null,
    seriesOccurrenceDate: null,
    isSeriesOverride: false,
    hostId: u.marcus,
    title: "Fort Canning Morning Hill Repeats",
    description: "Short sharp hill climbs up Cox Terrace — 1 spot left before automatic waitlist.",
    startsAt: sgtIso(todaySgt, 3, "07:00"),
    durationEstMin: 45,
    distanceKm: 5.5,
    targetPaceSecPerKm: 340,
    meetingPointName: "Fort Canning Park Jubilee Park Entrance",
    meetingPointNotes: "Meet at the wooden amphitheater steps.",
    area: "Fort Canning Park",
    lat: 1.2944,
    lng: 103.8466,
    routePolyline: null,
    elevationGainM: 112,
    maxCapacity: 2,
    requiresHostApproval: false,
    tags: ["hydration"],
    status: "scheduled",
    cancellationReason: null,
    createdAt,
    updatedAt: createdAt,
    goingCount: 0,
    waitlistCount: 0,
  };

  const krCasual: Run = {
    id: DEMO_IDS.runs.krCasual,
    slug: "kallang-riverside-recovery-1",
    runType: "casual",
    clubId: null,
    seriesId: null,
    seriesOccurrenceDate: null,
    isSeriesOverride: false,
    hostId: u.priya,
    title: "Kallang Riverside Easy 5K Recovery",
    description: "Easy conversational jog along the river park connector.",
    startsAt: sgtIso(todaySgt, 5, "18:30"),
    durationEstMin: 35,
    distanceKm: 5.0,
    targetPaceSecPerKm: 380,
    meetingPointName: "Kallang Riverside Park Jetty",
    meetingPointNotes: "Meet by the drinking fountain next to the kayak shed.",
    area: "Kallang",
    lat: 1.3051,
    lng: 103.8682,
    routePolyline: null,
    elevationGainM: 12,
    maxCapacity: 10,
    requiresHostApproval: false,
    tags: ["beginner_friendly", "hydration"],
    status: "scheduled",
    cancellationReason: null,
    createdAt,
    updatedAt: createdAt,
    goingCount: 0,
    waitlistCount: 0,
  };

  runs.push(pastRun, rqCasual, fcCasual, krCasual);

  const rsvps: RunRsvp[] = [
    ...(firstMarinaRunId
      ? [
          {
            id: "77777777-7777-4777-8777-777777777701",
            runId: firstMarinaRunId,
            userId: u.weilin,
            paceGroupId: firstMarinaPg2,
            status: "going" as const,
            waitlistedAt: null,
            joinedAt: createdAt,
            updatedAt: createdAt,
          },
          {
            id: "77777777-7777-4777-8777-777777777702",
            runId: firstMarinaRunId,
            userId: u.marcus,
            paceGroupId: firstMarinaPg1,
            status: "going" as const,
            waitlistedAt: null,
            joinedAt: createdAt,
            updatedAt: createdAt,
          },
          {
            id: "77777777-7777-4777-8777-777777777703",
            runId: firstMarinaRunId,
            userId: u.priya,
            paceGroupId: firstMarinaPg2,
            status: "going" as const,
            waitlistedAt: null,
            joinedAt: createdAt,
            updatedAt: createdAt,
          },
        ]
      : []),
    {
      id: "77777777-7777-4777-8777-777777777704",
      runId: pastRun.id,
      userId: u.weilin,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777705",
      runId: pastRun.id,
      userId: u.marcus,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777706",
      runId: pastRun.id,
      userId: u.priya,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777707",
      runId: rqCasual.id,
      userId: u.marcus,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777708",
      runId: rqCasual.id,
      userId: u.priya,
      paceGroupId: null,
      status: "pending_approval",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777709",
      runId: fcCasual.id,
      userId: u.marcus,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
    {
      id: "77777777-7777-4777-8777-777777777710",
      runId: krCasual.id,
      userId: u.priya,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: createdAt,
      updatedAt: createdAt,
    },
  ];

  const messages: RunMessage[] = firstMarinaRunId
    ? [
        {
          id: "88888888-8888-4888-8888-888888888801",
          runId: firstMarinaRunId,
          authorId: u.weilin,
          body: "Bag drop van opens at 18:45 beside ArtScience Museum steps. Lights on after 19:00!",
          isAnnouncement: true,
          isPinned: true,
          createdAt: sgtIso(todaySgt, -1, "10:00"),
        },
        {
          id: "88888888-8888-4888-8888-888888888802",
          runId: firstMarinaRunId,
          authorId: u.marcus,
          body: "Tempo 5:00 group will warm up for 1 km at 5:30 before settling into rhythm.",
          isAnnouncement: false,
          isPinned: false,
          createdAt: sgtIso(todaySgt, -1, "11:30"),
        },
      ]
    : [];

  const recaps = [
    {
      id: "66666666-6666-4666-8666-666666666601",
      runId: pastRun.id,
      authorId: u.weilin,
      caption:
        "Golden hour skies over the bay and zero rain! Huge thanks to every pacer who brought newcomers home strong.",
      photoUrls: ["/images/recap-marina-sunset.png", "/images/recap-ecp-sunrise.png"],
      actualDistanceKm: 8.15,
      createdAt: sgtIso(todaySgt, -5, "21:10"),
    },
  ];

  const recapKudos = [
    { recapId: recaps[0].id, userId: u.marcus, createdAt: sgtIso(todaySgt, -5, "21:20") },
    { recapId: recaps[0].id, userId: u.priya, createdAt: sgtIso(todaySgt, -5, "21:35") },
  ];

  const dmThreadId = "99999999-9999-4999-8999-999999999901";
  const dmThreads = [
    {
      id: dmThreadId,
      participantA: u.weilin,
      participantB: u.marcus,
      lastMessageAt: sgtIso(todaySgt, -1, "16:15"),
      createdAt: sgtIso(todaySgt, -4, "09:00"),
    },
  ];
  const dmMessages: DmMessage[] = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01",
      threadId: dmThreadId,
      senderId: u.weilin,
      body: "Hey Marcus! Still good to pace the Tempo 5:00 group this Wednesday?",
      readAt: sgtIso(todaySgt, -1, "16:10"),
      createdAt: sgtIso(todaySgt, -1, "16:00"),
    },
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02",
      threadId: dmThreadId,
      senderId: u.marcus,
      body: "100%! I'll bring extra glow bands for the promenade section.",
      readAt: null,
      createdAt: sgtIso(todaySgt, -1, "16:15"),
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01",
      userId: u.marcus,
      actorId: u.priya,
      type: "rsvp_request",
      title: "New RSVP request for Robertson Quay Dawn 6K Shakeout",
      body: "@priya requested to join your run.",
      linkUrl: "/runs/robertson-quay-shakeout-1",
      read: false,
      createdAt: sgtIso(todaySgt, -1, "14:00"),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02",
      userId: u.marcus,
      actorId: u.priya,
      type: "club_join_request",
      title: "New join request for MacRitchie Trail Pack",
      body: "@priya requested to join MacRitchie Trail Pack.",
      linkUrl: "/clubs/macritchie-trail-pack",
      read: false,
      createdAt: sgtIso(todaySgt, -1, "15:00"),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03",
      userId: u.weilin,
      actorId: u.marcus,
      type: "new_dm",
      title: "Direct Message",
      body: "New message from @marcus",
      linkUrl: `/messages/${dmThreadId}`,
      read: false,
      createdAt: sgtIso(todaySgt, -1, "16:15"),
    },
  ];

  return {
    activeUserId: null, // Guest on first load
    profiles,
    follows,
    blocks: [],
    reports: [],
    clubs,
    clubMembers,
    runSeries,
    runs,
    paceGroups,
    rsvps,
    messages,
    recaps,
    recapKudos,
    dmThreads,
    dmMessages,
    notifications,
  };
}
