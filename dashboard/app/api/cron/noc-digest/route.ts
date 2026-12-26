import { NextResponse } from "next/server";
import { Pool } from "pg";
import nodemailer from "nodemailer";

const pool = new Pool({
  connectionString:process.env.DATABASE_URL || process.env.SUPABASE_DB_URL,
  ssl: { rejectUnauthorized: false }
});

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function configuredRecipients(): string[] {
  return (process.env.NOC_ALERT_EMAILS || "mes@power2go.energy")
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
}

async function evaluateConfiguredEnergyAlarms() {
  try {
    const settingsRes = await pool.query(`
      SELECT station_id, enabled, generation_threshold_kwh, charge_threshold_kwh, discharge_threshold_kwh, email_enabled, in_app_enabled, alarm_types
      FROM noc_alarm_settings
      WHERE enabled = TRUE
    `);
    if (settingsRes.rows.length === 0) return;

    const yesterday = new Date(Date.now() + 5 * 3600 * 1000);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const dateKey = yesterday.toISOString().slice(0, 10);
    const energyRes = await pool.query(`
      SELECT station_id, COALESCE(SUM(solar_pv_kwh), 0)::numeric AS generation_kwh,
             COALESCE(SUM(battery_charge_kwh), 0)::numeric AS charge_kwh,
             COALESCE(SUM(battery_discharge_kwh), 0)::numeric AS discharge_kwh
      FROM solis_daily_energy
      WHERE energy_date = $1::date
      GROUP BY station_id
    `, [dateKey]);
    const energyByPlant = new Map(energyRes.rows.map((row) => [String(row.station_id), row]));
    const plantsRes = await pool.query(`SELECT station_id, station_name FROM solis_telemetry_latest WHERE station_id = ANY($1::text[])`, [settingsRes.rows.map((row) => String(row.station_id))]);

    for (const setting of settingsRes.rows) {
      const energy = energyByPlant.get(String(setting.station_id)) || { generation_kwh: 0, charge_kwh: 0, discharge_kwh: 0 };
      const checks = [
        { type: "low_generation", value: Number(energy.generation_kwh) || 0, threshold: Number(setting.generation_threshold_kwh), label: "Solar generation", unit: "kWh", category: "LOW_GENERATION" },
        { type: "low_charge", value: Number(energy.charge_kwh) || 0, threshold: Number(setting.charge_threshold_kwh), label: "Battery charge", unit: "kWh", category: "LOW_CHARGE" },
        { type: "low_discharge", value: Number(energy.discharge_kwh) || 0, threshold: Number(setting.discharge_threshold_kwh), label: "Battery discharge", unit: "kWh", category: "LOW_DISCHARGE" },
      ];
      const plant = plantsRes.rows.find((row) => String(row.station_id) === String(setting.station_id));
      for (const check of checks) {
        if (!Array.isArray(setting.alarm_types) || !setting.alarm_types.includes(check.type) || !Number.isFinite(check.threshold) || check.value >= check.threshold || (!setting.email_enabled && !setting.in_app_enabled)) continue;
        const title = `${check.label} Below Threshold`;
        const existing = await pool.query(`SELECT 1 FROM noc_incidents WHERE station_id = $1 AND category = $2 AND created_at >= $3::date AND created_at < ($3::date + INTERVAL '1 day') LIMIT 1`, [setting.station_id, check.category, dateKey]);
        if (existing.rowCount) continue;
        await pool.query(`INSERT INTO noc_incidents (station_id, station_name, severity, category, title, description, status, created_at, updated_at) VALUES ($1, $2, 'P2', $3, $4, $5, 'OPEN', NOW(), NOW())`, [setting.station_id, plant?.station_name || setting.station_id, check.category, title, `${check.label} was ${check.value.toFixed(1)} ${check.unit}, below the configured threshold of ${check.threshold.toFixed(1)} ${check.unit} for ${dateKey}.`]);
      }
    }
  } catch (error) {
    // Settings may not exist yet on a fresh deployment; the normal digest must still work.
    console.error("Configured generation alarm evaluation skipped:", error);
  }
}

export async function GET(req: Request) {
  const cronSecret = process.env.NOC_CRON_SECRET;
  if (cronSecret && req.headers.get("x-noc-cron-secret") !== cronSecret) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  try {
    await evaluateConfiguredEnergyAlarms();
    // 1. Fetch all plants and latest telemetry
    const plantsRes = await pool.query(`
      SELECT p.station_id, p.station_name, p.installed_capacity_kw, p.solar_power_kw, p.updated_at
      FROM solis_telemetry_latest p
      ORDER BY p.station_name ASC
    `);

    // 2. Fetch open NOC incidents
    const incidentsRes = await pool.query(`
      SELECT i.severity, i.category, i.title, i.station_name, i.created_at
      FROM noc_incidents i
      JOIN noc_alarm_settings s ON s.station_id = i.station_id
      WHERE i.status IN ('OPEN', 'ACKNOWLEDGED') AND i.severity IN ('P0', 'P2')
        AND s.enabled = TRUE AND s.email_enabled = TRUE
        AND ((i.category = 'LOW_GENERATION' AND s.alarm_types @> '["low_generation"]'::jsonb)
          OR (i.category = 'LOW_CHARGE' AND s.alarm_types @> '["low_charge"]'::jsonb)
          OR (i.category = 'LOW_DISCHARGE' AND s.alarm_types @> '["low_discharge"]'::jsonb))
      ORDER BY i.severity ASC, i.created_at DESC
    `);

    const totalPlants = plantsRes.rows.length;
    const nowPkt = new Date(Date.now() + 5 * 3600 * 1000);
    const dateStr = nowPkt.toISOString().slice(0, 10);

    const offlinePlants = plantsRes.rows.filter(p => {
      if (!p.updated_at) return true;
      const diffMins = (Date.now() - new Date(p.updated_at).getTime()) / (1000 * 60);
      return diffMins > 45;
    });

    const healthyPlantsCount = totalPlants - offlinePlants.length;

    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 650px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: #0f172a; padding: 20px 24px; color: #ffffff;">
          <h2 style="margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.02em;">Power2Go Solar NOC — Morning Health Digest</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Daily Operational Readiness Report | ${dateStr} 08:00 AM PKT</p>
        </div>

        <div style="padding: 24px;">
          <!-- KPI Summary Grid -->
          <div style="display: flex; gap: 12px; margin-bottom: 24px;">
            <div style="flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; text-align: center;">
              <div style="font-size: 24px; font-weight: 800; color: #0f172a;">${totalPlants}</div>
              <div style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase;">Total Plants</div>
            </div>
            <div style="flex: 1; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 14px; text-align: center;">
              <div style="font-size: 24px; font-weight: 800; color: #059669;">${healthyPlantsCount}</div>
              <div style="font-size: 11px; font-weight: 600; color: #047857; text-transform: uppercase;">Online / Healthy</div>
            </div>
            <div style="flex: 1; background: ${offlinePlants.length > 0 ? '#fef2f2' : '#f8fafc'}; border: 1px solid ${offlinePlants.length > 0 ? '#fecaca' : '#e2e8f0'}; border-radius: 8px; padding: 14px; text-align: center;">
              <div style="font-size: 24px; font-weight: 800; color: ${offlinePlants.length > 0 ? '#dc2626' : '#0f172a'};">${offlinePlants.length}</div>
              <div style="font-size: 11px; font-weight: 600; color: ${offlinePlants.length > 0 ? '#b91c1c' : '#64748b'}; text-transform: uppercase;">Requiring Action</div>
            </div>
          </div>

          <!-- Offline / Action Required List -->
          ${offlinePlants.length > 0 ? `
            <div style="margin-bottom: 20px;">
              <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #dc2626; text-transform: uppercase; letter-spacing: 0.05em;">Sites Requiring Investigation</h4>
              <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
                <thead>
                  <tr style="background: #f1f5f9; text-align: left;">
                    <th style="padding: 8px 12px; border-bottom: 1px solid #cbd5e1;">Plant Name</th>
                    <th style="padding: 8px 12px; border-bottom: 1px solid #cbd5e1;">Capacity</th>
                    <th style="padding: 8px 12px; border-bottom: 1px solid #cbd5e1;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${offlinePlants.map(p => `
                    <tr>
                      <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #1e293b;">${p.station_name}</td>
                      <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #475569;">${p.installed_capacity_kw || '-'} kWp</td>
                      <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #dc2626; font-weight: 600;">Offline / Stale</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : `
            <div style="padding: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; color: #047857; font-size: 13px; font-weight: 600; text-align: center; margin-bottom: 20px;">
              ✅ 100% Fleet Available — All inverters reporting telemetry smoothly.
            </div>
          `}

          <!-- Open NOC Incidents -->
          <div>
            <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.05em;">Active Open Incidents (${incidentsRes.rows.length})</h4>
            ${incidentsRes.rows.length === 0 ? `
              <p style="font-size: 12px; color: #64748b; margin: 0;">No active custom NOC incidents pending resolution.</p>
            ` : `
              <ul style="padding-left: 18px; margin: 0; font-size: 12px; color: #334155;">
                ${incidentsRes.rows.map(inc => `
                  <li style="margin-bottom: 6px;">
                    <strong>[${inc.severity}] ${inc.station_name}:</strong> ${inc.title}
                  </li>
                `).join('')}
              </ul>
            `}
          </div>
        </div>

        <div style="background: #f8fafc; padding: 14px 24px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #94a3b8;">
          Power2Go Energy Operations & Maintenance Center • Generated autonomously by P2G-CLOUD
        </div>
      </div>
    `;

    if (!smtpUser || !smtpPass) {
      return NextResponse.json({
        success: false,
        emailSent: false,
        error: "SMTP_USER/SMTP_PASS are not configured. In-app incident processing completed.",
        incidents: incidentsRes.rows.length,
      }, { status: 503 });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_PORT || "587") === "465",
      auth: { user: smtpUser, pass: smtpPass },
    });
    const info = await transporter.sendMail({
      from: `Power2Go NOC <${smtpUser}>`,
      to: configuredRecipients(),
      subject: `☀️ Power2Go Solar NOC Morning Digest: ${healthyPlantsCount}/${totalPlants} Plants Online (${dateStr})`,
      html: emailHtml,
    });

    return NextResponse.json({ success: true, emailSent: true, messageId: info.messageId });
  } catch (err: any) {
    console.error("NOC Morning digest error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
