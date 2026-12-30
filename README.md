# Kuwezeshana Loan Management System
**Busanda General Company Limited** · one Node.js application with its own database:

- **Website (frontend)** – home page, loan calculator, loan types, contact, and three entry doors: **Customers**, **Staff**, **Administrator**.
- **Customer portal** (`/#/akaunti`) – open an account with an **SMS code, e-mail code or Google**, fill in the registration form, upload a NIDA photo and passport photo, and the loan account (**KUW-000001…**) opens **automatically** when every requirement is met. Then apply for a loan online and follow the balance, schedule and payments. Swahili first, English button.
- **Staff login portal** (`/staff`) – sign in with a **one-time code** sent to their phone or e-mail – that is the whole sign-in. A password or Google sign-in is followed by a one-time code to their own phone or e-mail. A device can be remembered for 30 days. New staff create an account and wait: the server refuses activation until **HR onboarding is complete and the CEO approves**. Forgot password by code.
- **Admin portal** (`/staff#/admin`) – admin sign in and registration; signed-in card, **sign out / sign out on all devices**, **create staff accounts**, people waiting for approval, create customer accounts, shortcuts.
- **Back office – lending and collection**: dashboard (portfolio, collections, arrears, PAR 30, follow-ups due, profit this month), borrowers (KYC verification, documents, saved GPS home location), loans (flat or reducing interest, approve, pay out, schedule, penalties, write-off), **top-ups** (the new loan clears the old one first; interest not yet due is waived; the borrower receives the difference), repayments (cash, mobile money, bank; optional GPS of field collections; two-person reversals), online customers, reports.
- **CRM – Follow-ups**: today's list of promises to pay that are due and late borrowers nobody has contacted for 3 days; log calls, SMS, WhatsApp, visits and promises to pay (kept / broken); **prospects** pipeline (new → contacted → interested → applied → became borrower / lost) with next steps, and one click to register a prospect as a borrower.
- **Field visits (GPS)**: staff record a visit from their phone; the GPS position and the server's time are saved and cannot be changed. Managers see every visit on a map link and visits far from the borrower's saved home are flagged.
- **Finance**: expenses (by category, with reference; cannot be edited; a second person voids mistakes), **profit & loss** (interest, penalties and fees received minus expenses and write-offs, any period, 6-month chart, print) and **cash flow**.
- **HR & payroll**: staff onboarding (ID/passport, TIN, photos, fingerprint card with consent, checklist), salaries and bank details (visible only to payroll staff and the CEO), monthly **payroll** with PAYE, NSSF, WCF and SDL worked out, approved only by the CEO, locked after approval, payslips to print, each employee sees only their own payslips; **leave** requests and approvals with annual-leave balance.
- **Administration**: staff & approvals, sign-in log, settings (company, security, lending, top-up rules, payroll rates, expense categories, leave types) & loan products, tamper-evident audit log, data export.

Works on phones, tablets and computers. No build step: upload, install, start.

**Where the data is kept.** On a normal server (VPS, Hostinger, Render, cPanel, Docker) everything is in one SQLite file plus an uploads folder on the server's disk. On **Vercel**, which has no lasting disk, the same data goes to **Turso** (hosted SQLite) and uploaded documents to a **private Vercel Blob** store. The app chooses automatically from its settings; the code is the same.

**One live system.** You can deploy the same GitHub repository to Hostinger and to Vercel, but they would be two separate systems with separate data. Pick one for real customers and staff; use the other only for testing.

---
## 1. What you need
- A server or hosting plan that runs **Node.js 22 (version 22.13 or newer)** – VPS, Render, Railway, Fly.io, or cPanel hosting with "Setup Node.js App". No compiling is needed: if the fast database driver cannot be installed, the app automatically uses the database engine built into Node.js.
- A **domain** with HTTPS (e.g. `mikopo.busanda.co.tz`).
- For real SMS codes: a **Beem Africa** or **Africa's Talking** account and an approved sender name.
- For e-mail codes: any **SMTP** mailbox (Zoho Mail, Google Workspace, your host's e-mail).
- Optional: a **Google OAuth client ID** for "Continue with Google".

## 2. Settings (the `.env` file)
1. Copy `.env.example` to `.env`.
2. Run `npm run make-secret` and paste the result as `SECRET_KEY` (keep it secret; changing it signs everyone out).
3. Set `CEO_EMAIL` to the e-mail the CEO will register with.
4. Fill in the SMS provider and SMTP lines.
5. Optional: `GOOGLE_CLIENT_ID` (Google Cloud Console → APIs & Services → Credentials → OAuth client ID → Web application → *Authorised JavaScript origins*: `https://your-domain`).

Without an SMS/e-mail provider the codes are only written to the server log, so set them up before real use.

## 3. Hosting – pick one
Use **kuwezeshana-hostinger.zip** to upload to Hostinger directly, or **kuwezeshana-github.zip** to put the code on GitHub (for Vercel, or for Hostinger auto-deploy).

### Hostinger (Business Web Hosting or any Cloud plan) – upload the zip
Use **kuwezeshana-hostinger.zip** (its files are at the top level, as Hostinger requires).
1. In hPanel go to **Websites → Add Website → Node.js Web App** (Hostinger may label it "Push your code, we host it"), then choose **Upload your files** and upload the zip. If your domain is already a website on the plan, remove that website first.
2. Check the build settings: Framework **Other** (or Express), Node.js version **22**, Runtime **Node.js**, Package manager **npm**, Build command **empty**, Entry file **server.js**.
3. Environment variables: Hostinger lists the keys from `.env.example`. Enter `NODE_ENV=production`, `CEO_EMAIL` (your CEO e-mail) and `TRUST_PROXY=1`. Add your SMS keys (Beem or Africa's Talking) and `SMTP_URL` for e-mail codes. A Hostinger mailbox works: `smtps://no-reply%40yourdomain:PASSWORD@smtp.hostinger.com:465`. `SECRET_KEY` and `DATA_DIR` can be left out.
4. Press **Deploy** and wait for the build to finish. Then turn on **SSL** for the domain in hPanel. GPS, Google sign-in and secure cookies need `https://`.
5. Open `https://yourdomain/staff#/admin-register` and register with the CEO e-mail.

Where the data is kept: `~/domains/yourdomain/kuwezeshana-data/` (database, uploaded documents and `secret.key`). It sits outside the build folder, so redeploys keep it. Download that folder regularly from hPanel → File Manager as your backup.
To update the app later: upload the new zip as a new deployment of the same website; the data folder is kept.
If the app has been idle, Hostinger may pause it; the first visit wakes it (a few seconds).

### Put the code on GitHub (needed for Vercel, optional for Hostinger)
1. On github.com, create a **private** repository (for example `kuwezeshana`), without a README.
2. Unzip **kuwezeshana-github.zip**. In a terminal inside the folder:
   ```
   git init -b main
   git add -A
   git commit -m "KUWEZESHANA"
   git remote add origin https://github.com/YOUR-ACCOUNT/kuwezeshana.git
   git push -u origin main
   ```
   (Or use GitHub Desktop: *Add existing repository* → *Publish repository* → keep it private.)
3. GitHub then runs the tests on every push (the *Actions* tab). A green tick means all tests passed on both database engines.

Never put a real `.env` file in the repository; it is already excluded by `.gitignore`.

### Hostinger from GitHub (redeploys on every push)
1. hPanel → **Websites → Add Website → Node.js Web App → Import Git repository**. Connect GitHub and choose the repository and the `main` branch.
2. Use the same build settings and environment variables as the zip upload above (Node.js 22, entry file `server.js`, no build command; `NODE_ENV`, `CEO_EMAIL`, `TRUST_PROXY=1` and your SMS and e-mail keys).
3. Deploy. From now on every push to `main` redeploys. The data folder (`~/domains/yourdomain/kuwezeshana-data`) is kept.

### Vercel (with Turso and Vercel Blob)
Vercel runs the app as one function and serves the pages from its CDN. It has no lasting disk, so it needs a database and a file store:
1. vercel.com → **Add New → Project** → import the GitHub repository. Vercel detects Express from `server.js`; leave the build command empty. The first deployment may fail until steps 2 and 3 are done. That is expected.
2. In the project, open **Storage**:
   - **Turso** (Vercel Marketplace): create a database and connect it to the project. This adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
   - **Blob**: create a store with access **Private** and connect it to the project. This adds `BLOB_STORE_ID`. Uploaded NIDA photos and contracts must stay private.
3. **Settings → Environment Variables** (Production): `NODE_ENV=production`, `SECRET_KEY` (run `npm run make-secret` on any computer, or any 48 random characters), `CEO_EMAIL` and/or `CEO_PHONE` (the CEO can then register by e-mail or by SMS), `CRON_SECRET` (16+ random characters), `TRUST_PROXY=1`, and your SMS and e-mail keys.
4. **Settings → Functions → Region**: choose the region closest to where the Turso database lives. Every page makes several database calls, so the two should be close.
5. **Deployments → Redeploy**. Then open `https://your-project.vercel.app/staff#/admin-register` and register with the CEO e-mail. Add your own domain under **Settings → Domains**.

What is different on Vercel:
- **Daily job.** `vercel.json` schedules `/api/cron/daily` at 00:05 Dar es Salaam time to refresh balances and arrears. Check it under **Schedules** after the first day.
- **Uploads** are limited to 4 MB per file. The browser shrinks large phone photos automatically.
- **Backups.** Turso keeps its own backups (see your Turso plan). Also use **Settings → Export all data** regularly. `npm run backup` is for servers with a disk only.
- **Security headers** for the pages come from `vercel.json`. The API sends its own, as on any server.

### A. VPS (DigitalOcean, Contabo, Hetzner, or a Tanzanian data centre) – recommended
```bash
# Ubuntu 22.04/24.04
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs nginx
sudo npm install -g pm2
sudo mkdir -p /var/lib/kuwezeshana && sudo chown $USER /var/lib/kuwezeshana
cd ~ && unzip kuwezeshana-app.zip && cd kuwezeshana-app
npm ci --omit=dev
cp .env.example .env && nano .env        # SECRET_KEY, CEO_EMAIL, DATA_DIR=/var/lib/kuwezeshana, SMS, SMTP
pm2 start ecosystem.config.js && pm2 save && pm2 startup
```
Nginx (`/etc/nginx/sites-available/kuwezeshana`, then `sudo ln -s` it into `sites-enabled` and reload):
```nginx
server {
  server_name mikopo.busanda.co.tz;
  client_max_body_size 10m;
  location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
}
```
HTTPS: `sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d mikopo.busanda.co.tz`.
Firewall: `sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable`.

### B. Render.com or Railway.app
1. Put the folder in a **private** GitHub repository (the `.gitignore` keeps `.env` and data out).
2. Create a *Web Service* from the repository. Build command `npm ci --omit=dev`, start command `npm start`.
3. Add a **persistent disk / volume** mounted at `/data` and set `DATA_DIR=/data`. *Without a disk, all data is lost at every deploy.*
4. Add the `.env` values as environment variables, and your domain under *Custom domains* (HTTPS is automatic).

### C. cPanel hosting with "Setup Node.js App"
1. cPanel → **Setup Node.js App** → *Create application*: Node.js 22, mode *Production*, application root `kuwezeshana-app`, URL your (sub)domain, startup file `server.js`.
2. Upload the zip with **File Manager** into that folder and extract it.
3. In the app page, add the environment variables (`SECRET_KEY`, `CEO_EMAIL`, `NODE_ENV=production`, `TRUST_PROXY=1`, `DATA_DIR=/home/YOURUSER/kuwezeshana-data`, SMS, SMTP).
4. Press **Run NPM Install**, then **Restart**. Turn on AutoSSL for HTTPS.
5. If *Run NPM Install* reports that `better-sqlite3` could not be built, that is fine: it is optional and the app uses Node.js's own database engine instead.

### D. Docker
```bash
docker build -t kuwezeshana .
docker run -d --name kuwezeshana --restart unless-stopped -p 3000:3000 --env-file .env -v kuwezeshana-data:/data kuwezeshana
```
Put Nginx or Caddy in front for HTTPS.

## 4. First use
1. Open `https://your-domain/staff#/admin-register` → **Register as administrator** with the **CEO_EMAIL** address → enter the code → you are the **CEO**.
2. The **Admin portal** opens straight away. From then on, sign in at `/staff#/admin` with your phone or e-mail and the 6-digit code you receive. (Connect SMS or e-mail – section 2 – so codes actually reach you; until then they appear only in the server log.)
3. **Settings**: check the company details, help numbers, Lipa namba / bank details, and confirm the **loan products** (the four installed are sample terms).
4. **Admin portal → Create a staff account** for each staff member, or let them register at `/staff#/register`.
5. **Staff onboarding** (HR): create each employee record (NIDA/passport, TIN, phone, position), record the signed consent, upload the passport photo, ID copy, contract and fingerprint card, tick the checks, and link the record to their login.
6. **Staff & approvals**: approve each person (the button only works once onboarding is complete) and choose their role.
7. **Payroll** (CEO or accountant): enter each active employee's salary and bank or mobile number. Check **Settings → Payroll rates** with your accountant (installed: PAYE monthly bands 0/8/20/25/30%, NSSF 10% + 10%, WCF 0.5%, SDL 3.5% switched off until you have 10 or more employees). Each month: *Prepare payroll* → CEO *Approve* → *Mark as paid* (the cost goes into Expenses automatically).
8. Give customers the website address. They register themselves; their accounts open automatically. Verify each customer's NIDA (Borrowers → *Verify documents*) before approving their first loan.

## 5. Daily care
- **Backups**: `npm run backup` (safe while running; keeps the last 30). Schedule it daily, e.g. `crontab -e` → `0 2 * * * cd ~/kuwezeshana-app && npm run backup`. Also copy `DATA_DIR/backups` and `DATA_DIR/uploads` off the server every week.
- **Restore**: stop the app, copy a backup file to `DATA_DIR/kuwezeshana.db`, start the app.
- **Updates**: replace the program files (never `DATA_DIR` or `.env`), `npm ci --omit=dev`, restart.
- **CEO lost their phone**: sign in with a code to your e-mail and use *Sign out on all devices*. If you cannot, run `npm run reset-ceo-mfa` in the app folder (on Vercel: on your computer with the Turso settings in `.env`). (Staff: the CEO resets them in *Staff & approvals*.)
- Monthly: read the **Sign-in log** and **Audit log**, deactivate unused staff, compare the cash book with **Reports**.

## 5. Lipa Namba and website applications
- **Lipa Namba** – in *Settings → Lipa Namba* enter your till numbers for M-Pesa, Mixx by Yas, Airtel Money and HaloPesa and the name customers see when paying. They appear on the website and in every customer's account with a copy button. After paying, the customer enters the **transaction ID** from the SMS in their account ("I have paid"). It appears at the top of **Repayments** for a cashier, who finds it on the mobile money statement and presses **Confirm** (the repayment is recorded with that ID, so it can never be entered twice) or **Not found** with a reason the customer sees.
- **Website applications** – the *Omba mkopo* form takes the applicant's name, phone, **e-mail**, location, business, loan type and amount and sends it straight into the system as a CRM prospect (*Follow-ups*), source "Website application". The office (Help e-mail in Settings, or `CEO_EMAIL`) gets an e-mail and the applicant gets a confirmation – once e-mail sending (`SMTP_URL`) is set up. WhatsApp remains as a second button. Webhook events: `application.received`, `payment.reported`.

## 5d. Phones, tablets and computers (app)
The system is an installable web app (PWA). It works in any modern browser on Android, iPhone, iPad, Windows, Mac and Chromebook, adapts to phone, tablet and laptop screens, and can be **installed like an app**: tap **📲 Pakua app / Install app** in the top bar (Android, Windows, Mac: one tap; iPhone/iPad: Safari → Share → *Add to Home Screen*). To invite someone, send them **https://YOUR-SITE/app** (or `/pakua`): it opens a download page that shows the right steps for their device, with a QR code and WhatsApp / SMS / e-mail share buttons (also in *Admin portal → Share the app*). Installed, it opens full-screen with the K icon and has shortcuts to *Akaunti*, *Wafanyakazi* and *Msimamizi*. Without network it shows an offline page; account data is never stored on the device.
- **Google Play**: package the site as an Android app (Trusted Web Activity) with PWABuilder or Bubblewrap, package name `tz.co.busanda.kuwezeshana`. After uploading, set `ANDROID_PACKAGE` and `ANDROID_SHA256` (Play Console → App integrity → app signing key SHA-256; the upload key too, comma-separated) so `/.well-known/assetlinks.json` links the app to the site. Store graphics: `public/assets/icon-512.png`, `public/assets/screens/` (phone and laptop screenshots, 1024×500 feature graphic). Personal-loan apps must use the *Finance* category, fill in the Financial features declaration, and show the minimum and maximum repayment period, maximum APR and a cost example in the listing; loans must not require full repayment within 60 days.
- **Apple App Store**: Apple only accepts personal-loan apps whose maximum APR (with fees) is 36% or less and that do not require full repayment within 60 days, so the current loan products would not pass for a customer app. iPhone and iPad users install it from Safari instead (no App Store needed). A staff-only app can be distributed privately (Apple Business Manager custom app) if wanted.
- **Languages**: Swahili and English everywhere. The staff and admin pages use a Swahili dictionary (`public/assets/i18n-staff.js`); add or correct a phrase there. The language chosen is remembered on the device for the whole system.

## 5e. Website & app visitors report
*Back office → Website & app* (anyone with "See reports") shows, for the last 7 / 30 / 90 days or 12 months: website visitors (unique and visits, new, today), app installs (Android and computers report the install; iPhone/iPad count the first opening from the home screen), people using the installed app, how many tapped "Install app" and how many of them installed, loan applications from the website form, visitors per day (chart), where visitors come from (WhatsApp, Google, Facebook, QR code, direct…), phones vs computers and systems, pages, and how often the app link was shared. Counting is anonymous and first-party: a random number kept in the browser identifies a returning visitor; the server stores only a fingerprint of it, never names, phone numbers or IP addresses. Robots are ignored; data older than ~13 months is deleted.

## 5a. Day / night view
Every page (website, customer account, staff and admin) has a **☾ Usiku / ☀ Mchana** (Night / Day) button in the top bar. The choice is remembered on that phone or computer; until someone chooses, the page follows the device's own light or dark setting.

## 5b. Several roles for one staff member
In *Staff & approvals → Change access* the CEO picks a **main role** (shown on lists and payslips) and ticks **Also works as** for every other role that person does, e.g. a cashier who also does marketing. They get everything each ticked role allows, plus any extra permissions ticked below.

## 5c. Connecting other systems (API, MCP, webhooks)
Open *Admin portal → Integrations (API)* (CEO only).
- **API keys** – create one key per connected system, ticking only the permissions it needs (read borrowers, read loans, read or record repayments, read the business summary, add prospects). The key is shown **once**; store it as a secret in the other system. Revoke a key at any time; it stops working at once. Keys stop working if the person who created them is deactivated.
- **REST API** – `https://YOUR-SITE/api/v1`, described in OpenAPI at `/api/v1/openapi.json` (import it into Postman, Zapier, Make, n8n or Power Automate). Send the key as `Authorization: Bearer kw_live_…`. Example – record an M-Pesa repayment:
  `curl -X POST https://YOUR-SITE/api/v1/payments -H "Authorization: Bearer kw_live_…" -H "Content-Type: application/json" -d '{"loan_no":"LN-000045","amount":50000,"channel":"mpesa","reference":"QHX12ABC34"}'`
  Sending the same reference again returns the first receipt, so retries never double-count. Cash is recorded only in the office. Every change made through the API is in the Audit log as "via API key …".
- **MCP server** – `https://YOUR-SITE/mcp` (Model Context Protocol, Streamable HTTP). Lets AI assistants such as Claude or ChatGPT search borrowers, read loans and repayments, see the business summary, record repayments and add prospects, with the same keys and permissions. Client settings: `{"mcpServers":{"kuwezeshana":{"type":"http","url":"https://YOUR-SITE/mcp","headers":{"Authorization":"Bearer kw_live_…"}}}}`.
- **Webhooks** – KUWEZESHANA POSTs JSON to your https address when a repayment is recorded or a loan is applied for, approved, rejected or paid out, or a prospect is added through the API. Check each message with `X-Kuwezeshana-Signature = "sha256=" + HMAC-SHA256(secret, X-Kuwezeshana-Timestamp + "." + body)`. Failed deliveries are retried up to 6 times (on Vercel the retries run with the daily schedule). Only public https addresses are accepted.
- Requests from other websites' pages are refused (call the API from a server or tool, never from a browser on another site). Each key may make 120 requests a minute (`API_RATE_LIMIT`).

## 6. Security built in
- Every staff sign-in, CEO included, is confirmed by a one-time code to the person's own verified phone or e-mail (a password or Google sign-in is followed by a code); "remember this device" for 30 days, cleared by *Sign out on all devices*; an authenticator app remains optional; staff passwords 10+ characters with letters and numbers; lock-out after 5 wrong passwords or codes; codes expire in 10 minutes, 5 tries each, 1-minute resend wait; no "account fishing" (same answer for unknown accounts).
- Sessions in secure, http-only, same-site cookies; automatic sign-out after inactivity (15 min staff, 30 min customers); sign out on all devices.
- CSRF protection on every change, requests from other websites refused; strict Content-Security-Policy (scripts only from this site), HSTS, no framing, no MIME sniffing; rate limits on sign-in and on the whole API.
- Permissions checked on the **server** for every request; loan officers see only their own borrowers; cashiers find borrowers by account/phone only; ID numbers masked for roles that don't need them; CEO-only rights (staff, settings, HR, audit, export).
- Two-person checks: a loan cannot be approved by the person who created it; a payment reversal needs a second person; an expense is voided by someone other than the person who recorded it; nobody decides their own leave; payroll is prepared by payroll staff and approved only by the CEO.
- Who sees what in the new modules: salaries and payroll only with *payroll.manage* (granted only by the CEO); profit & loss only with *finance.view*; a cashier sees only the expenses they recorded; loan officers see only their own prospects and their own field visits; every employee sees only their own payslips and leave.
- Expenses, approved payroll, top-up settlements and field visits cannot be changed or deleted (database triggers).
- Uploaded files are checked by content (JPG/PNG/WEBP/PDF), stored outside the website folder with random names, and only shown to people allowed to see them.
- Audit log and sign-in log cannot be changed or deleted (database triggers) and the audit log is **hash-chained**, so any tampering shows up in the integrity check; payments, loans and borrowers cannot be deleted.
- Authenticator secrets are encrypted with `SECRET_KEY`; passwords are stored with bcrypt.

**Your part**: HTTPS only, a strong `SECRET_KEY`, daily backups, server updates (`sudo apt upgrade`), SSH keys instead of passwords on a VPS, and an independent security test before large volumes.

## 7. Legal (Tanzania)
- Bank of Tanzania licence for Tier 2 microfinance (Microfinance Act 2018 and Regulations).
- Register with the **Personal Data Protection Commission** (PDPC). Hosting outside Tanzania needs PDPC permission for cross-border transfer; a server in a Tanzanian data centre avoids this.
- Keep the signed consent for every customer and employee (the forms record it).

## 8. Checking the program
`npm test` runs the automated checks against a throw-away database (`npm run test:libsql` runs them on the Turso engine, `npm run test:all` runs both): customer sign-up and automatic account; documents checked by content; one account per NIDA/phone; code and password limits; staff pending until onboarding and approval; one-time code is the whole sign-in; password sign-in needs a code; remembered devices; CSRF and other-website requests refused; officer/cashier visibility; approval needs verified documents; pay-out schedule and balances; mobile money reference required and not reused; two-person reversals; untouchable records; audit chain; admin-created accounts; sign out on all devices; and, for the business modules, top-ups (old loan cleared, future interest waived, correct cash to borrower), CRM visibility and promises, GPS visits, expenses and two-person voids, payroll figures (PAYE, NSSF, WCF), CEO-only approval and locked payslips, profit & loss figures, and leave rules.

## 9. Good to know
- **GPS needs HTTPS.** Phones only give the location to a website opened over `https://`. Staff must allow location for the site the first time. GPS is less precise indoors and can be faked with special apps, so check visits flagged as far from the saved home.
- **Profit & loss is on a cash basis**: interest, penalties and fees count when they are received. Principal repaid is not income. A written-off loan's unpaid principal counts as a loss on the day it is written off.
- **Payroll rates** are from the 2025/26 TRA tables; confirm them with your accountant and change them in Settings when TRA announces new rates.

## 10. Not included yet
Automatic NIDA/TRA/BRELA look-ups (these need agreements with those bodies), direct mobile money callbacks from a specific provider (needs an aggregator contract; until then, a connector can post repayments to the API), sending bulk SMS reminders, and filing PAYE/NSSF returns online (the payroll screen gives the totals to file). They can be added to this program.
