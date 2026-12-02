import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockSendNotification, mockSetVapidDetails, MockWebPushError } = vi.hoisted(() => {
  class HoistedWebPushError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  }
  return {
    mockSendNotification: vi.fn(),
    mockSetVapidDetails: vi.fn(),
    MockWebPushError: HoistedWebPushError,
  };
});

vi.mock("web-push", () => ({
  sendNotification: (...args: unknown[]) => mockSendNotification(...args),
  setVapidDetails: (...args: unknown[]) => mockSetVapidDetails(...args),
  WebPushError: MockWebPushError,
}));

const mockServerSupabase = {
  auth: {
    getUser: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    verifyOtp: vi.fn(),
  },
};

const mockAdminSupabase = {
  from: vi.fn(),
  rpc: vi.fn(),
};

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => mockServerSupabase),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => mockAdminSupabase),
}));

import { GET as authCallbackGet } from "@/app/auth/callback/route";
import {
  _resetGeocodeStateForTests,
  GET as geocodeGet,
} from "@/app/api/geocode/route";
import {
  _resetPushSendRateLimitForTests,
  POST as pushSendPost,
} from "@/app/api/push/send/route";
import {
  DELETE as pushSubscribeDelete,
  POST as pushSubscribePost,
} from "@/app/api/push/subscribe/route";
import { POST as materializePost } from "@/app/api/series/materialize/route";

const ORIGINAL_ENV = { ...process.env };

function enableSupabaseEnv() {
  process.env.NEXT_PUBLIC_DEMO_MODE = "false";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
}

function enableVapidEnv() {
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "vapid-pub";
  process.env.VAPID_PRIVATE_KEY = "vapid-priv";
  process.env.VAPID_SUBJECT = "mailto:ops@tubwiggles.example";
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...ORIGINAL_ENV };
  _resetPushSendRateLimitForTests();
  _resetGeocodeStateForTests();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("GET /auth/callback", () => {
  it("redirects to /auth when next is omitted in Demo Mode and guards open redirects", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";

    const resOmitted = await authCallbackGet(new NextRequest("http://localhost:3000/auth/callback"));
    expect(resOmitted.headers.get("location")).toBe("http://localhost:3000/auth");

    const resValid = await authCallbackGet(
      new NextRequest("http://localhost:3000/auth/callback?next=/my-runs")
    );
    expect(resValid.headers.get("location")).toBe("http://localhost:3000/my-runs");

    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com"]) {
      const resBad = await authCallbackGet(
        new NextRequest(`http://localhost:3000/auth/callback?next=${encodeURIComponent(bad)}`)
      );
      expect(resBad.headers.get("location")).toBe("http://localhost:3000/");
    }
  });

  it("redirects failed Supabase code exchange to /auth?error=auth_callback_failed", async () => {
    enableSupabaseEnv();
    mockServerSupabase.auth.exchangeCodeForSession.mockResolvedValueOnce({
      error: { message: "bad code" },
    });
    const res = await authCallbackGet(
      new NextRequest("http://localhost:3000/auth/callback?code=invalid")
    );
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/auth?error=auth_callback_failed"
    );
  });
});

describe("POST/DELETE /api/push/subscribe", () => {
  it("returns Demo Mode 200 and validates auth, VAPID 503, SSRF endpoints, normalization, and 5-sub cap", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    const demoRes = await pushSubscribePost(
      new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(demoRes.status).toBe(200);
    expect(await demoRes.json()).toEqual({ mode: "demo", stored: false });

    // Supabase Mode unauthenticated -> 401
    enableSupabaseEnv();
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    const unauth = await pushSubscribePost(
      new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(unauth.status).toBe(401);

    // VAPID unconfigured -> 503
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u1" } } });
    const noVapid = await pushSubscribePost(
      new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(noVapid.status).toBe(503);

    // SSRF & malformed endpoints -> 400
    enableVapidEnv();
    for (const badEndpoint of [
      "https://169.254.169.254/latest/meta-data",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://fcm.googleapis.com/",
      "http://fcm.googleapis.com/fcm/send/abc",
    ]) {
      mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u1" } } });
      const badRes = await pushSubscribePost(
        new NextRequest("http://localhost:3000/api/push/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: badEndpoint,
            keys: { p256dh: "p", auth: "a" },
          }),
        })
      );
      expect(badRes.status).toBe(400);
    }

    // Valid uppercase hostname normalized + capped at 5
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u1" } } });
    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const deleteInSpy = vi.fn().mockResolvedValue({ error: null });
    mockAdminSupabase.from.mockImplementation(() => ({
      upsert: upsertSpy,
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }, { id: "6" }],
          }),
        }),
      }),
      delete: () => ({
        in: deleteInSpy,
      }),
    }));

    const okRes = await pushSubscribePost(
      new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({
          endpoint: "https://FCM.GOOGLEAPIS.COM/fcm/send/token123",
          keys: { p256dh: "pub", auth: "sec" },
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.endpoint).toBe("https://fcm.googleapis.com/fcm/send/token123");
    expect(deleteInSpy).toHaveBeenCalledWith("id", ["6"]);

    // DELETE unauthenticated -> 401
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    const delUnauth = await pushSubscribeDelete(
      new NextRequest("http://localhost:3000/api/push/subscribe", {
        method: "DELETE",
        body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/token123" }),
      })
    );
    expect(delUnauth.status).toBe(401);
  });
});

describe("POST /api/push/send", () => {
  it("handles Demo Mode, self_test auth/throttle, webhook secret/claim, VAPID check, dispatch, and 410 pruning", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    const demoRes = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        body: JSON.stringify({ mode: "self_test" }),
      })
    );
    expect(demoRes.status).toBe(200);
    expect(await demoRes.json()).toEqual({ delivered: 0, disabled: true, reason: "demo_mode" });

    enableSupabaseEnv();

    // Mode A self_test unauth -> 401
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    const unauthTest = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        body: JSON.stringify({ mode: "self_test" }),
      })
    );
    expect(unauthTest.status).toBe(401);

    // Mode A self_test throttle 5/min -> 6th returns 429
    for (let i = 0; i < 6; i++) {
      mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u-throttle" } } });
      const res = await pushSendPost(
        new NextRequest("http://localhost:3000/api/push/send", {
          method: "POST",
          body: JSON.stringify({ mode: "self_test" }),
        })
      );
      if (i < 5) expect(res.status).toBe(200);
      else expect(res.status).toBe(429);
    }

    // Mode B without PUSH_WEBHOOK_SECRET -> 503
    delete process.env.PUSH_WEBHOOK_SECRET;
    const noSecret = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        body: JSON.stringify({ type: "INSERT", table: "push_outbox", record: { id: "ob-1" } }),
      })
    );
    expect(noSecret.status).toBe(503);

    // Mode B invalid bearer -> 401
    process.env.PUSH_WEBHOOK_SECRET = "super-secret";
    const badBearer = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
        body: JSON.stringify({ type: "INSERT", table: "push_outbox", record: { id: "ob-1" } }),
      })
    );
    expect(badBearer.status).toBe(401);

    // Mode B already claimed (maybeSingle -> null) -> skipped: true
    mockAdminSupabase.rpc.mockReturnValueOnce({
      maybeSingle: async () => ({ data: null, error: null }),
    });
    const skipped = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        headers: { authorization: "Bearer super-secret" },
        body: JSON.stringify({ type: "INSERT", table: "push_outbox", record: { id: "ob-1" } }),
      })
    );
    expect(skipped.status).toBe(200);
    expect(await skipped.json()).toEqual({ delivered: 0, skipped: true });

    // Mode B claimed row + VAPID unset -> disabled: true
    mockAdminSupabase.rpc.mockReturnValueOnce({
      maybeSingle: async () => ({
        data: {
          id: "ob-2",
          target_user_ids: ["u1"],
          type: "announcement",
          title: "Rain check",
          body: "Meet under shelter",
          link_url: "/runs/test",
        },
        error: null,
      }),
    });
    const vapidOff = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        headers: { authorization: "Bearer super-secret" },
        body: JSON.stringify({ type: "INSERT", table: "push_outbox", record: { id: "ob-2" } }),
      })
    );
    expect(vapidOff.status).toBe(200);
    expect(await vapidOff.json()).toEqual({
      delivered: 0,
      disabled: true,
      reason: "vapid_unconfigured",
    });

    // Mode B full dispatch with timeout: 3000 and 410 subscription pruning
    enableVapidEnv();
    mockAdminSupabase.rpc.mockReturnValueOnce({
      maybeSingle: async () => ({
        data: {
          id: "ob-3",
          target_user_ids: ["u1"],
          type: "announcement",
          title: "Rain check",
          body: "Meet under shelter",
          link_url: "/runs/test",
        },
        error: null,
      }),
    });
    const prunedSpy = vi.fn().mockResolvedValue({ error: null });
    mockAdminSupabase.from.mockImplementation(() => ({
      select: () => ({
        in: async () => ({
          data: [
            { id: "sub-ok", endpoint: "https://fcm.googleapis.com/fcm/send/1", p256dh: "p1", auth: "a1" },
            { id: "sub-gone", endpoint: "https://fcm.googleapis.com/fcm/send/2", p256dh: "p2", auth: "a2" },
          ],
          error: null,
        }),
      }),
      delete: () => ({
        in: prunedSpy,
      }),
    }));
    mockSendNotification
      .mockResolvedValueOnce({ statusCode: 201 })
      .mockRejectedValueOnce(new MockWebPushError("Gone", 410));

    const sent = await pushSendPost(
      new NextRequest("http://localhost:3000/api/push/send", {
        method: "POST",
        headers: { authorization: "Bearer super-secret" },
        body: JSON.stringify({ type: "INSERT", table: "push_outbox", record: { id: "ob-3" } }),
      })
    );
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ delivered: 1, pruned: 1, failed: 0 });
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(String),
      { timeout: 3000 }
    );
    expect(prunedSpy).toHaveBeenCalledWith("id", ["sub-gone"]);
  });
});

describe("POST /api/series/materialize", () => {
  it("validates Demo Mode, horizonWeeks, CRON_SECRET 503/401, non-cron seriesId 400, and cron pruning + materialization", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    const demo = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        body: JSON.stringify({ horizonWeeks: 6 }),
      })
    );
    expect(demo.status).toBe(200);
    expect(await demo.json()).toEqual({ mode: "demo", created: 0 });

    enableSupabaseEnv();

    // Invalid horizonWeeks -> 400
    const badHorizon = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        body: JSON.stringify({ horizonWeeks: 99 }),
      })
    );
    expect(badHorizon.status).toBe(400);

    // Bearer supplied while CRON_SECRET unset -> 503
    delete process.env.CRON_SECRET;
    const unsetCron = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        headers: { authorization: "Bearer anything" },
        body: JSON.stringify({}),
      })
    );
    expect(unsetCron.status).toBe(503);

    // Invalid Cron Bearer -> 401
    process.env.CRON_SECRET = "cron-secret";
    const badCron = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
        body: JSON.stringify({}),
      })
    );
    expect(badCron.status).toBe(401);

    // Non-cron omitting seriesId -> 400
    const missingSeries = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(missingSeries.status).toBe(400);

    // Valid Cron: prunes stale push_outbox, skips dates <= materialized_through, invokes materialize_run_occurrence
    const outboxLtSpy = vi.fn().mockResolvedValue({ error: null });
    const futureDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    mockAdminSupabase.from.mockImplementation((table: string) => {
      if (table === "push_outbox") {
        return { delete: () => ({ lt: outboxLtSpy }) };
      }
      if (table === "run_series") {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: "33333333-3333-4333-8333-333333333301",
                  club_id: "22222222-2222-4222-8222-222222222201",
                  created_by: "11111111-1111-4111-8111-111111111101",
                  title: "Weekly Bay",
                  description: "",
                  recurrence_freq: "weekly",
                  day_of_week: 3,
                  start_time_local: "19:00",
                  timezone: "Asia/Singapore",
                  anchor_date: "2026-01-01",
                  duration_est_min: 60,
                  distance_km: 8,
                  target_pace_sec_per_km: 330,
                  meeting_point_name: "Helix",
                  meeting_point_notes: "",
                  area: "Marina Bay",
                  lat: 1.2876,
                  lng: 103.8607,
                  route_polyline: null,
                  elevation_gain_m: 10,
                  max_capacity: 50,
                  tags: [],
                  default_pace_groups: [],
                  is_paused: false,
                  materialized_through: futureDate,
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-01-01T00:00:00Z",
                },
              ],
              error: null,
            }),
          }),
        };
      }
      return {
        select: () => ({
          in: async () => ({
            data: [{ id: "22222222-2222-4222-8222-222222222201", slug: "marina-bay-striders" }],
          }),
        }),
      };
    });
    mockAdminSupabase.rpc.mockResolvedValue({ data: "new-run-id", error: null });

    const okCron = await materializePost(
      new NextRequest("http://localhost:3000/api/series/materialize", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret" },
        body: JSON.stringify({ horizonWeeks: 6 }),
      })
    );
    expect(okCron.status).toBe(200);
    expect(outboxLtSpy).toHaveBeenCalled();
    expect(mockAdminSupabase.rpc).toHaveBeenCalledWith(
      "materialize_run_occurrence",
      expect.objectContaining({ p_series_id: "33333333-3333-4333-8333-333333333301" })
    );
  });
});

describe("GET /api/geocode", () => {
  it("validates query length, Supabase auth, and Demo Mode preset results", async () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";

    const shortQ = await geocodeGet(new NextRequest("http://localhost:3000/api/geocode?q=a"));
    expect(shortQ.status).toBe(400);

    const longQ = await geocodeGet(
      new NextRequest(`http://localhost:3000/api/geocode?q=${"a".repeat(101)}`)
    );
    expect(longQ.status).toBe(400);

    const demoOk = await geocodeGet(new NextRequest("http://localhost:3000/api/geocode?q=Marina"));
    expect(demoOk.status).toBe(200);
    const json = await demoOk.json();
    expect(json.source).toBe("presets");
    expect(json.results[0].area).toBe("Marina Bay");

    enableSupabaseEnv();
    mockServerSupabase.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    const unauth = await geocodeGet(new NextRequest("http://localhost:3000/api/geocode?q=Marina"));
    expect(unauth.status).toBe(401);
  });
});
