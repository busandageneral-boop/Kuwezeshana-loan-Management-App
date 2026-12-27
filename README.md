# KUWEZESHANA – Microfinance management system
**Busanda General Company Limited** · one Node.js application with its own database:

- **Website (frontend)** – home page, loan calculator, loan types, contact, and three entry doors: **Customers**, **Staff**, **Administrator**.
- **Customer portal** (`/#/akaunti`) – open an account with an **SMS code, e-mail code or Google**, fill in the registration form, upload a NIDA photo and passport photo, and the loan account (**KUW-000001…**) opens **automatically** when every requirement is met. Then apply for a loan online and follow the balance, schedule and payments. Swahili first, English button.
- **Staff login portal** (`/staff`) – sign in with **one tap using the phone's or computer's fingerprint, face or screen PIN (passkey)** – free, nothing to install – or with a code, password or Google followed by a passkey or authenticator code. Trusted devices can be remembered for 30 days. New staff create an account and wait: the server refuses activation until **HR onboarding is complete and the CEO approves**. Forgot password by code.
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
2. Tap **Create a passkey on this device** and use your fingerprint, face or screen PIN. The **Admin portal** opens. From then on, tap **Sign in with fingerprint / face** – no code needed. Add a passkey on each phone or computer you use (*Admin portal → Fingerprint / face sign-in*). A device with no screen lock can use Google or Microsoft Authenticator (free) instead.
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
- **CEO lost the phone with the passkey / authenticator**: first use *Sign out on all devices* from another device if you can. On a Hostinger server run `npm run reset-ceo-mfa` in the app folder; on Vercel, run it on your computer with the Turso settings in `.env`. Then sign in with a code and create a new passkey. (Staff: the CEO resets them in *Staff & approvals*.)
- Monthly: read the **Sign-in log** and **Audit log**, deactivate unused staff, compare the cash book with **Reports**.

## 6. Security built in
- Two-step sign-in for all staff, CEO included: a passkey (fingerprint / face / screen PIN, which counts as both steps and cannot be phished) or a code plus an authenticator app; "remember this device" for 30 days, cleared by *Sign out on all devices*; staff passwords 10+ characters with letters and numbers; lock-out after 5 wrong passwords or codes; codes expire in 10 minutes, 5 tries each, 1-minute resend wait; no "account fishing" (same answer for unknown accounts).
- Sessions in secure, http-only, same-site cookies; automatic sign-out after inactivity (15 min staff, 30 min customers); sign out on all devices.
- CSRF protection on every change, requests from other websites refused; strict Content-Security-Policy (scripts only from this site), HSTS, no framing, no MIME sniffing; rate limits on sign-in and on the whole API.
- Permissions checked on the **server** for every request; loan officers see only their own borrowers; cashiers find borrowers by account/phone only; ID numbers masked for roles that don't need them; CEO-only rights (staff, settings, HR, audit, export).
- Two-person checks: a loan cannot be approved by the person who created it; a payment reversal needs a second person; an expense is voided by someone other than the person who recorded it; nobody decides their own leave; payroll is prepared by payroll staff and approved only by the CEO.
- Who sees what in the new modules: salaries and payroll only with *payroll.manage* (granted only by the CEO); profit & loss only with *finance.view*; a cashier sees only the expenses they recorded; loan officers see only their own prospects and their own field visits; every employee sees only their own payslips and leave.
- Expenses, approved payroll, top-up settlements and field visits cannot be changed or deleted (database triggers).
- Uploaded files are checked by content (JPG/PNG/WEBP/PDF), stored outside the website folder with random names, and only shown to people allowed to see them.
- Audit log and sign-in log cannot be changed or deleted (database triggers) and the audit log is **hash-chained**, so any tampering shows up in the integrity check; payments, loans and borrowers cannot be deleted.
- Authenticator secrets are encrypted with `SECRET_KEY`; passkeys store only a public key (the fingerprint never leaves the phone); passwords are stored with bcrypt.

**Your part**: HTTPS only, a strong `SECRET_KEY`, daily backups, server updates (`sudo apt upgrade`), SSH keys instead of passwords on a VPS, and an independent security test before large volumes.

## 7. Legal (Tanzania)
- Bank of Tanzania licence for Tier 2 microfinance (Microfinance Act 2018 and Regulations).
- Register with the **Personal Data Protection Commission** (PDPC). Hosting outside Tanzania needs PDPC permission for cross-border transfer; a server in a Tanzanian data centre avoids this.
- Keep the signed consent for every customer and employee (the forms record it).

## 8. Checking the program
`npm test` runs the automated checks against a throw-away database (`npm run test:libsql` runs them on the Turso engine, `npm run test:all` runs both): customer sign-up and automatic account; documents checked by content; one account per NIDA/phone; code and password limits; staff pending until onboarding and approval; authenticator required; passkey set-up, one-tap sign-in, single-use challenges, wrong-website and unknown passkeys refused, remembered devices; CSRF and other-website requests refused; officer/cashier visibility; approval needs verified documents; pay-out schedule and balances; mobile money reference required and not reused; two-person reversals; untouchable records; audit chain; admin-created accounts; sign out on all devices; and, for the business modules, top-ups (old loan cleared, future interest waived, correct cash to borrower), CRM visibility and promises, GPS visits, expenses and two-person voids, payroll figures (PAYE, NSSF, WCF), CEO-only approval and locked payslips, profit & loss figures, and leave rules.

## 9. Good to know
- **GPS needs HTTPS.** Phones only give the location to a website opened over `https://`. Staff must allow location for the site the first time. GPS is less precise indoors and can be faked with special apps, so check visits flagged as far from the saved home.
- **Profit & loss is on a cash basis**: interest, penalties and fees count when they are received. Principal repaid is not income. A written-off loan's unpaid principal counts as a loss on the day it is written off.
- **Payroll rates** are from the 2025/26 TRA tables; confirm them with your accountant and change them in Settings when TRA announces new rates.

## 10. Not included yet
Automatic NIDA/TRA/BRELA look-ups (these need agreements with those bodies), automatic mobile money callbacks (needs an aggregator contract), sending bulk SMS reminders, and filing PAYE/NSSF returns online (the payroll screen gives the totals to file). They can be added to this program.
