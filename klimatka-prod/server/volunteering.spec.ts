import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "./index.js";
import { createSupabaseClient, sha256 } from "./supabase.js";

vi.mock("./supabase.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./supabase.js")>(),
  createSupabaseClient: vi.fn(),
}));

const path = "/api/volunteering";
const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const external = "33333333-3333-4333-8333-333333333333";
const created = "abcdef01-4444-4444-8444-444444444444";
const input = {
  date: "2026-06-11", name: "Jornada", hoursPerParticipant: 1.25,
  participants: 4, hourlyRate: 12.3456, currency: "USD", peopleReached: 20,
};
const stored = {
  date: input.date, name: input.name, hours_per_participant: input.hoursPerParticipant,
  participants: input.participants, hourly_rate: input.hourlyRate,
  currency: input.currency, people_reached: input.peopleReached,
};
let rows: Array<typeof stored & { id: string; company_id: string; created_by: string }>;
let ranges: Array<[number, number]>;
let server: Server;
let origin: string;
const rpc = vi.fn();

function from(table: string, token: string) {
  const filters: Record<string, string> = {};
  const order: string[] = [];
  const query = {
    select: () => query,
    eq: (key: string, value: string) => { filters[key] = value; return query; },
    is: () => query,
    order: (key: string, options?: { ascending: boolean }) => {
      order.push(`${key} ${options?.ascending === false ? "DESC" : "ASC"}`);
      return query;
    },
    maybeSingle: async () => ({
      data: table === "profiles" ? null : rows.find((row) => row.id === filters.id && row.company_id === filters.company_id) ?? null,
      error: null,
    }),
    range: async (start: number, end: number) => {
      expect(table).toBe("volunteering_activities");
      expect(order).toEqual(["date DESC", "id DESC"]);
      ranges.push([start, end]);
      const sorted = rows.filter((row) => row.company_id === filters.company_id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
      // Simulate a PostgREST row cap smaller than the requested range.
      return { data: sorted.slice(start, Math.min(end + 1, start + 1)), error: null };
    },
    then: (resolve: (value: unknown) => unknown) => {
      expect(table).toBe("company_memberships");
      const companyIds = token === "no-company" ? [] : ["company-a", ...(token === "admin" ? ["company-b"] : [])];
      return resolve({ data: companyIds.map((id) => ({
        role: token === "admin" ? "admin" : "member",
        company: { id, name: id, rif: "J-123", company_email: "test@example.com", employee_count: 1 },
      })), error: null });
    },
  };
  return query;
}

async function request(method: string, url = path, token = "member", company = "company-a", body?: unknown, raw = false) {
  const response = await fetch(`${origin}${url}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "x-klimatka-company-id": company,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: raw ? String(body) : JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  server = await new Promise<Server>((resolve) => {
    const listener = createServer().listen(0, "127.0.0.1", () => resolve(listener));
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.stubEnv("KLIMATKA_ENVIRONMENT_WRITE_SECRET", "test-write-secret");
  ranges = [];
  rows = [
    { ...stored, id: first, company_id: "company-a", created_by: "member" },
    { ...stored, id: second, company_id: "company-a", created_by: "other-member" },
    { ...stored, date: "2026-06-12", id: external, company_id: "company-b", created_by: "admin" },
    { ...stored, date: "2026-06-10", id: created, company_id: "company-a", created_by: "member" },
  ];
  rpc.mockReset();
  vi.mocked(createSupabaseClient).mockImplementation((token) => ({
    auth: { getUser: async (credential: string) => ({ data: { user: { id: credential } }, error: null }) },
    from: (table: string) => from(table, token ?? ""),
    rpc,
  }) as unknown as ReturnType<typeof createSupabaseClient>);
});

describe("production volunteering API", () => {
  it("requires authentication and a membership in the selected company", async () => {
    expect((await request("GET", path, "")).status).toBe(401);
    expect((await request("GET", path, "no-company")).status).toBe(409);
    expect((await request("GET", path, "member", "company-b")).status).toBe(409);
  });

  it("pages by date and ID within the active company even for a multi-company admin", async () => {
    const result = await request("GET", path, "admin");
    expect(result.status).toBe(200);
    expect(result.body.map((row: { id: string }) => row.id)).toEqual([second, first, created]);
    expect(ranges).toEqual([[0, 999], [1, 1000], [2, 1001], [3, 1002]]);
    expect(result.body[0]).toMatchObject({ ...input, totalHours: 5, totalValue: 61.73 });
    const switched = await request("GET", path, "admin", "company-b");
    expect(switched.body.map((row: { id: string }) => row.id)).toEqual([external]);
  });

  it("validates writes and creates from an allowlist via the guarded RPC", async () => {
    expect((await request("POST", path, "member", "company-a", "{", true))).toMatchObject({ status: 400, body: { message: expect.any(String) } });
    for (const invalid of [{ hoursPerParticipant: 1.111 }, { hourlyRate: 1.11111 }, { participants: 0 }, { currency: "ZZZ" }, { participants: 1000000, hoursPerParticipant: 1000, hourlyRate: 1000000 }]) {
      expect((await request("POST", path, "member", "company-a", { ...input, ...invalid })).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: { ...stored, id: created, created_by: "member" }, error: null });
    const result = await request("POST", path, "member", "company-a", { ...input, name: " Jornada ", id: external, createdByUserId: "admin", totalValue: 0 });
    expect(result).toEqual({ status: 201, body: {
      ...input, id: created, reference: `VOL-${created.toUpperCase()}`, createdByUserId: "member", totalHours: 5, totalValue: 61.73,
    } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("klimatka_save_volunteering_activity", {
      p_secret_hash: sha256("test-write-secret"), p_company_id: "company-a", p_date: input.date,
      p_name: input.name, p_hours_per_participant: input.hoursPerParticipant, p_participants: input.participants,
      p_hourly_rate: input.hourlyRate, p_currency: input.currency, p_people_reached: input.peopleReached,
    });
  });

  it("distinguishes invalid IDs, unavailable records, and in-company edit denials", async () => {
    expect((await request("PATCH", `${path}/not-a-uuid`, "member", "company-a", input)).status).toBe(400);
    expect((await request("PATCH", `${path}/${external}`, "admin", "company-a", input)).status).toBe(404);
    expect((await request("PATCH", `${path}/${second}`, "member", "company-a", input)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([["member", first, "member"], ["admin", second, "other-member"]])("lets %s edit allowed records without replacing identity", async (token, id, creator) => {
    rpc.mockResolvedValueOnce({ data: { ...stored, id, created_by: creator, participants: 8 }, error: null });
    const result = await request("PATCH", `${path}/${id}`, token, "company-a", { participants: 8, id: external, createdByUserId: "admin" });
    expect(result).toMatchObject({ status: 200, body: { id, createdByUserId: creator, participants: 8, totalHours: 10, totalValue: 123.46 } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("klimatka_save_volunteering_activity", expect.objectContaining({
      p_id: id, p_company_id: "company-a", p_participants: 8, p_name: input.name,
    }));
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_created_by");
  });
});
