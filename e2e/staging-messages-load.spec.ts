import { expect, test, type APIRequestContext } from "playwright/test";

/**
 * Load check for live Messages + sidebar counts (STAGING ONLY, opt-in:
 * E2E_LOAD=1). Simulates 20 people with Messages open for 2 minutes, each
 * doing what the page does: the version check every 2.5 s (with an open
 * conversation) and /api/nav-counts every 30 s, while two of them exchange a
 * message every 10 s. Reports request latency; the host samples the app
 * container's CPU / memory meanwhile (see direct-messages.md).
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const A = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const B = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const CLIENTS = 20;
const DURATION_MS = 120_000;

test.skip(process.env.E2E_LOAD !== "1" || !/:3443\b/.test(BASE) || !A || !B, "opt-in load check on staging");
test.use({ ignoreHTTPSErrors: true });

test("load: 20 people with Messages open for 2 minutes", async ({ browser }) => {
  test.setTimeout(DURATION_MS + 120_000);
  const login = async (email: string) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE });
    const page = await context.newPage();
    await page.goto("/login");
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
    return context.request;
  };
  const [ra, rb] = await Promise.all([login(A), login(B)]);
  const list = (await (await ra.get("/api/messages/conversations")).json()) as { conversations: { id: string }[] };
  let conversation: string | undefined = list.conversations[0]?.id;
  if (!conversation) {
    const lastName = (process.env.E2E_APPROVER_NAME ?? "").split(" ").at(-1) ?? "";
    const people = (await (await ra.get(`/api/messages/people?q=${encodeURIComponent(lastName)}`)).json()) as {
      people: { userId: string }[];
    };
    const started = await ra.post("/api/messages/conversations", {
      data: { participantUserIds: [people.people[0]?.userId], body: "E2E load: start" },
    });
    conversation = ((await started.json()) as { conversationId?: string }).conversationId;
  }
  expect(conversation, "a conversation from the messages spec").toBeTruthy();

  const latencies: number[] = [];
  let errors = 0;
  const timed = async (r: APIRequestContext, url: string) => {
    const t = Date.now();
    const res = await r.get(url).catch(() => null);
    latencies.push(Date.now() - t);
    if (!res || !res.ok()) errors += 1;
  };
  const end = Date.now() + DURATION_MS;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const client = async (i: number) => {
    const r = i % 2 === 0 ? ra : rb;
    await sleep(Math.random() * 2500);
    let nextCounts = 0;
    while (Date.now() < end) {
      await timed(r, `/api/messages/version?conversation=${conversation}`);
      if (Date.now() >= nextCounts) {
        await timed(r, "/api/nav-counts");
        nextCounts = Date.now() + 30_000;
      }
      await sleep(2500);
    }
  };
  const chatter = async () => {
    let n = 0;
    while (Date.now() < end) {
      await rb.post(`/api/messages/conversations/${conversation}/messages`, { data: { body: `E2E load ${n++}` } });
      await sleep(10_000);
    }
  };
  await Promise.all([...Array.from({ length: CLIENTS }, (_, i) => client(i)), chatter()]);

  latencies.sort((x, y) => x - y);
  const pct = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))];
  console.log(
    `load: ${latencies.length} requests in ${DURATION_MS / 1000} s (${(latencies.length / (DURATION_MS / 1000)).toFixed(1)}/s), ` +
      `p50 ${pct(50)} ms, p95 ${pct(95)} ms, max ${latencies.at(-1)} ms, errors ${errors}`,
  );
  expect(errors).toBe(0);
  expect(pct(95)).toBeLessThan(1500);
});
