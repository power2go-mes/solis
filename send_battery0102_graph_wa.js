/**
 * SolisCloud / P2G Battery Report Graph Snapshot & WhatsApp Automation Script
 * Targets: Menu Karachi INV1 (BAT01 and BAT02)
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
const fs = require("fs");

// ======================== USER CONFIGURATION ========================
//  Target WhatsApp numbers with country code
const TARGET_PHONE_NUMBERS = (process.env.WHATSAPP_DESTINATIONS || "").split(",").map(phone => phone.trim()).filter(Boolean);
if (!TARGET_PHONE_NUMBERS.length) throw new Error("WHATSAPP_DESTINATIONS is required.");

// Target Battery Packs for Menu Karachi INV1
const TARGET_BATTERIES = [
    {
        sn: "1053050258180057BAT01",
        label: "BAT01 (Menu Karachi INV1)",
        name: "Menu Karachi INV1 - BAT01",
    },
    {
        sn: "1053050258180057BAT02",
        label: "BAT02 (Menu Karachi INV1)",
        name: "Menu Karachi INV1 - BAT02",
    },
];

// Timing Configuration
const INTERVAL_MINUTES = 120; // Capture & send every 30 minutes
const TOTAL_RUN_HOURS = 24;  // Run continuously for 24 hours
const DASHBOARD_URL = process.env.DASHBOARD_URL || "https://p2g-noc.vercel.app";
// ====================================================================

const AUTH_FOLDER = path.join(__dirname, ".baileys_auth");
let intervalTimer = null;
let stopTimer = null;
let isJobRunning = false;
let executionCount = 0;
let currentSock = null;

/**
 * Headless browser automation: Captures high-res graph for a specific battery pack
 */
async function captureBatteryReportGraph(browser, targetBattery) {
    console.log(`[${new Date().toLocaleTimeString()}] 🌐 Capturing graph for ${targetBattery.name}...`);

    const page = await browser.newPage();
    const tempImagePath = path.join(__dirname, `battery_${targetBattery.sn}_${Date.now()}.png`);

    try {
        const targetUrl = `${DASHBOARD_URL}/?view=report_battery`;
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 45000 });

        // Wait for the dropdown options to populate
        await page.waitForFunction(() => {
            const select = document.querySelector('select[aria-label="Filter Battery Pack"]');
            return select && select.options.length > 1;
        }, { timeout: 25000 }).catch(() => {
            console.log("⚠️ Timeout waiting for dropdown options, attempting anyway...");
        });

        // Select the specific battery pack
        const selectedText = await page.evaluate((targetLabel, targetSn) => {
            const select = document.querySelector('select[aria-label="Filter Battery Pack"]');
            if (select) {
                const matchingOpt = Array.from(select.options).find(
                    (o) => o.text.trim() === targetLabel || o.value === targetSn || o.text.includes(targetLabel)
                );
                if (matchingOpt) {
                    select.value = matchingOpt.value;
                    select.dispatchEvent(new Event("change", { bubbles: true }));
                    return matchingOpt.text;
                }
            }
            return null;
        }, targetBattery.label, targetBattery.sn);

        console.log(` Filter applied: ${selectedText || targetBattery.label}`);

        // Wait 12 seconds for ECharts to smoothly render the complete curve data
        await new Promise((r) => setTimeout(r, 12000));

        // Locate the chart card element
        const chartCardHandle = await page.evaluateHandle(() => {
            const chartInstance = document.querySelector("div[_echarts_instance_]");
            if (chartInstance) {
                return chartInstance.closest(".bg-white") || chartInstance.parentElement;
            }
            const canvas = document.querySelector("canvas");
            return canvas ? (canvas.closest(".bg-white") || canvas.parentElement) : null;
        });

        const chartCard = chartCardHandle.asElement();
        if (!chartCard) {
            throw new Error(`Could not find the battery chart card for ${targetBattery.name}`);
        }

        await chartCard.scrollIntoViewIfNeeded();
        await new Promise((r) => setTimeout(r, 2000));

        // Capture screenshot in Ultra-HD Retina 2x resolution
        await chartCard.screenshot({
            path: tempImagePath,
            type: "png",
        });

        console.log(`📸 Graph snapshot captured: ${path.basename(tempImagePath)}`);
        return tempImagePath;
    } finally {
        await page.close();
    }
}

/**
 * Execute one cycle: Capture both BAT01 and BAT02 + send to WhatsApp
 */
async function runCycle(sock) {
    if (isJobRunning) return;
    isJobRunning = true;
    executionCount++;
    console.log(`\n=======================================================`);
    console.log(`   [Cycle #${executionCount}] ${new Date().toLocaleString()}`);
    console.log(`=======================================================`);

    let browser = null;
    const tempFiles = [];

    try {
        browser = await puppeteer.launch({
            headless: "new",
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

        for (const battery of TARGET_BATTERIES) {
            console.log(`\n>>> Processing: ${battery.name} (${battery.sn})`);
            const imagePath = await captureBatteryReportGraph(browser, battery);
            tempFiles.push(imagePath);

            if (imagePath && fs.existsSync(imagePath)) {
                const imageBuffer = fs.readFileSync(imagePath);

                for (const phone of TARGET_PHONE_NUMBERS) {
                    try {
                        const cleanPhone = phone.replace(/\D/g, "");
                        const targetJid = `${cleanPhone}@s.whatsapp.net`;
                        console.log(`📤 Sending ${battery.name} graph to +${cleanPhone}...`);
                        await sock.sendMessage(targetJid, {
                            image: imageBuffer,
                        });
                        console.log(`✨ Sent ${battery.name} successfully to +${cleanPhone}!`);
                        await new Promise((r) => setTimeout(r, 1200));
                    } catch (sendErr) {
                        console.error(`❌ Failed sending to +${phone}:`, sendErr.message);
                    }
                }
            }
        }

        console.log(`\n🎉 Cycle #${executionCount} completed for all battery packs!`);
    } catch (err) {
        console.error(`❌ Cycle #${executionCount} encountered error:`, err.message);
    } finally {
        if (browser) {
            await browser.close().catch(() => { });
        }
        // Cleanup temporary image files
        for (const f of tempFiles) {
            try {
                if (fs.existsSync(f)) fs.unlinkSync(f);
            } catch (_) { }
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

    currentSock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: "silent" }),
        printQRInTerminal: false,
        syncFullHistory: false,
        keepAliveIntervalMs: 25000,
        connectTimeoutMs: 60000,
        browser: ["Windows", "Chrome", "120.0.0.0"],
    });

    currentSock.ev.on("creds.update", saveCreds);

    currentSock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log("\n=======================================================");
            console.log("📲 Scan this QR Code with WhatsApp on your phone:");
            console.log("   (WhatsApp -> Linked Devices -> Link a Device)");
            console.log("=======================================================\n");
            qrcode.generate(qr, { small: true });
        }

        if (connection === "open") {
            console.log("\n=======================================================");
            console.log("✅ WhatsApp Connected & Ready!");
            console.log(`📱 Destinations: ${TARGET_PHONE_NUMBERS.map((p) => `+${p}`).join(", ")}`);
            console.log(`🏢 Plant & Inverter: Menu Karachi Office - Menu Karachi INV1`);
            console.log(`🔋 Target Battery Packs:`);
            TARGET_BATTERIES.forEach((b) => console.log(`   - ${b.label} (${b.sn})`));
            console.log(`⏱️  Frequency: Every ${INTERVAL_MINUTES} minutes`);
            console.log(`⏳ Total Duration: ${TOTAL_RUN_HOURS} hours`);
            console.log("=======================================================\n");

            // Small 2-second stabilization before first cycle
            setTimeout(async () => {
                await runCycle(currentSock);
            }, 2000);

            // Schedule recurring 30-minute interval
            if (!intervalTimer) {
                intervalTimer = setInterval(async () => {
                    if (currentSock) await runCycle(currentSock);
                }, INTERVAL_MINUTES * 60 * 1000);
            }

            // Schedule 24-hour termination
            if (!stopTimer) {
                stopTimer = setTimeout(async () => {
                    console.log(`\n🏁 ${TOTAL_RUN_HOURS} hours completed! Shutting down...`);
                    if (intervalTimer) clearInterval(intervalTimer);
                    process.exit(0);
                }, TOTAL_RUN_HOURS * 60 * 60 * 1000);
            }
        }

        if (connection === "close") {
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

console.log("🚀 Starting Menu Karachi INV1 (BAT01 & BAT02) WhatsApp Automation...");
startWhatsAppBot();
