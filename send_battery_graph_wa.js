/**
 * SolisCloud / P2G Battery Report Graph Snapshot & WhatsApp Automation Script
 * Targets: Menu Karachi Office SOC comparison
 * --------------------------------------------------------------------------
 */

const {
  default: makeWASocket,
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const puppeteer = require("puppeteer");
const path = require("path");

// ======================== USER CONFIGURATION ========================
//  Target WhatsApp numbers with country code
const TARGET_PHONE_NUMBERS = [
  "923248263633",
  // "923008257604",
  // "923012685761",
];

const TARGET_PLANT = "Menu Karachi Office";
const STATION_ID = "1298491919450797504";
const METRICS = ["SOC", "Charge", "Discharge"];

// Timing Configuration
const INTERVAL_MINUTES = 60; // Capture and send every 1 hour
const DASHBOARD_URL = process.env.DASHBOARD_URL || "https://p2g-noc.vercel.app/";
// ====================================================================

const AUTH_FOLDER = path.join(__dirname, ".baileys_auth");
let cycleTimer = null;
let nextCycleAt = null;
let isJobRunning = false;
let executionCount = 0;
let currentSock = null;
let connectingSock = null;

function scheduleNextCycle() {
  if (!currentSock || cycleTimer || isJobRunning) return;
  const delay = Math.max(0, nextCycleAt - performance.now());
  cycleTimer = setTimeout(async () => {
    cycleTimer = null;
    if (!currentSock) return;
    if (performance.now() < nextCycleAt) {
      scheduleNextCycle();
      return;
    }
    nextCycleAt = performance.now() + INTERVAL_MINUTES * 60 * 1000;
    try {
      await runCycle(currentSock);
    } finally {
      scheduleNextCycle();
    }
  }, Math.ceil(delay));
}

async function captureComparisons(browser, reportUrl, { navigationTimeout, plantTimeout }) {
  const page = await browser.newPage();
  let stage = "opening Battery Report";
  try {
    console.log(`[Capture] Opening Battery Report at ${reportUrl.origin}`);
    const navigation = await page.goto(reportUrl.href, { waitUntil: "domcontentloaded", timeout: navigationTimeout });
    if (navigation && !navigation.ok()) throw new Error(`Dashboard returned HTTP ${navigation.status()}`);
    console.log("[Capture] Waiting for Menu Karachi Office in plant list");
    stage = "waiting for the plant filter";
    const plantFilter = 'select[aria-label="Filter Plant"]';
    await page.waitForFunction((selector, plant) =>
      Array.from(document.querySelector(selector)?.options || []).some(option => option.value === plant),
      { timeout: plantTimeout }, plantFilter, TARGET_PLANT);

    console.log("[Capture] Selecting plant and waiting for comparison API");
    stage = `waiting for the daily comparison API for station ${STATION_ID}`;
    const reportRequests = new Set();
    const isDailyComparison = url => url.searchParams.get("compareStation") === STATION_ID &&
      url.searchParams.get("period") === "day" && !url.searchParams.get("compareInverter") &&
      !url.searchParams.get("deviceSn");
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/reports") reportRequests.add(url.search);
    });
    const [response] = await Promise.all([
      page.waitForResponse(res => {
        const url = new URL(res.url());
        return url.pathname === "/api/reports" && isDailyComparison(url);
      }, { timeout: 45000 }),
      page.select(plantFilter, TARGET_PLANT),
    ]).catch(err => {
      const requests = [...reportRequests].join(", ") || "none";
      const dashboardHint = [...reportRequests].some(query => isDailyComparison(new URL(query, DASHBOARD_URL)))
        ? ""
        : ` No matching request was issued by ${DASHBOARD_URL}. Set DASHBOARD_URL to a dashboard with SOC comparison support.`;
      throw new Error(`${err.message}. Report requests after plant selection: ${requests}.${dashboardHint}`, { cause: err });
    });
    if (!response.ok()) throw new Error(`Comparison API returned HTTP ${response.status()}.`);
    const report = await response.json();
    if (!report.success || !report.comparison?.some(p => p.soc_pct != null)) {
      throw new Error("Menu Karachi has no SOC comparison readings for this capture.");
    }

    console.log("[Capture] Comparison readings received; locating graph controls");
    stage = "locating comparison graph controls";
    const controls = '[aria-label="Comparison metrics"]';
    await page.waitForSelector(controls);
    const captures = [];
    for (const metric of METRICS) {
      stage = `rendering the ${metric} comparison chart`;
      const found = await page.$$eval(controls + ' button', (buttons, metric) => {
        const target = buttons.find(button => button.textContent.trim() === metric);
        if (!target) return false;
        if (target.getAttribute("aria-pressed") !== "true") target.click();
        return true;
      }, metric);
      if (!found) throw new Error(`Comparison metric button missing: ${metric}`);
      await page.waitForFunction((selector, metric) =>
        [...document.querySelectorAll(selector + ' button[aria-pressed="true"]')]
          .some(button => button.textContent.trim() === metric),
        { timeout: 15000 }, controls, metric);
      await page.$$eval(controls + ' button[aria-pressed="true"]', (buttons, metric) => {
        for (const button of buttons) {
          if (button.textContent.trim() !== metric) button.click();
        }
      }, metric);
      await page.waitForFunction((selector, plant, metric) => {
        const controls = document.querySelector(selector);
        const selected = controls?.querySelectorAll('button[aria-pressed="true"]');
        return selected?.length === 1 && selected[0].textContent.trim() === metric &&
          document.querySelector('select[aria-label="Filter Plant"]')?.value === plant &&
          document.querySelector('select[aria-label="Filter Inverter"]')?.value === "All" &&
          document.querySelector('select[aria-label="Filter Battery Pack"]')?.value === "All" &&
          controls.closest(".bg-white")?.querySelector("[_echarts_instance_] canvas");
      }, { timeout: 15000 }, controls, TARGET_PLANT, metric);
      // Let the chart finish animating after the metric changes.
      await new Promise(resolve => setTimeout(resolve, 1500));
      stage = `capturing the ${metric} chart screenshot`;
      console.log(`[Capture] Capturing ${metric} chart image`);
      const png = await page.evaluate(selector => {
        const canvases = [...(document.querySelector(selector)?.closest(".bg-white")
          ?.querySelectorAll("[_echarts_instance_] canvas") || [])];
        if (!canvases.length || !canvases[0].width || !canvases[0].height) return null;
        const output = document.createElement("canvas");
        output.width = canvases[0].width;
        output.height = canvases[0].height;
        const context = output.getContext("2d");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, output.width, output.height);
        for (const canvas of canvases) context.drawImage(canvas, 0, 0);
        return output.toDataURL("image/png").split(",")[1];
      }, controls);
      if (!png) throw new Error("Battery comparison plot missing.");
      captures.push({ metric, image: Buffer.from(png, "base64") });
    }
    if (new Set(captures.map(({ image }) => image.toString("base64"))).size !== captures.length) {
      throw new Error("The comparison captures contain identical images. No WhatsApp messages were sent.");
    }
    return captures;
  } catch (err) {
    throw new Error(`${stage}: ${err.message}`, { cause: err });
  } finally {
    await page.close().catch(() => { });
  }
}

async function runCycle(sock) {
  if (isJobRunning) return;
  isJobRunning = true;
  executionCount++;
  console.log(`\n=======================================================`);
  console.log(`   [Cycle #${executionCount}] ${new Date().toLocaleString()}`);
  console.log(`=======================================================`);

  let browser = null;

  try {
    console.log("[Capture] Launching Chrome");
    browser = await puppeteer.launch({
      headless: true,
      timeout: 20000,
      protocolTimeout: 45000,
      defaultViewport: {
        width: 1920,
        height: 1080,
        deviceScaleFactor: 2, // Ultra-HD 2x sharpness
      },
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--force-device-scale-factor=2",
        "--enable-font-antialiasing",
      ],
    });

    const reportUrl = new URL("/", DASHBOARD_URL);
    reportUrl.searchParams.set("view", "report_battery");
    let captures;
    try {
      captures = await captureComparisons(browser, reportUrl, { navigationTimeout: 45000, plantTimeout: 30000 });
    } catch (err) {
      const loadingTimedOut = err.cause?.name === "TimeoutError" &&
        /^(opening Battery Report|waiting for the plant filter):/.test(err.message);
      if (!loadingTimedOut) throw err;
      console.warn(`[Capture] ${err.message}. Retrying once with more time for the report to load.`);
      captures = await captureComparisons(browser, reportUrl, { navigationTimeout: 75000, plantTimeout: 60000 });
    }
    if (!sock) {
      for (const { metric, image } of captures) {
        const checksum = require("node:crypto").createHash("sha256").update(image).digest("hex").slice(0, 12);
        console.log(`[Test] Captured ${metric} PNG: ${image.length} bytes (SHA-256: ${checksum})`);
      }
      return;
    }
    console.log("[WhatsApp] Sending comparison screenshots");
    for (const phone of TARGET_PHONE_NUMBERS) {
      for (const { metric, image } of captures) {
        try {
          await sock.sendMessage(`${phone.replace(/\D/g, "")}@s.whatsapp.net`, {
            image,
            caption: `${TARGET_PLANT} | Battery ${metric} comparison`,
          });
          console.log(`${TARGET_PLANT} ${metric} comparison sent.`);
        } catch (err) {
          console.error(`Failed sending ${metric} comparison:`, err.message);
        }
      }
    }
  } catch (err) {
    console.error(`❌ Cycle #${executionCount} encountered error:`, err.message);
    if (!sock) process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close().catch(() => { });
    }
    isJobRunning = false;
  }
}

// Catch unhandled errors and socket resets so Node.js process stays alive for 24h
process.on("uncaughtException", (err) => {
  if (err.code === "ECONNRESET" || err.message?.includes("terminated") || err.name === "TypeError") {
    console.warn("⚠️ Network transient error handled gracefully:", err.message);
  } else {
    console.error("⚠️ Uncaught exception captured:", err);
  }
});

process.on("unhandledRejection", (reason) => {
  console.warn("⚠️ Unhandled promise rejection handled gracefully:", reason?.message || reason);
});

// Cache WhatsApp version to avoid recurring external fetch calls that trigger ECONNRESET
let cachedBaileysVersion = null;
async function getSafeBaileysVersion() {
  if (cachedBaileysVersion) return cachedBaileysVersion;
  try {
    const { version } = await fetchLatestBaileysVersion();
    cachedBaileysVersion = version;
    return version;
  } catch (err) {
    console.warn("⚠️ Could not fetch latest Baileys version online, using fallback [2, 3000, 1015901307]:", err.message);
    cachedBaileysVersion = [2, 3000, 1015901307];
    return cachedBaileysVersion;
  }
}

/**
 * Start Baileys WhatsApp Connection
 */
async function startWhatsAppBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const version = await getSafeBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    syncFullHistory: false,
    keepAliveIntervalMs: 25000,
    connectTimeoutMs: 60000,
    browser: ["Windows", "Chrome", "120.0.0.0"],
  });

  connectingSock = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    if (sock !== connectingSock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log("\n=======================================================");
      console.log("📲 Scan this QR Code with WhatsApp on your phone:");
      console.log("   (WhatsApp -> Linked Devices -> Link a Device)");
      console.log("=======================================================\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      currentSock = sock;
      console.log("\n=======================================================");
      console.log("✅ WhatsApp Connected & Ready!");
      console.log(`📱 Destinations: ${TARGET_PHONE_NUMBERS.map((p) => `+${p}`).join(", ")}`);
      console.log(`Report: ${TARGET_PLANT} | All inverters | All packs | ${METRICS.join(", ")}`);
      console.log(`⏱️  Frequency: Every ${INTERVAL_MINUTES} minutes (1 hour)`);
      console.log(`⏳ Total Duration: Continuous (forever)`);
      console.log("=======================================================\n");

      // Delay only the first cycle. Reconnects preserve its scheduled deadline.
      nextCycleAt ??= performance.now() + 2000;
      scheduleNextCycle();
    }

    if (connection === "close") {
      connectingSock = null;
      currentSock = null;
      clearTimeout(cycleTimer);
      cycleTimer = null;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        console.log(`🔌 Connection interrupted (code ${statusCode || "unknown"}), reconnecting in 3s...`);
        setTimeout(startWhatsAppBot, 3000);
      } else {
        console.log("Logged out from WhatsApp. Please delete .baileys_auth and rescan.");
      }
    }
  });
}

console.log("🚀 Starting Menu Karachi battery comparison WhatsApp Automation...");
if (process.argv.includes("--capture-only")) {
  runCycle(null);
} else {
  startWhatsAppBot();
}
