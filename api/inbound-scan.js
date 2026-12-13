import { Resend } from "resend";
import { createClient } from "@supabase/supabase-js";

const resend = new Resend(process.env.RESEND_API_KEY);

// Optional: Supabase లో సేవ్ చేయాలంటే
const supabase =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : null;

function analyzeEmail(subject, bodyText) {
  let score = 0;
  const flags = [];
  const text = `${subject} ${bodyText}`.toLowerCase();

  const urgentWords = ["urgent", "suspend", "kyc", "verify immediately", "account blocked", "prize", "lottery", "otp", "bank alert", "pan update"];
  urgentWords.forEach((w) => {
    if (text.includes(w)) {
      score += 18;
      flags.push(`Urgency / lure keyword: "${w}"`);
    }
  });

  if (/\.(tk|ml|ga|cf|gq|xyz|top|buzz)(\/|$|\?|\s)/i.test(text)) {
    score += 25;
    flags.push("High-risk domain extension (.tk, .xyz, .top, etc.)");
  }

  if (/(bit\.ly|tinyurl\.com|t\.co|rb\.gy|cutt\.ly|is\.gd)/i.test(text)) {
    score += 20;
    flags.push("Shortened URL hides real destination");
  }

  if (/https?:\/\/\d+\.\d+\.\d+\.\d+/i.test(text)) {
    score += 35;
    flags.push("Raw IP address link detected");
  }

  if (text.includes("http://")) {
    score += 15;
    flags.push("Unencrypted HTTP link found");
  }

  if (/(utm_source|utm_campaign|mc_eid|fbclid|gclid)/i.test(text)) {
    score += 10;
    flags.push("Marketing / click tracking parameters found");
  }

  score = Math.min(100, score);
  if (flags.length === 0) flags.push("No known phishing links or suspicious patterns detected.");

  let verdict = "LOW RISK / LOOKS CLEAN";
  let color = "#16a34a";
  let advice = "No obvious scam signals found. Still verify the sender before sharing OTPs or passwords.";

  if (score >= 50) {
    verdict = "HIGH RISK — LIKELY PHISHING / SCAM";
    color = "#dc2626";
    advice = "DANGER: Do NOT click links, download attachments, or enter credentials.";
  } else if (score >= 20) {
    verdict = "CAUTION — SUSPICIOUS SIGNALS";
    color = "#d97706";
    advice = "Proceed carefully. Contains shortened links or tracking parameters.";
  }

  return { score, verdict, color, advice, flags };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const payload = req.body;
    // Resend Inbound Webhook structure
    const emailData = payload.data || payload;
    const sender = emailData.from;
    const subject = emailData.subject || "(No Subject)";
    const bodyText = emailData.text || emailData.html || "";

    if (!sender) {
      return res.status(400).json({ error: "Missing sender address" });
    }

    // Loop prevention: మన సొంత అడ్రస్ నుండే వస్తే ఆపేయాలి
    if (sender.toLowerCase().includes("scan@")) {
      return res.status(200).json({ ignored: true });
    }

    const result = analyzeEmail(subject, bodyText);

    // Optional: Supabase DB లో సేవ్ చేయడం
    if (supabase) {
      await supabase.from("inbound_scans").insert({
        sender_email: sender,
        subject,
        risk_score: result.score,
        verdict: result.verdict,
      });
    }

    // యూజర్‌కి తిరిగి Scan Report రిప్లై పంపడం
    const flagsHtml = result.flags.map((f) => `<li>${f}</li>`).join("");

    await resend.emails.send({
      from: "ZMAIL Shield <scan@yourdomain.com>", // ఇక్కడ మీ verified Resend domain పెట్టండి
      to: sender,
      subject: `[ZMAIL Shield: ${result.score}/100] Re: ${subject}`,
      html: `
        <div style="font-family: system-ui, sans-serif; max-width: 560px; margin: auto; border: 1px solid #e2e8f0; border-radius: 14px; padding: 22px;">
          <div style="font-size: 13px; font-weight: 700; color: #2563eb; margin-bottom: 6px;">ZMAIL SHIELD • INSTANT REPORT</div>
          <h2 style="margin: 0 0 10px; color: ${result.color};">${result.verdict} (${result.score}/100)</h2>
          <p style="color: #0f172a; font-size: 15px; line-height: 1.5;">${result.advice}</p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-top: 14px;">
            <strong style="font-size: 13px; color: #475569;">Detected Signals:</strong>
            <ul style="margin: 8px 0 0; padding-left: 18px; color: #1e293b; font-size: 14px;">
              ${flagsHtml}
            </ul>
          </div>
          <p style="font-size: 12px; color: #64748b; margin-top: 18px;">Scanned by ZMAIL Shield • Your Email. Your Control.</p>
        </div>
      `,
    });

    return res.status(200).json({ success: true, score: result.score });
  } catch (err) {
    console.error("Inbound scan error:", err);
    return res.status(500).json({ error: "Failed to process forwarded email" });
  }
}
