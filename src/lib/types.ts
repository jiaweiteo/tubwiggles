export type UnitPreference = "km" | "mi";
export type DmPrivacy = "anyone" | "connections" | "mutual_follows" | "nobody";
export type ThemePreference = "system" | "light" | "dark";
export type ClubJoinPolicy = "open" | "approval";
export type ClubRole = "owner" | "admin" | "pacer" | "member";
export type ClubMemberStatus = "active" | "pending";
export type RecurrenceFreq = "weekly" | "biweekly";
export type RunType = "casual" | "club";
export type RunStatus = "scheduled" | "cancelled";
export type RsvpStatus = "going" | "waitlisted" | "pending_approval" | "cancelled";

export type RunTag =
  | "bag_drop"
  | "hydration"
  | "post_run_social"
  | "beginner_friendly"
  | "track_intervals"
  | "trail"
  | "night_lights";

export const RUN_TAGS: { value: RunTag; label: string }[] = [
  { value: "bag_drop", label: "Bag Drop" },
  { value: "hydration", label: "Hydration" },
  { value: "post_run_social", label: "Post-Run Social" },
  { value: "beginner_friendly", label: "Beginner Friendly" },
  { value: "track_intervals", label: "Track Intervals" },
  { value: "trail", label: "Trail" },
  { value: "night_lights", label: "Night Lights" },
];

export type NotificationType =
  | "rsvp_waitlisted"
  | "waitlist_promoted"
  | "rsvp_request"
  | "rsvp_approved"
  | "announcement"
  | "club_join_request"
  | "club_approved"
  | "new_dm"
  | "new_follower"
  | "recap_kudos"
  | "run_cancelled"
  | "run_schedule_changed";

export type ReportTargetType = "user" | "run" | "club" | "message" | "recap";
export type ReportReason =
  | "spam"
  | "harassment"
  | "unsafe_meetup"
  | "inappropriate_content"
  | "other";

export type DmEligibilityReason =
  | "ok"
  | "self"
  | "blocked_by_viewer"
  | "blocked_by_target"
  | "privacy_restricted";

export type ClientDmEligibilityReason = Exclude<DmEligibilityReason, "blocked_by_target">;

export type LatLngTuple = [number, number];

export interface PublicProfile {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  homeArea: string;
  preferredPaceSecPerKm: number | null;
  preferredDistanceKm: number | null;
  createdAt: string;
  followerCount: number;
  followingCount: number;
}

export interface UserProfile extends PublicProfile {
  unitPreference: UnitPreference;
  dmPrivacy: DmPrivacy;
  themePreference: ThemePreference;
  email?: string | null;
}

export interface Club {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  homeArea: string;
  city: string;
  coverImageUrl: string | null;
  joinPolicy: ClubJoinPolicy;
  createdBy: string;
  createdAt: string;
  memberCount: number;
}

export interface ClubMember {
  clubId: string;
  userId: string;
  role: ClubRole;
  status: ClubMemberStatus;
  joinedAt: string;
  profile?: PublicProfile;
}

export interface PaceGroupTemplate {
  id?: string;
  label: string;
  paceSecPerKm: number;
  paceRangeLabel: string;
  pacerId: string | null;
  maxCapacity: number | null;
  sortOrder: number;
}

export interface RunPaceGroup {
  id: string;
  runId: string;
  label: string;
  paceSecPerKm: number;
  paceRangeLabel: string;
  pacerId: string | null;
  pacer?: PublicProfile | null;
  maxCapacity: number | null;
  sortOrder: number;
  goingCount: number;
  waitlistCount: number;
}

export interface RunSeries {
  id: string;
  clubId: string;
  createdBy: string;
  title: string;
  description: string;
  recurrenceFreq: RecurrenceFreq;
  dayOfWeek: number;
  startTimeLocal: string;
  timezone: string;
  anchorDate: string;
  durationEstMin: number;
  distanceKm: number;
  targetPaceSecPerKm: number;
  meetingPointName: string;
  meetingPointNotes: string;
  area: string;
  lat: number;
  lng: number;
  routePolyline: LatLngTuple[] | null;
  elevationGainM: number;
  maxCapacity: number | null;
  tags: RunTag[];
  defaultPaceGroups: PaceGroupTemplate[];
  isPaused: boolean;
  materializedThrough: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Run {
  id: string;
  slug: string;
  runType: RunType;
  clubId: string | null;
  club?: Pick<Club, "id" | "slug" | "name" | "coverImageUrl"> | null;
  seriesId: string | null;
  seriesOccurrenceDate: string | null;
  isSeriesOverride: boolean;
  hostId: string;
  host?: PublicProfile | null;
  title: string;
  description: string;
  startsAt: string;
  durationEstMin: number;
  distanceKm: number;
  targetPaceSecPerKm: number;
  meetingPointName: string;
  meetingPointNotes: string;
  area: string;
  lat: number;
  lng: number;
  routePolyline: LatLngTuple[] | null;
  elevationGainM: number;
  maxCapacity: number | null;
  requiresHostApproval: boolean;
  tags: RunTag[];
  status: RunStatus;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  goingCount: number;
  waitlistCount: number;
  locationMasked?: boolean;
}

export interface RunRsvp {
  id: string;
  runId: string;
  userId: string;
  paceGroupId: string | null;
  status: RsvpStatus;
  waitlistedAt: string | null;
  joinedAt: string;
  updatedAt: string;
  profile?: PublicProfile;
}

export interface RunMessage {
  id: string;
  runId: string;
  authorId: string;
  author?: PublicProfile | null;
  body: string;
  isAnnouncement: boolean;
  isPinned: boolean;
  createdAt: string;
}

export interface RunRecap {
  id: string;
  runId: string;
  authorId: string;
  author?: PublicProfile | null;
  caption: string;
  photoUrls: string[];
  /** Relative storage object paths when applicable (used for cleanup on delete) */
  storagePaths?: string[];
  actualDistanceKm: number | null;
  createdAt: string;
  kudosCount: number;
  viewerHasKudoed: boolean;
}

export interface RunDetail {
  run: Run;
  paceGroups: RunPaceGroup[];
  myRsvp: RunRsvp | null;
  attendees: RunRsvp[];
  pendingRequests: RunRsvp[];
  messages: RunMessage[];
  recaps: RunRecap[];
  canManageRun: boolean;
  canPostAnnouncement: boolean;
}

export interface MyRunItem {
  run: Run;
  myRsvp: RunRsvp | null;
  paceGroupLabel: string | null;
  isHosting: boolean;
  isPacing: boolean;
}

export interface ClubDetail {
  club: Club;
  myMembership: ClubMember | null;
  members: ClubMember[];
  pendingMembers: ClubMember[];
  series: RunSeries[];
  upcomingRuns: Run[];
  canManageClub: boolean;
  isOwner: boolean;
}

export interface RunnerProfileDetail {
  profile: PublicProfile;
  isFollowing: boolean;
  isFollowedBy: boolean;
  isRunningBuddy: boolean;
  isBlockedByViewer: boolean;
  dmEligibility: ClientDmEligibilityReason;
  clubs: Array<{ club: Club; role: ClubRole }>;
  upcomingRuns: Run[];
  pastRuns: Run[];
}

export interface DmThread {
  id: string;
  participantA: string;
  participantB: string;
  peer: PublicProfile;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  unreadCount: number;
  createdAt: string;
}

export interface DmMessage {
  id: string;
  threadId: string;
  senderId: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl: string;
  read: boolean;
  createdAt: string;
}

export interface RunFilters {
  type?: "all" | "club" | "casual";
  area?: string;
  minPaceSecPerKm?: number | null;
  maxPaceSecPerKm?: number | null;
  distanceBucket?: "all" | "lt5" | "5to10" | "10to21" | "21plus";
  tag?: RunTag | "";
  dateWindow?: "today" | "week" | "month" | "all";
  query?: string;
  includePast?: boolean;
}

export interface ClubFilters {
  area?: string;
  joinPolicy?: "all" | ClubJoinPolicy;
  query?: string;
}

export interface OfflineRunRecord {
  key: string;
  namespace: string;
  id: string;
  slug: string;
  runType: RunType;
  title: string;
  startsAt: string;
  durationEstMin: number;
  distanceKm: number;
  targetPaceSecPerKm: number;
  elevationGainM: number;
  tags: RunTag[];
  status: RunStatus;
  meetingPointName: string;
  meetingPointNotes: string;
  area: string;
  lat: number;
  lng: number;
  paceGroupLabel: string | null;
  routePolyline: LatLngTuple[] | null;
  lastSyncedAt: string;
}

export interface ParsedGpxRoute {
  name: string | null;
  distanceKm: number;
  elevationGainM: number;
  polyline: LatLngTuple[];
  pointCount: number;
}
