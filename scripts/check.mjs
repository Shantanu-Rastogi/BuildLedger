// BuildLedger end-to-end verification suite.
//
//   npm run check                          (boots an isolated Next server against a temp DB file)
//   node scripts/check.mjs http://host:port (or point at an existing fresh server)
//
// Exercises authentication, security headers, strict 3-role RBAC, PDF contract parsing & manual
// entry, milestone billing, demand/receipt/SOA PDFs, Sec 194-IA TDS, RERA overdue interest &
// bulk reminders, Tally/Excel CSV exports, payment email auto-reconciliation, inventory usage
// logging & order indents, tower creation, and team/settings administration.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { PDFDocument, StandardFonts } = await import(pathToFileURL(require.resolve("pdf-lib")).href);

let BASE = process.argv[2] || process.env.BASE_URL || "";
let childServer = null;
let tempDbPath = null;

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` -> ${detail}` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

function section(title) {
  console.log(`\n== ${title}`);
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 3400;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/login`, { redirect: "manual" });
      if (res.status === 200) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for isolated BuildLedger server at ${url}`);
}

async function startIsolatedServer() {
  const port = await findFreePort();
  tempDbPath = path.join(os.tmpdir(), `buildledger-e2e-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.json`);
  const nextBin = path.join(process.cwd(), "node_modules", ".bin", "next");
  childServer = spawn(nextBin, ["start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      AUTH_SECRET: crypto.randomBytes(32).toString("base64"),
      COOKIE_SECURE: "false",
      BUILDLEDGER_DATA_FILE: tempDbPath,
      // Ensure outbox mode during deterministic CI checks regardless of local .env keys.
      RESEND_API_KEY: "",
      EMAIL_FROM: "",
      WHATSAPP_ACCESS_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
      GEMINI_API_KEY: "",
      INBOUND_EMAIL_WEBHOOK_SECRET: "",
      SEED_ADMIN_PASSWORD: "",
      SEED_FINANCE_PASSWORD: "",
      SEED_INVENTORY_PASSWORD: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  childServer.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  childServer.on("exit", (code) => {
    if (code && code !== 0 && !BASE) {
      console.error("Isolated server exited early:", stderr);
    }
  });
  const url = `http://127.0.0.1:${port}`;
  await waitForServer(url);
  BASE = url;
  console.log(`Started isolated BuildLedger test server at ${BASE} (temp DB: ${path.basename(tempDbPath)})`);
}

function cleanupServer() {
  if (childServer && !childServer.killed) {
    childServer.kill("SIGTERM");
  }
  if (tempDbPath && fs.existsSync(tempDbPath)) {
    try {
      fs.unlinkSync(tempDbPath);
    } catch {
      // best effort
    }
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookie = "";
  }
  async request(p, init = {}) {
    const headers = new Headers(init.headers || {});
    if (this.cookie) headers.set("cookie", this.cookie);
    const res = await fetch(`${BASE}${p}`, { ...init, headers, redirect: "manual" });
    const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of setCookies) {
      const pair = c.split(";")[0];
      if (pair.startsWith("buildledger_session=")) {
        this.cookie = pair.endsWith("=") ? "" : pair;
      }
    }
    return res;
  }
  async json(p, init = {}) {
    const res = await this.request(p, init);
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body, res };
  }
  post(p, data) {
    return this.json(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data ?? {}) });
  }
  patch(p, data) {
    return this.json(p, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data ?? {}) });
  }
  async login(email, password) {
    return this.post("/api/auth/login", { email, password });
  }
}

function location(res) {
  const loc = res.headers.get("location") || "";
  try {
    const u = new URL(loc, BASE);
    return u.pathname + u.search;
  } catch {
    return loc;
  }
}

async function buildSampleAgreementPdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 795;
  const line = (text, opts = {}) => {
    page.drawText(text, { x: opts.x ?? 50, y, size: opts.size ?? 10, font: opts.font ?? font });
    y -= opts.gap ?? 16;
  };
  line("MERIDIAN BUILDCON PVT. LTD.", { font: bold, size: 14, gap: 18 });
  line("ALLOTMENT & SALE AGREEMENT SUMMARY", { font: bold, size: 11, gap: 22 });
  line("Contract Number: ALLOT-2026-A704");
  line("Agreement Date: 2026-08-18");
  line("Project Name: Meridian Heights - Tower A");
  line("Unit Number: A-704");
  line("Floor: 7");
  line("Carpet Area: 1420 sq.ft.");
  y -= 8;
  line("Buyer Name: Rohan Deshmukh");
  line("Co-Applicant: Neha Deshmukh");
  line("Buyer Email: rohan.deshmukh@example.in");
  line("WhatsApp Number: +919823077401");
  y -= 8;
  line("Loan Bank: HDFC Home Loans");
  line("Loan Account Ref: HDFC-HL-8841209");
  line("Bank Officer Email: disbursements.pune@hdfc.example");
  y -= 8;
  line("Total Contract Value: Rs. 1,38,00,000");
  line("GST Rate: 5%");
  y -= 14;
  line("CONSTRUCTION LINKED PAYMENT SCHEDULE", { font: bold, size: 10.5, gap: 18 });
  const stages = [
    ["Booking & Allotment", 10],
    ["Excavation & Plinth Completion", 15],
    ["2nd Floor Slab Casting", 10],
    ["5th Floor Slab Casting", 15],
    ["8th Floor Slab Casting", 15],
    ["Brickwork & Internal Plastering", 15],
    ["Flooring, MEP & Finishing", 10],
    ["Final Possession & Handover", 10],
  ];
  const cols = [50, 82, 355, 425];
  ["No.", "Milestone Stage", "Share", "Instalment (INR)"].forEach((c, i) =>
    page.drawText(c, { x: cols[i], y, size: 9.5, font: bold })
  );
  y -= 16;
  stages.forEach(([name, pct], idx) => {
    const amt = Math.round((13800000 * pct) / 100);
    [String(idx + 1), name, `${pct}%`, `Rs. ${new Intl.NumberFormat("en-IN").format(amt)}`].forEach((c, i) =>
      page.drawText(c, { x: cols[i], y, size: 9.5, font })
    );
    y -= 15;
  });
  return Buffer.from(await pdf.save());
}

async function runTests() {
  const anon = new Client("anon");
  const owner = new Client("owner");
  const finance = new Client("finance");
  const site = new Client("site");

  /* ---------------------------------------------------------------- */
  section("Unauthenticated & security hardening");
  {
    const r1 = await anon.json("/api/contracts");
    check("API without session is 401", r1.status === 401, `got ${r1.status}`);
    const r2 = await anon.request("/overview");
    check("page without session redirects to /login", r2.status === 307 && location(r2) === "/login", `${r2.status} ${location(r2)}`);
    const r3 = await anon.request("/");
    check("/ redirects to /login", r3.status === 307 && location(r3) === "/login", `${r3.status} ${location(r3)}`);
    const r4 = await anon.request("/login");
    const html = await r4.text();
    check("/login renders BuildLedger", r4.status === 200 && html.includes("BuildLedger"), `status ${r4.status}`);
    check("/login has zero demo/sample shortcuts", !/guided demo|sample accounts|ChinDash/i.test(html));
    check(
      "HTTP security headers present",
      r4.headers.get("x-frame-options") === "DENY" &&
        r4.headers.get("x-content-type-options") === "nosniff" &&
        r4.headers.get("x-powered-by") === null,
      JSON.stringify({
        xfo: r4.headers.get("x-frame-options"),
        xcto: r4.headers.get("x-content-type-options"),
        xpb: r4.headers.get("x-powered-by"),
      })
    );
    const badJson = await anon.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    check("malformed JSON on /api/auth/login returns 400 (not 500)", badJson.status === 400, `got ${badJson.status}`);
    const removedReset = await anon.request("/api/admin/demo-reset", { method: "POST" });
    check("/api/admin/demo-reset removed (401/404)", removedReset.status === 401 || removedReset.status === 404, `got ${removedReset.status}`);
    const removedSample = await anon.request("/api/contracts/sample-pdf");
    check("/api/contracts/sample-pdf removed (401/404)", removedSample.status === 401 || removedSample.status === 404, `got ${removedSample.status}`);
  }

  /* ---------------------------------------------------------------- */
  section("Sign in");
  {
    const bad = await anon.login("owner@meridianbuildcon.in", "wrong-password");
    check("wrong password is 401", bad.status === 401, `got ${bad.status}`);
    const a = await owner.login("owner@meridianbuildcon.in", "admin123");
    check("owner signs in -> /overview", a.status === 200 && a.body?.redirectTo === "/overview", JSON.stringify(a.body));
    const f = await finance.login("finance@meridianbuildcon.in", "finance123");
    check("finance signs in -> /finance", f.status === 200 && f.body?.redirectTo === "/finance", JSON.stringify(f.body));
    const s = await site.login("inventory@meridianbuildcon.in", "inventory123");
    check("site manager signs in -> /inventory", s.status === 200 && s.body?.redirectTo === "/inventory", JSON.stringify(s.body));
    const me = await owner.json("/api/auth/me");
    check("/api/auth/me returns the owner", me.status === 200 && me.body?.user?.role === "ADMIN", JSON.stringify(me.body));
    const root = await finance.request("/");
    check("/ sends finance to /finance", root.status === 307 && location(root) === "/finance", `${root.status} ${location(root)}`);
  }

  /* ---------------------------------------------------------------- */
  section("Owner pages & deleted demo routes");
  const ownerPages = {
    "/overview": ["Home · BuildLedger", "Vikram"],
    "/finance": ["Collections · BuildLedger", "Summary"],
    "/contracts": ["Contracts · BuildLedger", "Contracts"],
    "/milestones": ["Milestones · BuildLedger", "Milestones"],
    "/demands": ["Demands · BuildLedger", "Demands"],
    "/inventory": ["Inventory · BuildLedger", "Inventory"],
    "/admin": ["BuildLedger", "settings"],
  };
  for (const [p, [title, heading]] of Object.entries(ownerPages)) {
    const res = await owner.request(p);
    const html = await res.text();
    const pageTitle = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
    const h1 = ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || "").replace(/<[^>]+>/g, "");
    const broken = /Application error|Internal Server Error/i.test(html) || /^404/.test(pageTitle);
    check(
      `owner GET ${p} renders "${title}"`,
      res.status === 200 && !broken && pageTitle.includes(title) && h1.includes(heading),
      `status ${res.status}, title "${pageTitle}", h1 "${h1.slice(0, 60)}"`
    );
    check(`owner GET ${p} has zero ChinDash/demo leftovers`, !/ChinDash|Guided demo|Restore sample data|Scan inbox now/i.test(html));
  }
  {
    const res = await owner.request("/login");
    check("signed-in owner is sent away from /login", res.status === 307 && location(res) === "/overview", `${res.status} ${location(res)}`);
    const demoPage = await owner.request("/demo");
    check("/demo is gone (404)", demoPage.status === 404, `got ${demoPage.status}`);
    const demoReset = await owner.request("/api/admin/demo-reset", { method: "POST" });
    check("owner POST /api/admin/demo-reset is 404", demoReset.status === 404, `got ${demoReset.status}`);
    const samplePdf = await owner.request("/api/contracts/sample-pdf");
    check("owner GET /api/contracts/sample-pdf is 404", samplePdf.status === 404, `got ${samplePdf.status}`);
  }

  /* ---------------------------------------------------------------- */
  section("Access control: finance");
  {
    const p1 = await finance.request("/inventory");
    check("finance GET /inventory -> access denied", p1.status === 307 && location(p1) === "/access-denied?attempted=%2Finventory", `${p1.status} ${location(p1)}`);
    const denied = await finance.request(location(p1));
    const deniedHtml = await denied.text();
    check("access-denied page renders", denied.status === 200 && /access|permission|role|off limits/i.test(deniedHtml), `status ${denied.status}`);
    for (const p of ["/overview", "/admin"]) {
      const r = await finance.request(p);
      check(`finance GET ${p} -> access denied`, r.status === 307 && location(r).startsWith("/access-denied"), `${r.status} ${location(r)}`);
    }
    const a1 = await finance.json("/api/inventory");
    check("finance GET /api/inventory is 403", a1.status === 403 && a1.body?.code === "RBAC_FORBIDDEN", `${a1.status} ${JSON.stringify(a1.body)}`);
    const a2 = await finance.patch("/api/inventory/inv_cem_opc53", { mode: "QUICK_FLAG", flag: "OUT_OF_STOCK" });
    check("finance PATCH inventory item is 403", a2.status === 403, `got ${a2.status}`);
    const a3 = await finance.json("/api/admin/settings");
    check("finance GET /api/admin/settings is 403", a3.status === 403, `got ${a3.status}`);
    const a4 = await finance.json("/api/admin/users");
    check("finance GET /api/admin/users is 403", a4.status === 403, `got ${a4.status}`);
    for (const p of ["/finance", "/contracts", "/milestones", "/demands"]) {
      const res = await finance.request(p);
      const html = await res.text();
      check(`finance GET ${p} renders`, res.status === 200 && !/Application error/i.test(html), `status ${res.status}`);
      if (p === "/finance") {
        check("finance navigation has no inventory or admin link", !html.includes('href="/inventory"') && !html.includes('href="/admin"'));
        check("finance navigation has collections links", html.includes('href="/contracts"') && html.includes('href="/demands"'));
      }
    }
  }

  /* ---------------------------------------------------------------- */
  section("Access control: site manager");
  {
    for (const p of ["/finance", "/contracts", "/milestones", "/demands", "/overview", "/admin"]) {
      const r = await site.request(p);
      check(`site GET ${p} -> access denied`, r.status === 307 && location(r).startsWith("/access-denied"), `${r.status} ${location(r)}`);
    }
    for (const p of ["/api/contracts", "/api/milestones", "/api/demands", "/api/metrics", "/api/admin/settings", "/api/demands/x/pdf"]) {
      const r = await site.json(p);
      check(`site GET ${p} is 403`, r.status === 403, `got ${r.status}`);
    }
    const t = await site.post("/api/milestones/ms_a_4/trigger", {});
    check("site cannot certify a milestone (403)", t.status === 403, `got ${t.status}`);
    const res = await site.request("/inventory");
    const html = await res.text();
    check("site GET /inventory renders", res.status === 200 && !/Application error/i.test(html), `status ${res.status}`);
    check("site navigation has no finance or admin links", !html.includes('href="/finance"') && !html.includes('href="/contracts"') && !html.includes('href="/admin"') && !html.includes('href="/overview"'));
    check("site page carries no buyer names", !/Rohan Deshmukh|Ananya|HDFC|ICICI/.test(html));
    const inv = await site.json("/api/inventory");
    const seededUsage = (inv.body?.logs ?? []).filter((l) => l.action === "STOCK_OUT");
    check("site GET /api/inventory works with all 12 items and all 5 seeded usage logs", inv.status === 200 && inv.body?.items?.length === 12 && seededUsage.length === 5, `${inv.status} items=${inv.body?.items?.length} usageLogs=${seededUsage.length}`);
  }

  /* ---------------------------------------------------------------- */
  section("Blocked attempts & settings");
  {
    const s = await owner.json("/api/admin/settings");
    const denied = (s.body?.activity ?? []).filter((a) => a.action === "ACCESS_DENIED");
    check("activity log has ACCESS_DENIED entries", denied.length >= 2, `found ${denied.length}`);
    check("a finance attempt on inventory is logged", denied.some((a) => /inventory/i.test(a.summary) && a.userRole === "FINANCE"), JSON.stringify(denied.slice(0, 3)));
    check("a site attempt on finance data is logged", denied.some((a) => a.userRole === "INVENTORY"), JSON.stringify(denied.slice(0, 3)));
    check("settings expose 4 integrations and no demoMode flag", s.body?.integrations?.length === 4 && s.body?.demoMode === undefined, JSON.stringify(s.body?.integrations?.map((i) => `${i.id}:${i.mode}`)));
    check("whatsapp template body is exposed", typeof s.body?.whatsappTemplateBody === "string" && s.body.whatsappTemplateBody.includes("{{1}}"));
  }

  /* ---------------------------------------------------------------- */
  section("Initial portfolio sanity");
  let seedMetrics = null;
  {
    const c = await owner.json("/api/contracts");
    check("10 contracts, 3 towers", c.body?.contracts?.length === 10 && c.body?.projects?.length === 3, `${c.body?.contracts?.length} / ${c.body?.projects?.length}`);
    const a402 = c.body?.contracts?.find((x) => x.id === "ctr_a402");
    check("A-402 shows an overdue amount (derived from due date)", a402 && a402.overdue > 0, JSON.stringify(a402 && { overdue: a402.overdue, outstanding: a402.outstanding }));
    const everyTotals = (c.body?.contracts ?? []).every((x) => Math.abs(x.schedule.reduce((s, i) => s + i.percentage, 0) - 100) < 0.01);
    check("every contract schedule totals 100%", everyTotals);
    const d = await owner.json("/api/demands");
    const statuses = {};
    for (const x of d.body?.demands ?? []) statuses[x.status] = (statuses[x.status] || 0) + 1;
    check("36 demand letters with a mix of statuses", d.body?.demands?.length === 36 && statuses.PAID > 0 && statuses.OVERDUE > 0 && statuses.AWAITING > 0, JSON.stringify(statuses));
    check("every demand letter has message logs", (d.body?.demands ?? []).every((x) => x.notifications.length >= 1));
    const m = await owner.json("/api/metrics");
    seedMetrics = m.body?.portfolio;
    const p = seedMetrics;
    check("metrics add up (collected + awaiting + overdue + upcoming = scheduled)", p && Math.abs(p.collected + p.awaiting + p.overdue + p.upcoming - p.scheduledTotal) <= 2, JSON.stringify(p));
    check("next action points at Tower A, MS-04", m.body?.nextAction?.milestoneId === "ms_a_4", JSON.stringify(m.body?.nextAction));
    const ms = await owner.json("/api/milestones");
    const towerA = ms.body?.projects?.find((x) => x.id === "prj_mha");
    const st = towerA?.stages?.map((x) => x.status).join(",");
    check("Tower A: 3 built, 1 in progress, 4 pending", st === "COMPLETED,COMPLETED,COMPLETED,IN_PROGRESS,PENDING,PENDING,PENDING,PENDING", st);
    check("Tower A MS-04 has 4 buyers queued", towerA?.stages?.[3]?.queuedCount === 4, `queued ${towerA?.stages?.[3]?.queuedCount}`);
  }

  /* ---------------------------------------------------------------- */
  section("Contract PDF parse + manual entry -> save");
  let newContractId = null;
  let parsed = null;
  {
    const buf = await buildSampleAgreementPdf();
    const form = new FormData();
    form.append("file", new Blob([buf], { type: "application/pdf" }), "Sale_Agreement_A-704.pdf");
    const pr = await owner.json("/api/contracts/parse", { method: "POST", body: form });
    parsed = pr.body?.parsed;
    check("parse succeeds", pr.status === 200 && parsed, `${pr.status} ${JSON.stringify(pr.body)?.slice(0, 200)}`);
    check("buyer name read", parsed?.buyerName === "Rohan Deshmukh", parsed?.buyerName);
    check("unit read", parsed?.unitNumber === "A-704", parsed?.unitNumber);
    check("agreement value read", parsed?.totalContractValue === 13800000, String(parsed?.totalContractValue));
    check("8 payment stages totalling 100%", parsed?.schedule?.length === 8 && Math.round(parsed.schedule.reduce((s, i) => s + i.percentage, 0)) === 100, JSON.stringify(parsed?.schedule?.map((s) => s.percentage)));
    check("stage amounts add up to the agreement value", parsed?.schedule?.reduce((s, i) => s + i.baseAmount, 0) === 13800000);
    check("tower suggested: prj_mha", pr.body?.suggestedProjectId === "prj_mha", pr.body?.suggestedProjectId);
    check("local parser used & all 12 fields extracted cleanly", parsed?.extractionMethod === "LOCAL_PARSER" && parsed?.fieldsFound === 12 && parsed?.warnings?.length === 0, `${parsed?.extractionMethod} ${parsed?.fieldsFound}/${parsed?.fieldsExpected}`);

    const notPdf = new FormData();
    notPdf.append("file", new Blob([Buffer.from("hello")], { type: "text/plain" }), "note.txt");
    const bad = await owner.json("/api/contracts/parse", { method: "POST", body: notPdf });
    check("non-PDF upload is rejected", bad.status >= 400 && bad.status < 500, `got ${bad.status}`);

    const payload = {
      contractNumber: parsed.contractNumber,
      projectId: pr.body.suggestedProjectId,
      unitNumber: parsed.unitNumber,
      floorNumber: parsed.floorNumber,
      carpetAreaSqFt: parsed.carpetAreaSqFt,
      buyerName: parsed.buyerName,
      coApplicantName: parsed.coApplicantName || null,
      buyerEmail: parsed.buyerEmail,
      buyerWhatsApp: parsed.buyerWhatsApp,
      loanBankName: parsed.loanBankName,
      loanAccountRef: parsed.loanAccountRef || null,
      bankOfficerEmail: parsed.bankOfficerEmail || null,
      totalContractValue: parsed.totalContractValue,
      gstRate: parsed.gstRate,
      agreementDate: parsed.agreementDate,
      sourceFileName: "Sale_Agreement_A-704.pdf",
      extractionMethod: parsed.extractionMethod,
      schedule: parsed.schedule.map((s, i) => ({ stageOrder: i + 1, stageName: s.stageName, percentage: s.percentage, baseAmount: s.baseAmount })),
      completedStageHandling: "SETTLED",
    };

    const wrongPct = await finance.post("/api/contracts", { ...payload, schedule: payload.schedule.slice(0, 7) });
    check("schedule not totalling 100% is rejected", wrongPct.status === 400, `got ${wrongPct.status}`);

    const saved = await finance.post("/api/contracts", payload);
    newContractId = saved.body?.contract?.id ?? null;
    check("finance saves the contract (201)", saved.status === 201 && newContractId, `${saved.status} ${JSON.stringify(saved.body)?.slice(0, 200)}`);
    check("3 built stages recorded as already paid", saved.body?.settledCount === 3, String(saved.body?.settledCount));
    const sched = saved.body?.contract?.schedule ?? [];
    check("new contract: 3 PAID, 5 UPCOMING", sched.filter((s) => s.status === "PAID").length === 3 && sched.filter((s) => s.status === "UPCOMING").length === 5, sched.map((s) => s.status).join(","));
    check("GST computed on the server (5%)", sched[0] && sched[0].gstAmount === Math.round(sched[0].baseAmount * 0.05) && sched[0].totalAmount === sched[0].baseAmount + sched[0].gstAmount);
    check("stages linked to tower milestones", sched.every((s) => typeof s.milestoneId === "string"), sched.map((s) => s.milestoneCode).join(","));

    const dup = await finance.post("/api/contracts", payload);
    check("saving the same contract again is 409", dup.status === 409, `got ${dup.status}`);
    const dupUnit = await finance.post("/api/contracts", { ...payload, contractNumber: `${payload.contractNumber}-B` });
    check("same unit under another number is 409", dupUnit.status === 409, `got ${dupUnit.status}`);

    // Manual contract entry without PDF
    const manual = await finance.post("/api/contracts", {
      ...payload,
      contractNumber: "MAN-2026-B601",
      projectId: "prj_veb",
      unitNumber: "B-601",
      buyerName: "Nikhil Joshi",
      buyerEmail: "nikhil.joshi@example.in",
      sourceFileName: null,
      extractionMethod: "MANUAL",
    });
    check("manual contract entry succeeds (201)", manual.status === 201 && manual.body?.contract?.id, `${manual.status} ${JSON.stringify(manual.body)?.slice(0, 160)}`);
  }

  /* ---------------------------------------------------------------- */
  section("Certify milestone -> demand letters");
  let newDemand = null;
  let otherDemand = null;
  {
    const early = await finance.post("/api/milestones/ms_a_6/trigger", { certifiedBy: "Test Engineer" });
    check("out-of-order stage is refused (409)", early.status === 409, `${early.status} ${early.body?.error}`);
    const missing = await finance.post("/api/milestones/ms_nope/trigger", {});
    check("unknown stage is 404", missing.status === 404, `got ${missing.status}`);

    const waOnly = await finance.post("/api/milestones/ms_a_4/trigger", { certifiedBy: "Ar. Sameer Gokhale", sendEmail: false, sendWhatsApp: true });
    check("WhatsApp without email is refused", waOnly.status === 400, `${waOnly.status} ${waOnly.body?.error}`);
    const stillOpen = (await owner.json("/api/milestones")).body?.projects?.find((x) => x.id === "prj_mha")?.stages?.[3]?.status;
    check("a refused request certifies nothing", stillOpen === "IN_PROGRESS", stillOpen);

    const t = await finance.post("/api/milestones/ms_a_4/trigger", { certifiedBy: "Ar. Sameer Gokhale", dueInDays: 15, sendEmail: true, sendWhatsApp: true, ccLoanBank: true });
    check("certify MS-04 on Tower A", t.status === 200 && t.body?.ok === true, `${t.status} ${JSON.stringify(t.body)?.slice(0, 200)}`);
    check("5 buyers billed (4 existing + the new contract)", t.body?.dispatchedCount === 5, String(t.body?.dispatchedCount));
    const sum = (t.body?.dispatchedNotices ?? []).reduce((s, n) => s + n.totalAmount, 0);
    check("total demanded equals the sum of the letters", sum === t.body?.totalDemanded && sum > 0, `${sum} vs ${t.body?.totalDemanded}`);
    const mine = (t.body?.dispatchedNotices ?? []).find((n) => n.contractId === newContractId);
    const expected = Math.round(13800000 * 0.15) + Math.round(Math.round(13800000 * 0.15) * 0.05);
    check("new buyer's letter = 15% + 5% GST", mine?.totalAmount === expected, `${mine?.totalAmount} vs ${expected}`);

    const again = await finance.post("/api/milestones/ms_a_4/trigger", { certifiedBy: "Ar. Sameer Gokhale" });
    check("certifying again bills nobody twice", again.status === 200 && again.body?.dispatchedCount === 0, `${again.status} ${again.body?.dispatchedCount}`);

    const d = await owner.json("/api/demands");
    newDemand = d.body?.demands?.find((x) => x.contractId === newContractId);
    otherDemand = d.body?.demands?.find((x) => x.id !== newDemand?.id && x.milestoneCode === "MS-04" && x.status === "AWAITING" && x.tower === newDemand?.tower);
    check("new demand letter is awaiting payment", newDemand?.status === "AWAITING" && newDemand?.outstanding === expected);
    const wa = newDemand?.notifications?.find((n) => n.channel === "WHATSAPP");
    check("WhatsApp text names the buyer, unit and amount", wa && wa.bodyPreview.includes("Rohan") && wa.bodyPreview.includes("A-704") && /21,73,500/.test(wa.bodyPreview), wa?.bodyPreview?.slice(0, 200));

    const pdf = await finance.request(`/api/demands/${newDemand?.id}/pdf`);
    const pbuf = Buffer.from(await pdf.arrayBuffer());
    check("demand letter PDF downloads", pdf.status === 200 && pbuf.subarray(0, 5).toString() === "%PDF-" && pbuf.length > 1500, `status ${pdf.status}, ${pbuf.length} bytes`);
    const pdf404 = await finance.request("/api/demands/dem_nope/pdf");
    check("unknown demand PDF is 404", pdf404.status === 404, `got ${pdf404.status}`);
  }

  /* ---------------------------------------------------------------- */
  section("Payments, duplicate UTR guard, and reminders");
  {
    const id = newDemand.id;
    const total = newDemand.totalAmount;
    const noRef = await finance.patch(`/api/demands/${id}`, { action: "MARK_PAID", paymentRef: "" });
    check("payment without a reference is 400", noRef.status === 400, `got ${noRef.status}`);
    const over = await finance.patch(`/api/demands/${id}`, { action: "MARK_PAID", paymentRef: "UTR-OVER", amount: total + 5000 });
    check("paying more than outstanding is 400", over.status === 400, `${over.status} ${over.body?.error}`);
    const part = await finance.patch(`/api/demands/${id}`, { action: "MARK_PAID", paymentRef: "HDFCR-PART-001", amount: 1000000 });
    check("part payment -> PARTIAL with balance open", part.status === 200 && part.body?.demand?.status === "PARTIAL" && part.body?.demand?.outstanding === total - 1000000 && part.body?.fullyPaid === false);
    const rest = await finance.patch(`/api/demands/${id}`, { action: "MARK_PAID", paymentRef: "HDFCR-FULL-002" });
    check("remaining balance -> PAID", rest.status === 200 && rest.body?.demand?.status === "PAID" && rest.body?.demand?.outstanding === 0 && rest.body?.fullyPaid === true);
    const twice = await finance.patch(`/api/demands/${id}`, { action: "MARK_PAID", paymentRef: "HDFCR-AGAIN" });
    check("paying a paid letter is 409", twice.status === 409, `got ${twice.status}`);

    // Cross-demand duplicate UTR guard
    const dupUtr = await finance.patch(`/api/demands/${otherDemand.id}`, { action: "MARK_PAID", paymentRef: "HDFCR-FULL-002", amount: 100000 });
    check("reusing an existing UTR on another demand is blocked (409)", dupUtr.status === 409, `got ${dupUtr.status} ${JSON.stringify(dupUtr.body)}`);

    const remindPaid = await finance.patch(`/api/demands/${id}`, { action: "RESEND" });
    check("reminder on a paid letter is 409", remindPaid.status === 409, `got ${remindPaid.status}`);

    const before = otherDemand.notifications.length;
    const remind = await finance.patch(`/api/demands/${otherDemand.id}`, { action: "RESEND" });
    check("reminder goes out on both channels", remind.status === 200 && remind.body?.sentChannels?.length === 2 && remind.body?.demand?.notifications?.length === before + 2);

    const overdue = (await owner.json("/api/demands")).body.demands.find((x) => x.status === "OVERDUE");
    const payOverdue = await owner.patch(`/api/demands/${overdue.id}`, { action: "MARK_PAID", paymentRef: "SBINR-OD-77" });
    check("an overdue letter can be settled", payOverdue.status === 200 && payOverdue.body?.demand?.status === "PAID");

    const m = await owner.json("/api/metrics");
    const p = m.body?.portfolio;
    check("metrics add up after activity", p && Math.abs(p.collected + p.awaiting + p.overdue + p.upcoming - p.scheduledTotal) <= 2, JSON.stringify(p));
    check("collected grew & 12 contracts", p && p.collected > seedMetrics.collected && p.contractCount === 12, `${seedMetrics.collected} -> ${p?.collected}, ${p?.contractCount}`);
  }

  /* ---------------------------------------------------------------- */
  section("Inventory");
  {
    const inv = await site.json("/api/inventory");
    const items = inv.body.items;
    const healthy = items.find((i) => i.status === "OPTIMAL");
    const over = await site.patch(`/api/inventory/${healthy.id}`, { mode: "QUICK_FLAG", flag: "OUT_OF_STOCK" });
    check("mark Over -> quantity 0, OUT_OF_STOCK", over.status === 200 && over.body?.item?.status === "OUT_OF_STOCK" && over.body?.item?.currentQty === 0);
    const tooMuch = await site.patch(`/api/inventory/${healthy.id}`, { mode: "ADJUST_STOCK", action: "STOCK_OUT", quantity: 5 });
    check("issuing more than in stock is 400", tooMuch.status === 400, `${tooMuch.status}`);
    const delivery = await site.patch(`/api/inventory/${healthy.id}`, { mode: "ADJUST_STOCK", action: "STOCK_IN", quantity: healthy.currentQty, note: "Delivery received" });
    check("recording a delivery restores the status", delivery.status === 200 && delivery.body?.item?.status === "OPTIMAL");
    const full = await site.patch(`/api/inventory/${healthy.id}`, { mode: "QUICK_FLAG", flag: "OVERFULL" });
    check("mark Overfull keeps quantity", full.status === 200 && full.body?.item?.status === "OVERFULL" && full.body?.item?.currentQty === healthy.currentQty);
    const auto = await site.patch(`/api/inventory/${healthy.id}`, { mode: "QUICK_FLAG", flag: "AUTO" });
    check("clearing the flag returns to OK", auto.status === 200 && auto.body?.item?.status === "OPTIMAL");

    const newItem = {
      sku: "TST-E2E-01",
      projectId: items[0].projectId,
      name: "E2E Test Material",
      category: "Testing",
      unit: "nos",
      currentQty: 40,
      minThreshold: 10,
      maxCapacity: 100,
      unitCostInr: 12,
      supplierName: "Test Supplier",
      storageZone: "Yard T",
    };
    const created = await site.post("/api/inventory", newItem);
    const createdId = created.body?.item?.id;
    check("site manager adds a material (201)", created.status === 201 && createdId);
    const dupItem = await site.post("/api/inventory", newItem);
    check("duplicate SKU is 409", dupItem.status === 409, `got ${dupItem.status}`);

    const usedRes = await site.patch(`/api/inventory/${createdId}`, {
      mode: "ADJUST_STOCK",
      action: "STOCK_OUT",
      quantity: 12,
      note: "5th floor slab casting",
      usedBy: "Contractor Ramesh",
    });
    const topLog = usedRes.body?.logs?.[0];
    check("recording material used with reason updates count and global usage log", usedRes.status === 200 && usedRes.body?.item?.currentQty === 28 && topLog?.action === "STOCK_OUT" && topLog?.note?.includes("5th floor slab casting") && topLog?.note?.includes("Contractor Ramesh"));
  }

  /* ---------------------------------------------------------------- */
  section("Team, deactivation loop fix, and settings");
  {
    const users = await owner.json("/api/admin/users");
    check("owner lists 3 team members, no password hashes", users.status === 200 && users.body?.users?.length === 3 && !JSON.stringify(users.body).includes("passwordHash"));
    const made = await owner.post("/api/admin/users", { name: "Temp User", email: "Temp@MeridianBuildcon.in", password: "longenough1", role: "INVENTORY" });
    const tempId = made.body?.user?.id;
    check("owner adds a team member (201)", made.status === 201 && tempId && made.body.user.email === "temp@meridianbuildcon.in");

    const temp = new Client("temp");
    const l1 = await temp.login("temp@meridianbuildcon.in", "longenough1");
    check("new member signs in as site manager", l1.status === 200 && l1.body?.redirectTo === "/inventory");

    const off = await owner.patch(`/api/admin/users/${tempId}`, { active: false });
    check("owner switches access off", off.status === 200 && off.body?.user?.active === false);
    const afterOff = await temp.json("/api/inventory");
    check("revoked session stops working immediately", afterOff.status === 401 || afterOff.status === 403, `got ${afterOff.status}`);
    const loginPageAfterOff = await temp.request("/login");
    check("deactivated user visiting /login gets 200 (no redirect loop)", loginPageAfterOff.status === 200, `got ${loginPageAfterOff.status} -> ${location(loginPageAfterOff)}`);
    const l2 = await temp.login("temp@meridianbuildcon.in", "longenough1");
    check("deactivated member cannot sign in (403)", l2.status === 403, `got ${l2.status}`);

    const s = await owner.json("/api/admin/settings");
    const settings = s.body?.settings;
    const okSettings = await owner.patch("/api/admin/settings", {
      companyName: settings.companyName,
      gstin: settings.gstin,
      registeredAddress: settings.registeredAddress,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      defaultPaymentDays: 21,
      lateInterestRatePct: settings.lateInterestRatePct,
      ccLoanBankByDefault: settings.ccLoanBankByDefault,
    });
    check("owner updates the payment window", okSettings.status === 200 && okSettings.body?.settings?.defaultPaymentDays === 21);
  }

  /* ---------------------------------------------------------------- */
  section("Receipts, SOA, Sec 194-IA TDS, aging, exports, indents & towers");
  {
    const recOk = await finance.request(`/api/demands/${newDemand.id}/receipt`);
    const recBuf = Buffer.from(await recOk.arrayBuffer());
    check("payment receipt PDF downloads for paid demand", recOk.status === 200 && recBuf.subarray(0, 5).toString() === "%PDF-" && recBuf.length > 1500);
    const recUnpaid = await finance.request(`/api/demands/${otherDemand.id}/receipt`);
    check("receipt PDF on unpaid demand is 400", recUnpaid.status === 400, `got ${recUnpaid.status}`);
    const recSite = await site.request(`/api/demands/${newDemand.id}/receipt`);
    check("site manager cannot download receipt PDF (403)", recSite.status === 403, `got ${recSite.status}`);

    const soaOk = await finance.request(`/api/contracts/${newContractId}/soa`);
    const soaBuf = Buffer.from(await soaOk.arrayBuffer());
    check("buyer Statement of Account PDF downloads", soaOk.status === 200 && soaBuf.subarray(0, 5).toString() === "%PDF-" && soaBuf.length > 1500);
    const soaSite = await site.request(`/api/contracts/${newContractId}/soa`);
    check("site manager cannot download SOA PDF (403)", soaSite.status === 403, `got ${soaSite.status}`);

    check("Sec 194-IA 1% TDS computed on >= 50L contract", newDemand.tdsApplicable === true && newDemand.tdsAmount === Math.round(newDemand.baseAmount * 0.01));
    const tdsSave = await finance.patch(`/api/demands/${newDemand.id}`, { action: "VERIFY_TDS", challanRef: "26QB-2026-998877" });
    check("finance verifies Form 16B / 26QB challan", tdsSave.status === 200 && tdsSave.body?.demand?.tdsStatus === "VERIFIED");

    const bulkOk = await finance.post("/api/demands/remind-overdue", {});
    check("finance sends bulk overdue reminders", bulkOk.status === 200 && bulkOk.body?.count >= 1);

    const csvFin = await finance.request("/api/demands/export");
    const csvFinText = await csvFin.text();
    check("collections CSV exports with BuildLedger filename", csvFin.status === 200 && csvFinText.includes("Demand Number") && (csvFin.headers.get("content-disposition") || "").includes("BuildLedger-Collections"));
    const csvInvSite = await site.request("/api/inventory/export");
    const csvInvText = await csvInvSite.text();
    check("inventory CSV exports cleanly for site manager", csvInvSite.status === 200 && csvInvText.includes("SKU") && (csvInvSite.headers.get("content-disposition") || "").includes("BuildLedger-Inventory"));

    const reqCreate = await site.post("/api/inventory/requests", { itemId: "inv_cem_opc53", quantity: 300, neededBy: "2026-12-20", note: "Urgent pour" });
    const reqId = reqCreate.body?.request?.id;
    check("site manager raises restock request (201)", reqCreate.status === 201 && reqId && reqCreate.body?.request?.status === "PENDING");
    const ownerApprove = await owner.patch(`/api/inventory/requests/${reqId}`, { action: "APPROVE" });
    check("owner approves restock request", ownerApprove.status === 200 && ownerApprove.body?.request?.status === "APPROVED");
    const invBefore = (await site.json("/api/inventory")).body?.items?.find((i) => i.id === "inv_cem_opc53")?.currentQty ?? 0;
    const grn = await site.patch(`/api/inventory/requests/${reqId}`, { action: "MARK_DELIVERED", challanRef: "DC-2026-8841" });
    check("site manager logs delivery (GRN) and stock increases", grn.status === 200 && grn.body?.request?.status === "DELIVERED" && grn.body?.item?.currentQty === invBefore + 300);

    const towerOk = await owner.post("/api/admin/projects", {
      name: "Meridian Heights",
      tower: "Tower B",
      location: "Baner, Pune",
      reraNumber: "P52100062901",
      totalFloors: 12,
      totalUnits: 48,
      gstRate: 0,
      escrowAccountName: "Meridian Buildcon - Heights Tower B RERA Escrow",
      escrowAccountNo: "50200099418273",
      escrowIfsc: "HDFC0000148",
    });
    check("owner adds a tower with 0% GST preserved and 8 standard stages (201)", towerOk.status === 201 && towerOk.body?.project?.totalStages === 8 && towerOk.body?.project?.gstRate === 0, `${towerOk.status} gst=${towerOk.body?.project?.gstRate}`);
  }

  /* ---------------------------------------------------------------- */
  section("Payment Inbox email auto-reconciliation");
  {
    const inboxSiteGet = await site.json("/api/demands/payment-inbox");
    check("site manager cannot read payment inbox (403)", inboxSiteGet.status === 403, `got ${inboxSiteGet.status}`);

    const scanGone = await finance.post("/api/demands/payment-inbox", { action: "SCAN_DEMO" });
    check("demo SCAN_DEMO action removed (400)", scanGone.status === 400, `got ${scanGone.status}`);

    const allDemands = (await finance.json("/api/demands")).body?.demands ?? [];
    const openOnes = allDemands.filter((d) => d.status !== "PAID" && d.outstanding > 50000);
    const autoTarget = openOnes[0];
    const reviewTarget = openOnes[1];

    const uniqueUtr = "HDFCR520261208991122";
    const autoRes = await finance.post("/api/demands/payment-inbox", {
      action: "PARSE_EMAIL",
      from: "alerts@hdfcbank.net",
      subject: `RTGS Credit Alert: Rs. ${autoTarget.outstanding.toLocaleString("en-IN")} credited to RERA Escrow`,
      body: `Dear Customer, Your RERA Escrow account has been credited with INR ${autoTarget.outstanding.toLocaleString("en-IN")} via RTGS from ${autoTarget.buyerName} (Unit ${autoTarget.unitNumber}). Narration: ${autoTarget.demandNumber}. UTR: ${uniqueUtr}.`,
    });
    const autoDemandAfter = (autoRes.body?.demands ?? []).find((d) => d.id === autoTarget.id);
    check("high-confidence bank email auto-marks demand PAID", autoRes.status === 201 && autoRes.body?.record?.status === "AUTO_APPLIED" && autoDemandAfter?.status === "PAID");

    const dupMail = await finance.post("/api/demands/payment-inbox", {
      action: "PARSE_EMAIL",
      from: "alerts@hdfcbank.net",
      subject: `Duplicate RTGS Alert: Rs. ${autoTarget.outstanding.toLocaleString("en-IN")}`,
      body: `Credited INR ${autoTarget.outstanding.toLocaleString("en-IN")} from ${autoTarget.buyerName} Unit ${autoTarget.unitNumber}. Ref ${autoTarget.demandNumber}. UTR: ${uniqueUtr}.`,
    });
    check("duplicate bank UTR email is skipped safely", dupMail.status === 201 && dupMail.body?.record?.status === "DUPLICATE");

    const partAmt = Math.min(250000, Math.floor(reviewTarget.outstanding / 2));
    const reviewRes = await finance.post("/api/demands/payment-inbox", {
      action: "PARSE_EMAIL",
      from: "alerts@icicibank.com",
      subject: `NEFT Credit Alert: Rs. ${partAmt.toLocaleString("en-IN")} received`,
      body: `Dear Customer, Rs. ${partAmt.toLocaleString("en-IN")} has been credited via NEFT by ${reviewTarget.buyerName} towards Flat ${reviewTarget.unitNumber}. UTR: ICICN20261208770011.`,
    });
    const reviewMailId = reviewRes.body?.record?.id;
    check("partial email without demand ref is held for Finance review", reviewRes.status === 201 && reviewRes.body?.record?.status === "NEEDS_REVIEW" && Boolean(reviewMailId));

    const confirmRes = await finance.patch(`/api/demands/payment-inbox/${reviewMailId}`, {
      action: "CONFIRM",
      demandId: reviewTarget.id,
      amount: partAmt,
      paymentRef: "ICICN20261208770011",
    });
    const confirmedMail = (confirmRes.body?.emails ?? []).find((e) => e.id === reviewMailId);
    check("finance confirms held email and updates demand balance", confirmRes.status === 200 && confirmedMail?.status === "CONFIRMED");

    const ignRes = await finance.post("/api/demands/payment-inbox", {
      action: "PARSE_EMAIL",
      from: "enquiry@prospect.in",
      subject: "Brochure request for 3BHK units",
      body: "Hello, could you please share the floor plan brochure and site visit timings for Tower A?",
    });
    check("non-payment enquiry email is ignored", ignRes.status === 201 && ignRes.body?.record?.status === "IGNORED");

    const hookLocked = await anon.post("/api/integrations/email-webhook", {
      from: "alerts@hdfcbank.net",
      subject: "Test webhook",
      body: "Rs. 5,00,000 credited UTR TEST12345678",
    });
    check("inbound email webhook stays locked (503) until secret is configured", hookLocked.status === 503, `got ${hookLocked.status}`);
  }

  /* ---------------------------------------------------------------- */
  section("Sign out");
  {
    const out = await finance.post("/api/auth/logout", {});
    check("finance signs out", out.status === 200, `got ${out.status}`);
    const after = await finance.json("/api/contracts");
    check("signed-out session is 401", after.status === 401, `got ${after.status}`);
  }
}

async function main() {
  try {
    if (!BASE) {
      await startIsolatedServer();
    }
    await runTests();
  } finally {
    cleanupServer();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  cleanupServer();
  console.error("E2E crashed:", err);
  process.exit(2);
});
