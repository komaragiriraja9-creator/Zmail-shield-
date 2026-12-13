const SUPABASE_URL = "https://YOUR_PROJECT_ID.supabase.co";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";

const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
  SUPABASE_ANON_KEY.length > 20;

const sb = isConfigured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

let currentLang = "en";
let currentUser = null;
let historyItems = JSON.parse(localStorage.getItem("zmail_shield_history") || "[]");
let deferredPrompt = null;

const I18N = {
  en: {
    pill: "Smart Scam, Link & Tracker Shield",
    hero_1: "Your Email.",
    hero_2: "Your Control.",
    hero_sub: "Paste, share, or scan any email, link, or QR code to detect phishing, fake domains, and hidden spy trackers before clicking.",
    tab_scan: "Scanner",
    lbl_sender: "Sender Email (Optional)",
    lbl_content: "Email Text, Link, or HTML",
    btn_scan: "Scan Now",
    btn_paste: "Paste & Scan"
  },
  te: {
    pill: "స్మార్ట్ స్కామ్, లింక్ & ట్రాకర్ షీల్డ్",
    hero_1: "మీ ఈమెయిల్.",
    hero_2: "మీ నియంత్రణ.",
    hero_sub: "ఏదైనా ఈమెయిల్, లింక్ లేదా QR కోడ్‌ను స్కాన్ చేసి ఫిషింగ్, ఫేక్ డొమైన్లు మరియు ట్రాకర్లను ముందే గుర్తించండి.",
    tab_scan: "స్కానర్",
    lbl_sender: "పంపినవారి ఈమెయిల్ (ఐచ్ఛికం)",
    lbl_content: "ఈమెయిల్ టెక్స్ట్, లింక్ లేదా HTML",
    btn_scan: "ఇప్పుడే స్కాన్ చేయండి",
    btn_paste: "పేస్ట్ & స్కాన్"
  }
};

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  document.getElementById("installBtn").style.display = "inline-block";
});

async function installApp() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  document.getElementById("installBtn").style.display = "none";
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(window._tt);
  window._tt = setTimeout(() => { t.style.display = "none"; }, 2800);
}

function toggleLang() {
  currentLang = currentLang === "en" ? "te" : "en";
  document.getElementById("langBtn").textContent = currentLang === "en" ? "తెలుగు" : "English";
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const k = el.getAttribute("data-i18n");
    if (I18N[currentLang][k]) el.textContent = I18N[currentLang][k];
  });
}

function switchTab(name, btn) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById("tab-" + name).classList.add("active");
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      document.getElementById("contentInput").value = text;
      handleScan(true);
    } else {
      showToast("Clipboard is empty");
    }
  } catch {
    showToast("Long-press inside box and tap Paste");
  }
}

// Native Android BarcodeDetector API for QR Code Phishing Scan
function triggerQRScan() {
  document.getElementById("qrFileInput").click();
}

async function handleQRImage(event) {
  const file = event.target.files[0];
  if (!file) return;

  if (!("BarcodeDetector" in window)) {
    showToast("QR scan not supported on this browser — paste link instead");
    return;
  }

  try {
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const bitmap = await createImageBitmap(file);
    const codes = await detector.detect(bitmap);

    if (codes.length > 0 && codes[0].rawValue) {
      document.getElementById("contentInput").value = codes[0].rawValue;
      handleScan(true);
    } else {
      showToast("No QR code found in this image");
    }
  } catch {
    showToast("Could not read QR image");
  }
  event.target.value = "";
}

function loadSample(type) {
  if (type === "phish") {
    document.getElementById("senderInput").value = "security@sbi-kyc-update.tk";
    document.getElementById("contentInput").value =
      "URGENT: Your account will be suspended in 2 hours. Verify KYC now: http://bit.ly/3xFakeKyc?utm_source=promo";
  } else {
    document.getElementById("senderInput").value = "messages-noreply@linkedin.com";
    document.getElementById("contentInput").value =
      "You have 1 new message on LinkedIn. View it securely at https://www.linkedin.com/messaging/";
  }
  handleScan(false);
}

function clearInputs() {
  document.getElementById("senderInput").value = "";
  document.getElementById("contentInput").value = "";
  document.getElementById("resultBox").style.display = "none";
  document.getElementById("sharedAlert").style.display = "none";
}

function extractUrls(text) {
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  return [...new Set(matches)];
}

function analyzeThreat(sender, content) {
  let score = 0;
  const phishFlags = [];
  const trackerFlags = [];
  const combined = (sender + " " + content).trim();
  const text = combined.toLowerCase();

  // 1. Extract all URLs inside content
  const urls = extractUrls(combined);
  if (urls.length > 0) {
    trackerFlags.push(`Found ${urls.length} link(s): ${urls.slice(0, 2).join(", ")}`);
  }

  urls.forEach(u => {
    const lowU = u.toLowerCase();
    // @ symbol credential/redirect trick (e.g., https://google.com@evil.com)
    if (lowU.includes("@")) {
      score += 40;
      phishFlags.push(`Deceptive "@" redirect trick in URL: ${u}`);
    }
    // Punycode homograph attack (xn--)
    if (lowU.includes("xn--")) {
      score += 35;
      phishFlags.push(`Fake lookalike international domain (Punycode): ${u}`);
    }
    // Unencrypted HTTP
    if (lowU.startsWith("http://")) {
      score += 15;
      phishFlags.push(`Unencrypted HTTP link (not HTTPS): ${u}`);
    }
    // Risky free/spam TLDs
    if (/\.(tk|ml|ga|cf|gq|xyz|top|buzz|click|loan|work)(\/|$|\?)/i.test(lowU)) {
      score += 25;
      phishFlags.push(`High-risk domain extension in link: ${u}`);
    }
    // URL Shorteners
    if (/(bit\.ly|tinyurl\.com|t\.co|rb\.gy|cutt\.ly|is\.gd|ow\.ly)/i.test(lowU)) {
      score += 20;
      phishFlags.push(`Shortened URL hides real destination: ${u}`);
    }
    // Raw IP address
    if (/https?:\/\/\d+\.\d+\.\d+\.\d+/i.test(lowU)) {
      score += 35;
      phishFlags.push(`Raw IP address URL detected: ${u}`);
    }
  });

  // 2. Social engineering & urgency lures
  const urgentWords = ["urgent", "suspend", "kyc", "verify immediately", "account blocked", "prize", "lottery", "otp", "bank alert", "click below", "pan update"];
  urgentWords.forEach(w => {
    if (text.includes(w)) {
      score += 18;
      phishFlags.push(`Urgency / lure keyword: "${w}"`);
    }
  });

  // 3. Sender domain spoofing check
  if (sender && sender.includes("@")) {
    const domain = sender.split("@")[1]?.toLowerCase() || "";
    if (/(g00gle|paypa1|amaz0n|sbi-|hdfc-|icici-|linkedln|micros0ft)/i.test(domain)) {
      score += 40;
      phishFlags.push(`Spoofed / lookalike sender domain: ${domain}`);
    }
    if (/\.(tk|ml|ga|cf|gq|xyz|top)$/i.test(domain)) {
      score += 25;
      phishFlags.push(`Suspicious sender domain extension: ${domain}`);
    }
  }

  // 4. Hidden trackers & spy pixels
  if (/(utm_source|utm_campaign|mc_eid|fbclid|gclid|track|open\.php)/i.test(text)) {
    score += 10;
    trackerFlags.push("Marketing / link click tracking parameters detected");
  }

  if (/<img[^>]+(width=["']?1["']?|height=["']?1["']?)/i.test(content)) {
    score += 15;
    trackerFlags.push("Hidden 1x1 spy tracking pixel detected");
  }

  score = Math.min(100, score);
  if (phishFlags.length === 0) phishFlags.push("No phishing links or scam patterns detected");
  if (trackerFlags.length === 0) trackerFlags.push("No hidden spy trackers or UTM tags found");

  let level = "safe", verdict = "Low Risk / Looks Clean", explain = "No known scam links or hidden trackers found. Always verify sender before sharing OTPs or passwords.";
  if (score >= 50) {
    level = "high";
    verdict = "High Risk — Likely Phishing / Scam";
    explain = "Danger signals detected! Do NOT click any links, download attachments, or share OTPs.";
  } else if (score >= 20) {
    level = "warn";
    verdict = "Caution — Suspicious Signals";
    explain = "Contains shortened URLs, unencrypted HTTP, or tracking links. Verify carefully before opening.";
  }

  return { score, level, verdict, explain, phishFlags, trackerFlags };
}

async function handleScan(isAuto = false) {
  const sender = document.getElementById("senderInput").value.trim();
  const content = document.getElementById("contentInput").value.trim();

  if (!content && !sender) {
    showToast("Paste an email, link, or scan a QR first");
    return;
  }

  const res = analyzeThreat(sender, content);
  renderResult(res);

  if (isAuto) {
    document.getElementById("sharedAlert").style.display = "block";
  }

  const record = {
    id: Date.now(),
    sender: sender || "Link / Text Scan",
    preview: (content || sender).slice(0, 90),
    fullContent: content,
    score: res.score,
    level: res.level,
    verdict: res.verdict,
    created_at: new Date().toLocaleString()
  };

  historyItems.unshift(record);
  historyItems = historyItems.slice(0, 30);
  localStorage.setItem("zmail_shield_history", JSON.stringify(historyItems));
  renderHistory();

  if (sb && currentUser) {
    await sb.from("scans").insert({
      user_id: currentUser.id,
      sender: record.sender,
      content: content,
      risk_score: res.score,
      verdict: res.verdict
    });
  }
}

function renderResult(res) {
  const box = document.getElementById("resultBox");
  const badge = document.getElementById("resBadge");
  const bar = document.getElementById("riskBarFill");

  box.style.display = "block";
  document.getElementById("resTitle").textContent = res.verdict;
  document.getElementById("resExplanation").textContent = res.explain;
  badge.textContent = `${res.score}/100`;

  badge.className = "badge " + (res.level === "high" ? "b-high" : res.level === "warn" ? "b-warn" : "b-safe");
  bar.style.width = Math.max(8, res.score) + "%";
  bar.style.background = res.level === "high" ? "var(--danger)" : res.level === "warn" ? "var(--warn)" : "var(--safe)";

  document.getElementById("resPhishList").innerHTML = res.phishFlags.map(f => `<li>${f}</li>`).join("");
  document.getElementById("resTrackerList").innerHTML = res.trackerFlags.map(f => `<li>${f}</li>`).join("");
}

function renderHistory() {
  document.getElementById("histCount").textContent = historyItems.length;
  const list = document.getElementById("historyList");
  if (!historyItems.length) {
    list.innerHTML = `<p class="h-meta">No scans yet. Paste a link, email, or QR image to test.</p>`;
    return;
  }
  list.innerHTML = historyItems.map(item => `
    <div class="history-item" onclick='reloadScan(${JSON.stringify(item).replace(/'/g, "&#39;")})'>
      <div>
        <div class="h-title">${item.sender}</div>
        <div class="h-meta">${item.preview}</div>
      </div>
      <span class="badge ${item.level === "high" ? "b-high" : item.level === "warn" ? "b-warn" : "b-safe"}">${item.score}/100</span>
    </div>
  `).join("");
}

function reloadScan(item) {
  document.getElementById("senderInput").value = item.sender === "Link / Text Scan" ? "" : item.sender;
  document.getElementById("contentInput").value = item.fullContent || item.preview;
  switchTab("scanner", document.getElementById("tabBtnScanner"));
  handleScan(false);
}

async function clearHistory() {
  historyItems = [];
  localStorage.removeItem("zmail_shield_history");
  if (sb && currentUser) {
    await sb.from("scans").delete().eq("user_id", currentUser.id);
  }
  renderHistory();
  showToast("History cleared");
}

function checkIncomingShare() {
  const params = new URLSearchParams(window.location.search);
  const title = params.get("title") || "";
  const text = params.get("text") || "";
  const url = params.get("url") || "";

  const combined = [title, text, url].filter(Boolean).join("\n\n").trim();
  if (combined) {
    document.getElementById("contentInput").value = combined;
    window.history.replaceState({}, document.title, window.location.pathname);
    handleScan(true);
  }
}

async function loadCloudHistory() {
  if (!sb || !currentUser) return;
  const { data } = await sb
    .from("scans")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);

  if (data && data.length) {
    historyItems = data.map(row => ({
      id: row.id,
      sender: row.sender || "Link / Text Scan",
      preview: (row.content || row.sender || "").slice(0, 90),
      fullContent: row.content || "",
      score: row.risk_score || 0,
      level: row.risk_score >= 50 ? "high" : row.risk_score >= 20 ? "warn" : "safe",
      verdict: row.verdict || "Scanned"
    }));
    renderHistory();
  }
}

async function handleAuth(type) {
  if (!sb) {
    showToast("Add Supabase URL & Key in app.js first");
    return;
  }
  const email = document.getElementById("emailInput").value.trim();
  const password = document.getElementById("passwordInput").value.trim();
  if (!email || password.length < 6) {
    showToast("Enter valid email & 6+ char password");
    return;
  }
  const { data, error } = type === "login"
    ? await sb.auth.signInWithPassword({ email, password })
    : await sb.auth.signUp({ email, password });

  if (error) {
    showToast(error.message);
  } else {
    currentUser = data.user;
    updateAuthUI();
    await loadCloudHistory();
    showToast(type === "login" ? "Signed in!" : "Account created!");
  }
}

async function logout() {
  if (sb) await sb.auth.signOut();
  currentUser = null;
  updateAuthUI();
  showToast("Signed out");
}

function updateAuthUI() {
  const loggedIn = !!currentUser;
  document.getElementById("loggedOutBox").style.display = loggedIn ? "none" : "block";
  document.getElementById("loggedInBox").style.display = loggedIn ? "block" : "none";
  document.getElementById("modeBadge").textContent = loggedIn ? "Cloud Synced" : "Instant Mode";
  if (loggedIn) {
    document.getElementById("userEmailDisplay").textContent = currentUser.email;
  }
}

(async function init() {
  renderHistory();
  if (sb) {
    const { data } = await sb.auth.getUser();
    currentUser = data?.user || null;
    updateAuthUI();
    if (currentUser) await loadCloudHistory();
  }
  checkIncomingShare();
})();
  
