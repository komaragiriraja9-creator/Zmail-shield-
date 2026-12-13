// REPLACE WITH YOUR SUPABASE PROJECT URL & ANON KEY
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
    pill: "1-Tap Share & Scan • Zero Tracking",
    hero_1: "Your Email.",
    hero_2: "Your Control.",
    hero_sub: "Share any email or link directly from Gmail/WhatsApp into ZMAIL Shield for instant scam & tracker detection.",
    tab_scan: "Scanner",
    lbl_sender: "Sender Email (Optional)",
    lbl_content: "Shared Email Text or Link",
    btn_scan: "Scan Now",
    btn_paste: "Paste"
  },
  te: {
    pill: "1-ట్యాప్ షేర్ & స్కాన్ • జీరో ట్రాకింగ్",
    hero_1: "మీ ఈమెయిల్.",
    hero_2: "మీ నియంత్రణ.",
    hero_sub: "Gmail లేదా WhatsApp నుండి ఏదైనా ఈమెయిల్ లేదా లింక్‌ను నేరుగా ZMAIL Shield కి Share చేసి వెంటనే చెక్ చేయండి.",
    tab_scan: "స్కానర్",
    lbl_sender: "పంపినవారి ఈమెయిల్ (ఐచ్ఛికం)",
    lbl_content: "షేర్ చేసిన ఈమెయిల్ లేదా లింక్",
    btn_scan: "ఇప్పుడే స్కాన్ చేయండి",
    btn_paste: "పేస్ట్"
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
      handleScan();
    } else {
      showToast("Clipboard is empty");
    }
  } catch {
    showToast("Long-press inside box and tap Paste");
  }
}

function loadSample(type) {
  if (type === "phish") {
    document.getElementById("senderInput").value = "security@sbi-kyc-update.tk";
    document.getElementById("contentInput").value =
      "URGENT: Your account will be suspended in 2 hours. Verify KYC now: http://bit.ly/3xFakeKyc";
  } else {
    document.getElementById("senderInput").value = "updates@github.com";
    document.getElementById("contentInput").value =
      "Your deployment on zmail-platform succeeded. View build logs at https://github.com";
  }
  handleScan();
}

function clearInputs() {
  document.getElementById("senderInput").value = "";
  document.getElementById("contentInput").value = "";
  document.getElementById("resultBox").style.display = "none";
  document.getElementById("sharedAlert").style.display = "none";
}

function analyzeThreat(sender, content) {
  let score = 0;
  const phishFlags = [];
  const trackerFlags = [];
  const text = (sender + " " + content).toLowerCase();

  const urgentWords = ["urgent", "suspend", "kyc", "verify immediately", "account blocked", "prize", "lottery", "otp", "bank alert", "click below"];
  urgentWords.forEach(w => {
    if (text.includes(w)) {
      score += 18;
      phishFlags.push(`Urgency / lure keyword detected: "${w}"`);
    }
  });

  const riskyTlds = [".tk", ".ml", ".ga", ".cf", ".gq", ".xyz", ".top", ".buzz"];
  riskyTlds.forEach(tld => {
    if (text.includes(tld)) {
      score += 25;
      phishFlags.push(`High-risk domain extension (${tld})`);
    }
  });

  const shorteners = ["bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd"];
  shorteners.forEach(s => {
    if (text.includes(s)) {
      score += 20;
      phishFlags.push(`Shortened URL hides real destination (${s})`);
    }
  });

  if (/http:\/\/\d+\.\d+\.\d+\.\d+/.test(text)) {
    score += 35;
    phishFlags.push("Raw IP address URL detected instead of domain");
  }

  if (text.includes("http://") && !text.includes("https://")) {
    score += 15;
    phishFlags.push("Unencrypted HTTP link (not HTTPS)");
  }

  if (/(utm_source|utm_campaign|mc_eid|fbclid|gclid|track|pixel|open\.php)/i.test(text)) {
    score += 10;
    trackerFlags.push("Marketing / email open tracking parameters found");
  }

  if (/<img[^>]+(width=["']?1["']?|height=["']?1["']?)/i.test(content)) {
    score += 15;
    trackerFlags.push("Hidden 1x1 spy tracking pixel detected");
  }

  if (sender && sender.includes("@")) {
    const domain = sender.split("@")[1] || "";
    if (/(g00gle|paypa1|amaz0n|sbi-|hdfc-|icici-)/i.test(domain)) {
      score += 35;
      phishFlags.push(`Lookalike / spoofed brand domain: ${domain}`);
    }
  }

  score = Math.min(100, score);
  if (phishFlags.length === 0) phishFlags.push("No obvious phishing patterns detected");
  if (trackerFlags.length === 0) trackerFlags.push("No hidden tracking pixels or UTM tags found");

  let level = "safe", verdict = "Low Risk / Looks Clean", explain = "No known scam links or hidden trackers detected. Still verify sender before sharing sensitive data.";
  if (score >= 55) {
    level = "high";
    verdict = "High Risk — Likely Phishing / Scam";
    explain = "Multiple danger signals found. Do NOT click links, enter passwords, or share OTPs.";
  } else if (score >= 20) {
    level = "warn";
    verdict = "Caution — Suspicious Signals";
    explain = "Contains shortened links, tracking parameters, or unverified patterns. Proceed carefully.";
  }

  return { score, level, verdict, explain, phishFlags, trackerFlags };
}

async function handleScan(isAutoShared = false) {
  const sender = document.getElementById("senderInput").value.trim();
  const content = document.getElementById("contentInput").value.trim();

  if (!content && !sender) {
    showToast("Paste or share an email/link first");
    return;
  }

  const res = analyzeThreat(sender, content);
  renderResult(res);

  if (isAutoShared) {
    document.getElementById("sharedAlert").style.display = "block";
  }

  const record = {
    id: Date.now(),
    sender: sender || "Shared Content",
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
    list.innerHTML = `<p class="h-meta">No scans yet. Share an email or paste a link to test.</p>`;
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
  document.getElementById("senderInput").value = item.sender === "Shared Content" ? "" : item.sender;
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

  const combined = [title, text, url].filter(Boolean).join("\\n\\n").trim();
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
      sender: row.sender || "Shared Content",
      preview: (row.content || row.sender || "").slice(0, 90),
      fullContent: row.content || "",
      score: row.risk_score || 0,
      level: row.risk_score >= 55 ? "high" : row.risk_score >= 20 ? "warn" : "safe",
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
