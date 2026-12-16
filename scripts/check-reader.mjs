// Checks the contract PDF reader against agreements in several real-world layouts.
//
//   npm run check:reader                                   (app running on http://localhost:3000)
//   node scripts/check-reader.mjs http://localhost:3100    (or another address)
//   OUT_DIR=./tmp-pdfs npm run check:reader                (also keep the generated PDFs to inspect)
//
// PDFs are generated with pdf-lib, uploaded to /api/contracts/parse, and extracted fields are
// verified against the source text. Nothing is saved to the datastore.
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";

const BASE = process.argv[2] || process.env.BASE_URL || "http://localhost:3000";
const projectDir = process.env.PROJECT_DIR || process.cwd();
const require = createRequire(path.join(projectDir, "package.json"));
const { PDFDocument, StandardFonts } = await import(pathToFileURL(require.resolve("pdf-lib")).href);
const OUT = process.env.OUT_DIR || "";
if (OUT) fs.mkdirSync(OUT, { recursive: true });

let passed = 0;
let failed = 0;
const failures = [];
function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    failures.push(`${name} -> ${detail}`);
    console.log(`  FAIL ${name} -> ${detail}`);
  }
}

/* ------------------------------ PDF builders ------------------------------ */

async function makePdf(draw, pages = 1) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const list = [];
  for (let i = 0; i < pages; i++) list.push(pdf.addPage([595.28, 841.89]));
  draw({ pages: list, font, bold, times });
  return Buffer.from(await pdf.save());
}

/** Draws lines of text down the page from the top-left. */
function writer(page, font, x = 56, top = 790, size = 10.5, gap = 17) {
  let y = top;
  return {
    line(text, opts = {}) {
      page.drawText(text, { x: opts.x ?? x, y, size: opts.size ?? size, font: opts.font ?? font });
      y -= opts.gap ?? gap;
    },
    /** Several cells on the same baseline, like a table row. */
    row(cells, xs, opts = {}) {
      cells.forEach((cell, i) => {
        if (cell !== "") page.drawText(String(cell), { x: xs[i], y, size: opts.size ?? size, font: opts.font ?? font });
      });
      y -= opts.gap ?? gap;
    },
    skip(amount = 12) {
      y -= amount;
    },
    get y() {
      return y;
    },
  };
}

const STANDARD = [
  ["Booking & Allotment", 10],
  ["Excavation & Plinth Completion", 15],
  ["2nd Floor Slab Casting", 10],
  ["5th Floor Slab Casting", 15],
  ["8th Floor Slab Casting", 15],
  ["Brickwork & Internal Plastering", 15],
  ["Flooring, MEP & Finishing", 10],
  ["Final Possession & Handover", 10],
];

function inr(n) {
  return new Intl.NumberFormat("en-IN").format(n);
}

/** A. Standard builder allotment agreement layout (Label: value + payment schedule table). */
async function standardAllotmentPdf(spec) {
  return makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font, 50, 795, 10, 16);
    w.line("MERIDIAN BUILDCON PVT. LTD.", { font: bold, size: 14, gap: 18 });
    w.line("ALLOTMENT & SALE AGREEMENT SUMMARY", { font: bold, size: 11, gap: 22 });
    w.line(`Contract Number: ${spec.contract}`);
    w.line(`Agreement Date: ${spec.date}`);
    w.line(`Project Name: ${spec.projectLabel}`);
    w.line(`Unit Number: ${spec.unit}`);
    w.line(`Floor: ${spec.floor}`);
    w.line(`Carpet Area: ${spec.area} sq.ft.`);
    w.skip(8);
    w.line(`Buyer Name: ${spec.buyer}`);
    w.line(`Co-Applicant: ${spec.co}`);
    w.line(`Buyer Email: ${spec.email}`);
    w.line(`WhatsApp Number: ${spec.phone}`);
    w.skip(8);
    w.line(`Loan Bank: ${spec.bank}`);
    w.line(`Loan Account Ref: ${spec.ref}`);
    w.line(`Bank Officer Email: ${spec.officer}`);
    w.skip(8);
    w.line(`Total Contract Value: Rs. ${inr(spec.total)}`);
    w.line("GST Rate: 5%");
    w.skip(14);
    w.line("CONSTRUCTION LINKED PAYMENT SCHEDULE", { font: bold, size: 10.5, gap: 18 });
    const cols = [50, 82, 355, 425];
    w.row(["No.", "Milestone Stage", "Share", "Instalment (INR)"], cols, { font: bold, size: 9.5 });
    STANDARD.forEach(([stageName, pct], idx) => {
      const amt = Math.round((spec.total * pct) / 100);
      w.row([String(idx + 1), stageName, `${pct}%`, `Rs. ${inr(amt)}`], cols, { size: 9.5, gap: 15 });
    });
  });
}

/** B. A form with labels in one column and values in another (no colons), and a real table for the schedule. */
async function tableLayout() {
  const total = 9600000;
  const plan = [
    ["On Booking", 10],
    ["On Completion of Plinth", 10],
    ["On Casting of 2nd Floor Slab", 15],
    ["On Casting of 5th Floor Slab", 15],
    ["On Casting of 8th Floor Slab", 15],
    ["On Completion of Brickwork and Plaster", 15],
    ["On Completion of Flooring and Finishing", 10],
    ["On Possession", 10],
  ];
  return makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font);
    w.line("SUNRISE REALTY LLP", { font: bold, size: 15, gap: 20 });
    w.line("Phone: 020-6724 8900   Email: sales@sunriserealty.example", { size: 8.5, gap: 22 });
    w.line("LETTER OF ALLOTMENT", { font: bold, size: 12, gap: 24 });
    const xs = [56, 230];
    w.row(["Allotment No", "SR/VE/B-503/2026"], xs);
    w.row(["Date of Allotment", "02/10/2026"], xs);
    w.row(["Name of the Project", "Veranda Enclave"], xs);
    w.row(["Wing", "Wing B"], xs);
    w.row(["Flat No", "B-503"], xs);
    w.row(["Floor", "5th"], xs);
    w.row(["RERA Carpet Area", "1,185 sq. ft."], xs);
    w.skip();
    w.row(["Name of the Allottee", "Karthik Nair"], xs);
    w.row(["Co-Allottee", "Divya Nair"], xs);
    w.row(["Allottee Email ID", "karthik.nair@example.in"], xs);
    w.row(["Mobile No.", "98451 66308"], xs);
    w.row(["Name of the Bank", "ICICI Bank Home Loans"], xs);
    w.row(["Loan A/c No.", "ICICI-HL-7721940"], xs);
    w.row(["Bank Email", "homeloans.west@icici-demo.in"], xs);
    w.skip();
    w.row(["Total Consideration", `Rs. ${inr(total)}/-`], xs);
    w.row(["GST", "5%"], xs);
    w.skip(16);
    w.line("SCHEDULE OF PAYMENTS", { font: bold, size: 11, gap: 20 });
    const cols = [56, 92, 360, 430];
    w.row(["Sr.", "Stage of construction", "%", "Amount (Rs.)"], cols, { font: bold, size: 9.5 });
    plan.forEach(([name, pct], i) => {
      w.row([String(i + 1), name, `${pct}%`, inr(Math.round((total * pct) / 100))], cols, { size: 9.5, gap: 16 });
    });
    w.row(["", "Total", "100%", inr(total)], cols, { font: bold, size: 9.5 });
    w.skip(14);
    w.line("Interest @ 18% p.a. shall be charged on delayed payments.", { size: 8.5 });
    w.line("TDS of 1% under section 194-IA is to be deducted by the Allottee.", { size: 8.5 });
  });
}

/** C. An agreement written as sentences, with the plan as "stage - percent" lines and no amounts. */
async function proseLayout() {
  return makePdf(({ pages, bold, times }) => {
    const w = writer(pages[0], times, 60, 780, 11, 17);
    w.line("AGREEMENT FOR SALE", { font: bold, size: 14, gap: 26 });
    w.line("This Agreement for Sale is made at Pune on this 5th day of September 2026 between");
    w.line("Aurum Developers Private Limited (the Promoter) and the Allottee named below.");
    w.skip();
    w.line("Allottee: Mr. Imran Sheikh");
    w.line("Email: imran.sheikh@example.in      Mobile: +91-99220 45018");
    w.skip();
    w.line("The Promoter agrees to sell Flat No. T1-1203 on the 12th floor of the project known as");
    w.line("Aurum Residences, Tower 1, having a carpet area of 1,540 square feet, for a total");
    w.line("consideration of Rs. 1.25 Cr (Rupees One Crore Twenty Five Lakh only), plus GST @ 5%.");
    w.skip();
    w.line("PAYMENT PLAN", { font: bold, gap: 20 });
    w.line("(i) On booking - 10%");
    w.line("(ii) On completion of plinth - 15%");
    w.line("(iii) On completion of 2nd floor slab - 10%");
    w.line("(iv) On completion of 5th floor slab - 15%");
    w.line("(v) On completion of 8th floor slab - 15%");
    w.line("(vi) On completion of brickwork and internal plaster - 15%");
    w.line("(vii) On completion of flooring and finishing - 10%");
    w.line("(viii) On possession - 10%");
    w.skip();
    w.line("Delayed payments shall attract interest at 12% per annum.");
  });
}

/** D. A contract with details missing: no email, no phone, no payment plan. */
async function sparseLayout() {
  return makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font);
    w.line("ALLOTMENT LETTER", { font: bold, size: 13, gap: 24 });
    w.line("Buyer Name: Sunita Rao");
    w.line("Unit Number: A-1004");
    w.line("Project Name: Meridian Heights - Tower A");
    w.line("Total Agreement Value: Rs. 1,52,00,000");
    w.skip();
    w.line("The payment plan will be shared separately.");
  });
}

/** E. Percent first, details side by side on one line, schedule on the second page. */
async function twoPageLayout() {
  const total = 21000000;
  return makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font);
    w.line("MERIDIAN BUILDCON PVT. LTD.", { font: bold, size: 14, gap: 24 });
    w.row(["Agreement No: MB/MH/A-1102/26", "Agreement Date: 14 July 2026"], [56, 320]);
    w.row(["Project: Meridian Heights", "Tower: Tower A"], [56, 320]);
    w.row(["Unit No: A-1102", "Floor No: 11"], [56, 320]);
    w.row(["Carpet Area: 1720 sq.ft.", "GST Rate: 5%"], [56, 320]);
    w.skip();
    w.line("Purchaser Name:");
    w.line("Dr. Aditi Kulkarni-Shah");
    w.line("Joint Applicant: Rahul Shah");
    w.line("E-mail Address: aditi.ks@example.in");
    w.line("WhatsApp No: 9820012345");
    w.line("Financier: Self funded");
    w.skip();
    w.line(`Sale Consideration: INR ${total}`);

    const w2 = writer(pages[1], font);
    w2.line("ANNEXURE B - CONSTRUCTION LINKED PAYMENT PLAN", { font: bold, size: 11, gap: 22 });
    w2.line("10% - On booking");
    w2.line("20% - On completion of plinth");
    w2.line("25% - On completion of 5th floor slab");
    w2.line("25% - On completion of terrace slab");
    w2.line("15% - On completion of finishing works");
    w2.line("5% - On possession");
  }, 2);
}

/** F. Not a contract at all. */
async function notAContract() {
  return makePdf(({ pages, font }) => {
    const w = writer(pages[0], font);
    w.line("Minutes of the weekly site meeting");
    w.line("Concrete pour for the 6th slab is planned for Thursday.");
    w.line("Cement stock is low and a delivery is expected tomorrow morning.");
    w.line("Safety audit completed with 95% compliance.");
  });
}

/* --------------------------------- Runner --------------------------------- */

const login = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "owner@meridianbuildcon.in", password: process.env.SEED_ADMIN_PASSWORD || "admin123" }),
});
const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("buildledger_session="));
if (!cookie) throw new Error(`login failed: ${login.status}`);

async function parse(buffer, name) {
  if (OUT) fs.writeFileSync(path.join(OUT, name), buffer);
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: "application/pdf" }), name);
  const res = await fetch(`${BASE}/api/contracts/parse`, { method: "POST", headers: { cookie }, body: form });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, p: body.parsed };
}

function show(p) {
  if (!p) return;
  console.log(
    `       ${p.buyerName || "-"} | ${p.unitNumber || "-"} | floor ${p.floorNumber} | ${p.carpetAreaSqFt} sqft | ${p.totalContractValue} | gst ${p.gstRate} | ${p.agreementDate || "-"} | ${p.contractNumber || "-"}`
  );
  console.log(
    `       co=${p.coApplicantName || "-"} | ${p.buyerEmail || "-"} | ${p.buyerWhatsApp || "-"} | bank=${p.loanBankName} ref=${p.loanAccountRef || "-"} officer=${p.bankOfficerEmail || "-"} | hint="${p.projectHint}"`
  );
  console.log(`       stages: ${p.schedule.map((s) => `${s.stageName} ${s.percentage}% ${s.baseAmount}`).join(" ; ") || "none"}`);
  console.log(`       found ${p.fieldsFound}/${p.fieldsExpected}, confidence ${p.confidence}, method ${p.extractionMethod}`);
  for (const w of p.warnings) console.log(`       ! ${w}`);
}

console.log("\n== A. Standard allotment agreement layouts");
for (const [variant, expect] of Object.entries({
  "tower-a-704": { buyer: "Rohan Deshmukh", co: "Neha Deshmukh", unit: "A-704", total: 13800000, date: "2026-08-18", project: "prj_mha", projectLabel: "Meridian Heights - Tower A", email: "rohan.deshmukh@example.in", phone: "+919823077401", bank: "HDFC Home Loans", ref: "HDFC-HL-8841209", officer: "disbursements.pune@hdfc.example", contract: "ALLOT-2026-A704", floor: 7, area: 1420 },
  "tower-a-902": { buyer: "Meera Kulkarni", co: "Siddharth Kulkarni", unit: "A-902", total: 16400000, date: "2026-09-05", project: "prj_mha", projectLabel: "Meridian Heights - Tower A", email: "meera.kulkarni@example.in", phone: "+919765422190", bank: "SBI Home Finance", ref: "SBI-HL-4490312", officer: "racpc.baner@sbi.example", contract: "ALLOT-2026-A902", floor: 9, area: 1680 },
  "wing-b-503": { buyer: "Karthik Nair", co: "Divya Nair", unit: "B-503", total: 9600000, date: "2026-10-02", project: "prj_veb", projectLabel: "Veranda Enclave - Wing B", email: "karthik.nair@example.in", phone: "+919845166308", bank: "ICICI Bank Home Loans", ref: "ICICI-HL-7721940", officer: "homeloans.west@icici.example", contract: "ALLOT-2026-B503", floor: 5, area: 1185 },
})) {
  const buffer = await standardAllotmentPdf(expect);
  const { status, body, p } = await parse(buffer, `fixture-${variant}.pdf`);
  show(p);
  check(`${variant}: parsed`, status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (!p) continue;
  check(`${variant}: buyer and co-applicant exact`, p.buyerName === expect.buyer && p.coApplicantName === expect.co, `${p.buyerName} / ${p.coApplicantName}`);
  check(`${variant}: unit, floor, area`, p.unitNumber === expect.unit && p.floorNumber === expect.floor && p.carpetAreaSqFt === expect.area, `${p.unitNumber} ${p.floorNumber} ${p.carpetAreaSqFt}`);
  check(`${variant}: value, gst, date, contract no`, p.totalContractValue === expect.total && p.gstRate === 5 && p.agreementDate === expect.date && p.contractNumber === expect.contract, `${p.totalContractValue} ${p.gstRate} ${p.agreementDate} ${p.contractNumber}`);
  check(`${variant}: email, WhatsApp`, p.buyerEmail === expect.email && p.buyerWhatsApp === expect.phone, `${p.buyerEmail} ${p.buyerWhatsApp}`);
  check(`${variant}: bank, loan ref, officer email`, p.loanBankName === expect.bank && p.loanAccountRef === expect.ref && p.bankOfficerEmail === expect.officer, `${p.loanBankName} ${p.loanAccountRef} ${p.bankOfficerEmail}`);
  check(`${variant}: 8 stages READ FROM THE PDF, 100%, amounts add up`, p.schedule.length === 8 && Math.round(p.schedule.reduce((s, r) => s + r.percentage, 0)) === 100 && p.schedule.reduce((s, r) => s + r.baseAmount, 0) === expect.total, JSON.stringify(p.schedule.map((s) => [s.stageName, s.percentage])));
  check(`${variant}: stage names exact`, p.schedule.map((s) => s.stageName).join("|") === STANDARD.map((s) => s[0]).join("|"), p.schedule.map((s) => s.stageName).join("|"));
  check(`${variant}: all 12 details found, no warnings`, p.fieldsFound === 12 && p.warnings.length === 0, `${p.fieldsFound} ${JSON.stringify(p.warnings)}`);
  check(`${variant}: tower suggested`, body.suggestedProjectId === expect.project, body.suggestedProjectId);
}

console.log("\n== B. Column form + real table (no colons, different stage names and percentages)");
{
  const { status, body, p } = await parse(await tableLayout(), "layout-table.pdf");
  show(p);
  check("table: parsed", status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (p) {
    check("table: buyer / co-allottee", p.buyerName === "Karthik Nair" && p.coApplicantName === "Divya Nair", `${p.buyerName} / ${p.coApplicantName}`);
    check("table: flat, floor (5th), area (1,185)", p.unitNumber === "B-503" && p.floorNumber === 5 && p.carpetAreaSqFt === 1185, `${p.unitNumber} ${p.floorNumber} ${p.carpetAreaSqFt}`);
    check("table: Rs. 96,00,000/- and dd/mm/yyyy date", p.totalContractValue === 9600000 && p.agreementDate === "2026-10-02", `${p.totalContractValue} ${p.agreementDate}`);
    check("table: allotment number with slashes", p.contractNumber === "SR/VE/B-503/2026", p.contractNumber);
    check("table: buyer email is the buyer's, not the developer's", p.buyerEmail === "karthik.nair@example.in", p.buyerEmail);
    check("table: mobile used for WhatsApp, with a note", p.buyerWhatsApp === "+919845166308" && p.warnings.some((w) => /WhatsApp number was taken/.test(w)), `${p.buyerWhatsApp} ${JSON.stringify(p.warnings)}`);
    check("table: bank, loan a/c, bank email", p.loanBankName === "ICICI Bank Home Loans" && p.loanAccountRef === "ICICI-HL-7721940" && p.bankOfficerEmail === "homeloans.west@icici-demo.in", `${p.loanBankName} ${p.loanAccountRef} ${p.bankOfficerEmail}`);
    check("table: 8 rows with THEIR percentages (10,10,15,15,15,15,10,10)", p.schedule.map((s) => s.percentage).join(",") === "10,10,15,15,15,15,10,10", p.schedule.map((s) => s.percentage).join(","));
    check("table: stage names from the table", p.schedule[2]?.stageName === "On Casting of 2nd Floor Slab" && p.schedule[7]?.stageName === "On Possession", JSON.stringify(p.schedule.map((s) => s.stageName)));
    check("table: amounts from the table", p.schedule[2]?.baseAmount === 1440000 && p.schedule.reduce((s, r) => s + r.baseAmount, 0) === 9600000, JSON.stringify(p.schedule.map((s) => s.baseAmount)));
    check("table: Total / interest / TDS rows are not stages", !p.schedule.some((s) => /total|interest|tds/i.test(s.stageName)), JSON.stringify(p.schedule.map((s) => s.stageName)));
    check("table: tower suggested (Veranda Enclave Wing B)", body.suggestedProjectId === "prj_veb", body.suggestedProjectId);
  }
}

console.log("\n== C. Agreement written as sentences");
{
  const { status, body, p } = await parse(await proseLayout(), "layout-prose.pdf");
  show(p);
  check("prose: parsed", status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (p) {
    check("prose: allottee name", p.buyerName === "Mr. Imran Sheikh", p.buyerName);
    check("prose: flat no. from a sentence", p.unitNumber === "T1-1203", p.unitNumber);
    check("prose: Rs. 1.25 Cr understood", p.totalContractValue === 12500000, String(p.totalContractValue));
    check("prose: '5th day of September 2026'", p.agreementDate === "2026-09-05", p.agreementDate);
    check("prose: email and mobile on one line", p.buyerEmail === "imran.sheikh@example.in" && p.buyerWhatsApp === "+919922045018", `${p.buyerEmail} ${p.buyerWhatsApp}`);
    check("prose: GST @ 5%", p.gstRate === 5 && !p.warnings.some((w) => /GST rate was not found/.test(w)), `${p.gstRate} ${JSON.stringify(p.warnings)}`);
    check("prose: 8 stages, 100%", p.schedule.length === 8 && p.schedule.reduce((s, r) => s + r.percentage, 0) === 100, JSON.stringify(p.schedule.map((s) => [s.stageName, s.percentage])));
    check("prose: amounts worked out from the percentage", p.schedule[1]?.baseAmount === 1875000, String(p.schedule[1]?.baseAmount));
    check("prose: interest line is not a stage", !p.schedule.some((s) => /interest|delayed/i.test(s.stageName)), JSON.stringify(p.schedule.map((s) => s.stageName)));
    check("prose: self-funded (no bank named)", p.loanBankName === "Self-Funded" && p.loanAccountRef === "", `${p.loanBankName} ${p.loanAccountRef}`);
    check("prose: carpet area, floor and project read from sentences", p.carpetAreaSqFt === 1540 && p.floorNumber === 12 && /Aurum Residences/.test(p.projectHint) && !p.warnings.some((w) => /floor was not stated/.test(w)), `${p.carpetAreaSqFt} ${p.floorNumber} "${p.projectHint}" ${JSON.stringify(p.warnings)}`);
    check("prose: tower suggested from the sentence (Aurum Residences, Tower 1)", body.suggestedProjectId === "prj_aur", body.suggestedProjectId);
    check("prose: the contract number is truly absent, so it is reported, not invented", p.contractNumber === "" && p.warnings.some((w) => /Not found in the PDF: contract number/.test(w)), `${p.contractNumber} ${JSON.stringify(p.warnings)}`);
  }
}

console.log("\n== D. Sparse contract: nothing is made up");
{
  const { status, body, p } = await parse(await sparseLayout(), "layout-sparse.pdf");
  show(p);
  check("sparse: parsed", status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (p) {
    check("sparse: what is there is read", p.buyerName === "Sunita Rao" && p.unitNumber === "A-1004" && p.totalContractValue === 15200000, `${p.buyerName} ${p.unitNumber} ${p.totalContractValue}`);
    check("sparse: email, phone, date, contract no. left empty", p.buyerEmail === "" && p.buyerWhatsApp === "" && p.agreementDate === "" && p.contractNumber === "", `${p.buyerEmail}|${p.buyerWhatsApp}|${p.agreementDate}|${p.contractNumber}`);
    check("sparse: NO payment stages invented", p.schedule.length === 0 && p.warnings.some((w) => /No payment stages were found/.test(w)), `${p.schedule.length} ${JSON.stringify(p.warnings)}`);
    check("sparse: floor worked out from the unit and said so", p.floorNumber === 10 && p.warnings.some((w) => /worked out from the unit number/.test(w)), `${p.floorNumber}`);
    check("sparse: confidence reflects what was found", p.fieldsFound <= 5 && p.confidence <= 45, `${p.fieldsFound} ${p.confidence}`);
  }
}

console.log("\n== E. Side-by-side fields, value on the next line, percent-first plan on page 2");
{
  const { status, body, p } = await parse(await twoPageLayout(), "layout-two-page.pdf");
  show(p);
  check("two-page: parsed", status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (p) {
    check("two-page: side-by-side fields", p.contractNumber === "MB/MH/A-1102/26" && p.agreementDate === "2026-07-14" && p.unitNumber === "A-1102" && p.floorNumber === 11 && p.carpetAreaSqFt === 1720, `${p.contractNumber} ${p.agreementDate} ${p.unitNumber} ${p.floorNumber} ${p.carpetAreaSqFt}`);
    check("two-page: name on the line below its label", p.buyerName === "Dr. Aditi Kulkarni-Shah", p.buyerName);
    check("two-page: joint applicant", p.coApplicantName === "Rahul Shah", p.coApplicantName);
    check("two-page: e-mail and WhatsApp", p.buyerEmail === "aditi.ks@example.in" && p.buyerWhatsApp === "+919820012345", `${p.buyerEmail} ${p.buyerWhatsApp}`);
    check("two-page: 'Self funded' recognised", p.loanBankName === "Self-Funded", p.loanBankName);
    check("two-page: INR 21000000", p.totalContractValue === 21000000, String(p.totalContractValue));
    check("two-page: 6 percent-first stages from page 2", p.schedule.map((s) => s.percentage).join(",") === "10,20,25,25,15,5", p.schedule.map((s) => `${s.stageName}:${s.percentage}`).join(" ; "));
    check("two-page: stage names cleaned", p.schedule[0]?.stageName === "On booking" && p.schedule[3]?.stageName === "On completion of terrace slab", JSON.stringify(p.schedule.map((s) => s.stageName)));
    check("two-page: project + tower combined for the suggestion", body.suggestedProjectId === "prj_mha", `${body.suggestedProjectId} hint="${p.projectHint}"`);
    check("two-page: all 12 found", p.fieldsFound === 12, `${p.fieldsFound} ${JSON.stringify(p.warnings)}`);
  }
}

console.log("\n== F. A PDF that is not a contract");
{
  const { status, body, p } = await parse(await notAContract(), "not-a-contract.pdf");
  show(p);
  check("other: answered without crashing", status === 200 && p, `status ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (p) {
    check("other: nothing invented", p.buyerName === "" && p.unitNumber === "" && p.totalContractValue === 0 && p.schedule.length === 0, `${p.buyerName}|${p.unitNumber}|${p.totalContractValue}|${p.schedule.length}`);
    check("other: low confidence", p.confidence <= 10, String(p.confidence));
    check("other: no tower suggested", body.suggestedProjectId === "", body.suggestedProjectId);
  }
}

console.log("\n== H. Letterhead email and office phone must not be mistaken for the buyer's");
{
  const withBoth = await makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font);
    w.line("GREENFIELD HOMES", { font: bold, size: 14, gap: 18 });
    w.line("Email: accounts@greenfieldhomes.example    Phone: 022-4000 1234", { size: 9, gap: 24 });
    w.line("Buyer Name: Lakshmi Iyer");
    w.line("Email: lakshmi.iyer@example.in");
    w.line("Phone: 90040 55667");
    w.line("Flat No: C-302");
    w.line("Agreement Value: Rs. 85,00,000");
    w.skip();
    w.line("Payment Schedule", { font: bold });
    w.row(["1", "On execution and registration of the Agreement", "Rs. 8,50,000", "10%"], [56, 80, 360, 470]);
    w.row(["2", "On completion of plinth", "Rs. 25,50,000", "30%"], [56, 80, 360, 470]);
    w.row(["3", "On completion of superstructure", "Rs. 34,00,000", "40%"], [56, 80, 360, 470]);
    w.row(["4", "On possession (subject to payment of all taxes)", "Rs. 17,00,000", "20%"], [56, 80, 360, 470]);
  });
  const a = await parse(withBoth, "layout-letterhead.pdf");
  show(a.p);
  check("letterhead: buyer's own email chosen", a.p?.buyerEmail === "lakshmi.iyer@example.in", a.p?.buyerEmail);
  check("letterhead: buyer's mobile chosen, office landline ignored", a.p?.buyerWhatsApp === "+919004055667", a.p?.buyerWhatsApp);
  check("letterhead: amount-before-percent rows read", a.p?.schedule.map((s) => `${s.percentage}:${s.baseAmount}`).join(",") === "10:850000,30:2550000,40:3400000,20:1700000", a.p?.schedule.map((s) => `${s.percentage}:${s.baseAmount}`).join(","));
  check("letterhead: 'registration of the Agreement' and '(... taxes)' are kept as stages", a.p?.schedule[0]?.stageName === "On execution and registration of the Agreement" && /^On possession/.test(a.p?.schedule[3]?.stageName ?? ""), JSON.stringify(a.p?.schedule.map((s) => s.stageName)));

  const onlyLetterhead = await makePdf(({ pages, font, bold }) => {
    const w = writer(pages[0], font);
    w.line("GREENFIELD HOMES", { font: bold, size: 14, gap: 18 });
    w.line("Email: accounts@greenfieldhomes.example    Phone: 022-4000 1234", { size: 9, gap: 24 });
    w.line("Buyer Name: Lakshmi Iyer");
    w.line("Flat No: C-302");
    w.line("Agreement Value: Rs. 85,00,000");
  });
  const b = await parse(onlyLetterhead, "layout-letterhead-only.pdf");
  show(b.p);
  check("letterhead only: developer's email is NOT used as the buyer's", b.p?.buyerEmail === "" && b.p?.buyerWhatsApp === "", `${b.p?.buyerEmail}|${b.p?.buyerWhatsApp}`);
}

console.log("\n== G. Bad uploads");
{
  const junk = await parse(Buffer.from("%PDF-1.4 this is not really a pdf"), "broken.pdf");
  check("broken PDF gives a clear error, not a crash", junk.status >= 400 && junk.status < 500 && typeof junk.body.error === "string", `${junk.status} ${JSON.stringify(junk.body)}`);
  console.log(`       message: ${junk.body.error}`);
  const empty = await parse(await makePdf(() => {}), "blank.pdf");
  check("blank (scan-like) PDF explains itself", empty.status >= 400 && empty.status < 500 && /scan|text/i.test(empty.body.error ?? ""), `${empty.status} ${JSON.stringify(empty.body)}`);
  console.log(`       message: ${empty.body.error}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
