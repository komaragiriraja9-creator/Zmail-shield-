# ZMAIL Shield — Setup Guide (Termux + GitHub + Vercel)

## 1. Unzip & Push to GitHub (Termux)
```bash
unzip ~/storage/downloads/zmail-shield.zip -d ~/Zmail-shield-
cd ~/Zmail-shield-
git add .
git commit -m "Deploy complete ZMAIL Shield v1"
git push
```

## 2. Live URL
Vercel will automatically deploy both:
- Frontend Web App: `https://<your-project>.vercel.app`
- Backend Scan API: `https://<your-project>.vercel.app/api/scan`

## 3. Free Gmail Auto-Reply Setup
1. Open https://script.google.com and create a New Project.
2. Paste the contents of `google-apps-script/Code.gs`.
3. Replace `YOUR-VERCEL-PROJECT` with your live Vercel URL.
4. Save, click **Run** once to grant Gmail permissions, then add a **Time-driven Trigger** (`Every minute`) for `checkForwardedEmails`.
