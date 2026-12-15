const SAMPLES = {
  scam: {
    sender: "SBI Alert <security@sbi-kyc-update.xyz>",
    subject: "URGENT: Your SBI Account Will Be Blocked Today!",
    body: "Dear Customer, your PAN KYC is expired. Update immediately within 24 hours to avoid account suspension: http://bit.ly/sbi-verify-now"
  },
  suspicious: {
    sender: "Rewards Team <offers@deals-hub.top>",
    subject: "Claim your ₹5,000 shopping voucher now",
    body: "Congratulations! Click here to claim your exclusive reward before midnight: https://tinyurl.com/claim-gift-2026"
  },
  safe: {
    sender: "GitHub <noreply@github.com>",
    subject: "[GitHub] A new SSH key was added to your account",
    body: "Hi, a new SSH key was recently added to your GitHub account. If this was you, no further action is needed."
  }
};

function loadSample(type) {
  const sample = SAMPLES[type];
  document.getElementById("sender").value = sample.sender;
  document.getElementById("subject").value = sample.subject;
  document.getElementById("body").value = sample.body;
}

async function runScan() {
  const sender = document.getElementById("sender").value.trim();
  const subject = document.getElementById("subject").value.trim();
  const body = document.getElementById("body").value.trim();

  if (!sender && !subject && !body) {
    alert("Please paste an email or click a Quick Test sample first.");
    return;
  }

  const btn = document.getElementById("scanBtn");
  btn.textContent = "Scanning...";
  btn.disabled = true;

  try {
    const res = await fetch("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sender, subject, body })
    });

    const data = await res.json();
    renderResult(data);
  } catch (err) {
    alert("Error connecting to scan API: " + err.message);
  } finally {
    btn.textContent = "Scan Email Now";
    btn.disabled = false;
  }
}

function renderResult(data) {
  const resultBox = document.getElementById("resultBox");
  resultBox.classList.remove("hidden");

  const badge = document.getElementById("verdictBadge");
  badge.textContent = data.verdict;
  badge.className = `badge ${data.riskLevel}`;

  document.getElementById("scoreValue").textContent = data.score;
  document.getElementById("whyText").textContent = data.whyDangerous;

  const reasonsList = document.getElementById("reasonsList");
  reasonsList.innerHTML = data.reasons.length
    ? data.reasons.map(r => `<li>${r}</li>`).join("")
    : "<li>No suspicious patterns detected.</li>";

  const stepsList = document.getElementById("stepsList");
  stepsList.innerHTML = data.nextSteps.map(s => `<li>${s}</li>`).join("");

  const linksSection = document.getElementById("linksSection");
  const linksList = document.getElementById("linksList");
  if (data.linksFound && data.linksFound.length > 0) {
    linksSection.classList.remove("hidden");
    linksList.innerHTML = data.linksFound.map(l => `<li>${l.replace(/^http/i, "hxxp")}</li>`).join("");
  } else {
    linksSection.classList.add("hidden");
  }
}
