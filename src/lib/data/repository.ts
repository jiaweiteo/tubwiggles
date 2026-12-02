import type {
  ClientDmEligibilityReason,
  Club,
  ClubDetail,
  ClubFilters,
  ClubJoinPolicy,
  ClubMember,
  ClubRole,
  DmMessage,
  DmPrivacy,
  DmThread,
  LatLngTuple,
  MyRunItem,
  NotificationItem,
  PaceGroupTemplate,
  PublicProfile,
  RecurrenceFreq,
  ReportReason,
  ReportTargetType,
  Run,
  RunDetail,
  RunFilters,
  RunMessage,
  RunRecap,
  RunRsvp,
  RunSeries,
  RunTag,
  RunnerProfileDetail,
  ThemePreference,
  UnitPreference,
  UserProfile,
} from "@/lib/types";

export interface ProfilePatch {
  handle?: string;
  displayName?: string;
  avatarUrl?: string | null;
  bio?: string;
  homeArea?: string;
  preferredPaceSecPerKm?: number | null;
  preferredDistanceKm?: number | null;
  unitPreference?: UnitPreference;
  dmPrivacy?: DmPrivacy;
  themePreference?: ThemePreference;
}

export interface CreateCasualRunInput {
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
}

export interface CreateClubRunOrSeriesInput {
  clubId: string;
  mode: "single" | "recurring";
  title: string;
  description: string;
  startsAt?: string;
  recurrenceFreq?: RecurrenceFreq;
  dayOfWeek?: number;
  startTimeLocal?: string;
  timezone?: string;
  anchorDate?: string;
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
  paceGroups: PaceGroupTemplate[];
}

export interface RunOccurrencePatch {
  title?: string;
  description?: string;
  startsAt?: string;
  durationEstMin?: number;
  distanceKm?: number;
  targetPaceSecPerKm?: number;
  meetingPointName?: string;
  meetingPointNotes?: string;
  area?: string;
  lat?: number;
  lng?: number;
  routePolyline?: LatLngTuple[] | null;
  elevationGainM?: number;
  maxCapacity?: number | null;
  tags?: RunTag[];
  paceGroups?: PaceGroupTemplate[];
}

export interface RunSeriesPatch {
  isPaused?: boolean;
  title?: string;
  description?: string;
  startTimeLocal?: string;
  timezone?: string;
  durationEstMin?: number;
  distanceKm?: number;
  targetPaceSecPerKm?: number;
  meetingPointName?: string;
  meetingPointNotes?: string;
  area?: string;
  lat?: number;
  lng?: number;
  routePolyline?: LatLngTuple[] | null;
  elevationGainM?: number;
  maxCapacity?: number | null;
  tags?: RunTag[];
  defaultPaceGroups?: PaceGroupTemplate[];
}

export interface CreateClubInput {
  name: string;
  slug?: string;
  tagline: string;
  description: string;
  homeArea: string;
  city?: string;
  coverImageUrl?: string | null;
  joinPolicy: ClubJoinPolicy;
}

export interface ClubPatch {
  name?: string;
  tagline?: string;
  description?: string;
  homeArea?: string;
  coverImageUrl?: string | null;
  joinPolicy?: ClubJoinPolicy;
}

export interface PostRecapInput {
  caption: string;
  photoPaths: string[];
  photoUrls?: string[];
  actualDistanceKm: number | null;
}

export interface SubmitReportInput {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details: string;
}

export type RealtimeChannelKey =
  | "notifications"
  | "dm-inbox"
  | `run:${string}`
  | `dm:${string}`;

export interface MediaUploadResult {
  path: string;
  url: string;
}

export interface AuthSlice {
  getCurrentUser(): Promise<UserProfile | null>;
  signInWithPassword(email: string, password: string): Promise<UserProfile>;
  signUpWithPassword(
    email: string,
    password: string,
    displayName: string
  ): Promise<{ user: UserProfile | null; confirmationRequired: boolean }>;
  signInWithMagicLink(email: string, next?: string): Promise<void>;
  signInWithGoogle(next?: string): Promise<void>;
  signOut(): Promise<void>;
  getProfileByHandle(handle: string): Promise<RunnerProfileDetail | null>;
  updateProfile(patch: ProfilePatch): Promise<UserProfile>;
  listBlockedUsers(): Promise<PublicProfile[]>;
}

export interface RunsSlice {
  listRuns(filters?: RunFilters): Promise<Run[]>;
  listMyRuns(): Promise<{
    runs: MyRunItem[];
    fromOfflineCache: boolean;
    lastSyncedAt: string | null;
  }>;
  getRunDetail(idOrSlug: string): Promise<{
    detail: RunDetail | null;
    fromOfflineCache: boolean;
    lastSyncedAt: string | null;
  }>;
  createCasualRun(input: CreateCasualRunInput): Promise<Run>;
  createClubRunOrSeries(
    input: CreateClubRunOrSeriesInput
  ): Promise<{ run?: Run; series?: RunSeries; createdCount: number }>;
  updateRunOccurrence(runId: string, patch: RunOccurrencePatch): Promise<Run>;
  cancelRunOccurrence(runId: string, reason?: string): Promise<Run>;
  updateRunSeries(seriesId: string, patch: RunSeriesPatch): Promise<RunSeries>;
  materializeClubSeries(seriesId: string, horizonWeeks?: number): Promise<{ created: number }>;
  rsvpToRun(runId: string, paceGroupId?: string | null): Promise<RunRsvp>;
  cancelRsvp(runId: string): Promise<RunRsvp>;
  decideRsvpRequest(rsvpId: string, approve: boolean): Promise<RunRsvp>;
}

export interface ClubsSlice {
  listClubs(filters?: ClubFilters): Promise<Club[]>;
  getClubBySlug(slug: string): Promise<ClubDetail | null>;
  createClub(input: CreateClubInput): Promise<Club>;
  updateClub(clubId: string, patch: ClubPatch): Promise<Club>;
  deleteClub(clubId: string): Promise<void>;
  joinOrRequestClub(clubId: string): Promise<ClubMember>;
  leaveClub(clubId: string): Promise<void>;
  removeClubMember(clubId: string, userId: string): Promise<void>;
  decideClubMember(clubId: string, userId: string, approve: boolean): Promise<void>;
  updateClubMemberRole(clubId: string, userId: string, role: ClubRole): Promise<ClubMember>;
  transferClubOwnership(clubId: string, targetUserId: string): Promise<void>;
}

export interface SocialSlice {
  postRunMessage(
    runId: string,
    body: string,
    opts?: { isAnnouncement?: boolean; isPinned?: boolean }
  ): Promise<RunMessage>;
  togglePinMessage(messageId: string, pinned: boolean): Promise<RunMessage>;
  deleteRunMessage(messageId: string): Promise<void>;
  postRecap(runId: string, input: PostRecapInput): Promise<RunRecap>;
  deleteRecap(recapId: string): Promise<void>;
  toggleRecapKudo(recapId: string): Promise<{ viewerHasKudoed: boolean; kudosCount: number }>;
  toggleFollow(targetUserId: string): Promise<{ isFollowing: boolean }>;
  blockUser(targetUserId: string): Promise<void>;
  unblockUser(targetUserId: string): Promise<void>;
  submitReport(input: SubmitReportInput): Promise<void>;
}

export interface MessagingSlice {
  listDmCandidates(query?: string, limit?: number): Promise<PublicProfile[]>;
  getDmEligibility(targetUserId: string): Promise<ClientDmEligibilityReason>;
  listDmThreads(): Promise<DmThread[]>;
  getOrCreateDmThread(targetUserId: string): Promise<DmThread>;
  listDmMessages(threadId: string): Promise<DmMessage[]>;
  sendDmMessage(threadId: string, body: string): Promise<DmMessage>;
  markThreadRead(threadId: string): Promise<number>;
}

export interface NotificationsSlice {
  listNotifications(): Promise<NotificationItem[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}

export interface DataRepository {
  auth: AuthSlice;
  runs: RunsSlice;
  clubs: ClubsSlice;
  social: SocialSlice;
  messaging: MessagingSlice;
  notifications: NotificationsSlice;
  uploadMedia(
    bucket: "avatars" | "club-covers" | "run-recaps",
    file: File | Blob,
    opts?: { clubId?: string }
  ): Promise<MediaUploadResult>;
  subscribe(channel: RealtimeChannelKey, onEvent: () => void): () => void;
}
