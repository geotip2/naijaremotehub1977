# NaijaRemoteHub

Learn. Earn. Grow. A Nigerian remote-skills and referral platform: member dashboard, wallet, points, tasks, shop, blog and admin panel. Hosted on Firebase Hosting, using Firebase Authentication, Cloud Firestore and Paystack Inline.

## Project structure

```
index.html              Page markup (home, member area, admin, blog, pages)
css/styles.css          Styles for the main app
css/pages.css           Styles for the legal / contact pages
js/core.js              Firebase + Paystack config, shared state, helpers, navigation
js/auth.js              Signup, login, password reset, home stats, leaderboard
js/dashboard.js         Member dashboard, daily bonus, certificate, unlocking materials
js/shop.js              Points shop (member and admin)
js/membership.js        Plans, membership payment, referral commissions
js/wallet.js            Wallet funding, points and naira transfers, withdrawals, payment review
js/tasks.js             Live listeners, notifications, points-to-task centre
js/admin.js             Admin panel: users, stats, points supply, mass transfers, content
js/content.js           Blog and site-page editors and public routes
js/receipts.js          Transaction history and printable receipts (Print / Save PDF, Share)
js/paylist.js           Compact payment lists: member payment history, admin payment requests with filters
js/withdrawals.js       Withdrawal status tracker for members; admin approve / reject with reference or reason
js/referrals.js         Referral dashboard: share buttons, Level 1 / Level 2 network, earnings per person and month
js/progress.js          Course progress, completion rewards and certificates
js/audit.js             Admin audit log (who did what, with search and CSV export)
js/support.js           Support tickets: member form and replies, admin inbox
js/bankaccounts.js      Saved bank accounts for withdrawals (up to 5, stored on the member's user document) and the Nigerian bank list
js/analytics.js         Admin analytics: members, revenue, commissions, withdrawals, charts, CSV export
js/pager.js             Shared paging (10 per page) and Read more toggles for tasks, shop and jobs
js/jobs.js              Job board: admin posts jobs, members search, save and apply
js/profile.js           Member profile, streaks, badges, membership benefits, member stories (testimonials)
js/boot.js              Start-up code. Must load last
js/site-config.js       Public contact details (edit this)
js/pages.js             Small script used by the legal / contact pages
terms.html, privacy.html, refund-policy.html, earnings-disclaimer.html, contact.html, 404.html
manifest.webmanifest, icons/    Installable web app and favicon
robots.txt, sitemap.xml         Search engine files
indexbackup             Old single-file copy of the site (kept for reference, not published)
firebase.json           Hosting, rewrites, cache and security headers
```

The scripts in `index.html` are plain (non-module) scripts and **must stay in the order listed above**; `boot.js` has to be last because it starts the app once every other file has loaded.

## Edit your contact details

Open `js/site-config.js`. `supportEmail` is set to `naijaremotehub@gmail.com`. You can also add a `whatsapp` number (digits only with country code, for example `2348012345678`). Whatever is filled in appears on the Contact page. Leave a value empty to hide it.

## Domain

The site's main address is `https://naijaremotehub.com.ng`. It is used in `robots.txt`, `sitemap.xml`, the share image and the `canonical` tag of every page. If the address ever changes, replace it in those places.

## Business rules in the app

- Membership plans, prices and level 1 / level 2 commissions are set by the admin in the Admin panel (Plans).
- Points exchange rate (naira per point) is set by the admin.
- Minimum withdrawal: ₦5,000. The amount leaves the wallet when requested and is returned if the request is rejected.
- Admin reviews withdrawals in Admin → Withdrawals. **Approve** asks the admin to confirm payment and can store a payment reference; **Reject** requires a reason and refunds the member once. The reference or reason is shown to the member. These are saved as `payoutReference` and `rejectionReason` on the withdrawal; if your Firestore rules only allow a fixed list of fields on `withdrawals`, add those two fields (the review still works without them, but the note is not saved).
- Receipts are built from the `transactions` and `payment_requests` records. New transfers and swaps save a record after they succeed, so they get receipts from now on; older transfers and swaps have none.
- Only one admin-controlled flag (`is_admin` on the user document) opens the admin panel in the browser, so your **Firestore security rules** must stop members from changing `is_admin`, `is_paid`, `balance` and `points_balance` on their own documents. Review them whenever you change features.

## Firestore rules (deployed by GitHub Actions)

`firestore.rules` is the single source of truth for the database rules, and `.github/workflows/deploy-firestore.yml` publishes it to project `naijaremotehub-6f584` whenever `firestore.rules`, `firestore.indexes.json` or `firebase.json` change on `main` (or when you press "Run workflow" in the Actions tab).

One-time setup:
1. Google Cloud Console → IAM → Service Accounts: create (or reuse) a service account in project `naijaremotehub-6f584` with the roles **Firebase Rules Admin** and **Cloud Datastore Index Admin** (or simply **Firebase Admin**), and create a JSON key.
2. GitHub → repository Settings → Secrets and variables → Actions → New repository secret named `FIREBASE_SERVICE_ACCOUNT`, paste the whole JSON file.
3. Make sure the *Cloud Firestore API* and *Firebase Rules API* are enabled in the project.

Notes about the rules:
- The app moves balances and points between members from the browser (transfers, referral commissions, points rewards), so any signed-in member can update user documents. The rules do stop anyone except an admin from changing `is_admin` / `isAdmin` / `admin` / `role`. To make money fields tamper-proof, move those operations into Cloud Functions and then tighten `users` update.
- Any signed-in member can read the `users` and `transactions` collections (needed by the leaderboard, referral network and commission checks). Move these to a function if you want them private.
- Collections covered: users, membership_plans, announcements, site_pages, blog_posts, settings, materials, tasks, shop_items, pointSupply, task_submissions, notifications, withdrawals, payment_requests, transactions, shop_purchases, material_unlocks, testimonials, jobs, support_tickets, audit_logs. Everything else is denied. If you add a feature that uses a new collection, add it here.

## Deploy

1. Install Node.js 20+ and the Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
2. In the project folder run `firebase use naijaremotehub-6f584`.
3. Publish the website: `firebase deploy --only hosting`.

The `functions` block and `/api/*` rewrites in `firebase.json` point to the Firebase backend that is already running in the project. This repository does not contain a `functions/` folder, so deploy the website with `--only hosting` and leave the backend and Firestore rules to the place you manage them from.

## Never commit secrets

Do not commit service-account JSON files, `.env` files or the Paystack **secret** key. The Firebase web API key and the Paystack **public** key in `js/core.js` are public identifiers by design. Restrict the Firebase API key to your website domains in Google Cloud Console.

## CPAGrip Earn Hub

- Offer wall: `js/cpagrip.js` (sandboxed iframe). Rewards are credited ONLY by the server function `cpagripPostback` (`cpagrip-functions/index.js`, URL `/api/cpagrip-postback`). Reversed / charged-back conversions take the points back (balance may go negative until earned back).
- Members convert survey points to wallet naira through `cpagripConvert` (`/api/cpagrip-convert`). Settings document `settings/cpagrip`: `enabled`, `pointsPerUsd` (default 7000), `nairaPerPoint` (default 0.1), `minConvertPoints` (default 1000).
- Conversions appear in the member's transaction history/receipts as "Survey rewards converted".
- Deploy: `.github/workflows/deploy-functions.yml` deploys `functions:cpagrip` whenever `cpagrip-functions/**` changes. One-time setup:
  1. `firebase functions:secrets:set CPAGRIP_POSTBACK_PASSWORD` (same password as in the CPAGrip postback URL).
  2. Give the service account in `FIREBASE_SERVICE_ACCOUNT` these roles: Cloud Functions Admin, Service Account User, Secret Manager Admin, Artifact Registry Writer, Cloud Build Editor.
  3. In CPAGrip, postback URL: `https://naijaremotehub.com.ng/api/cpagrip-postback?password=...&tracking_id={tracking_id}&payout={payout}&offer_id={offer_id}&transaction_id={...}&status=...`
- Rules workflow (`deploy-firestore.yml`) now deploys only rules/indexes; website hosting is deployed by `deploy-hosting.yml`.

### Free option (no card): Cloudflare Worker
Firebase Cloud Functions need the Blaze plan. On the free Spark plan use `cloudflare-worker/worker.js` instead (Cloudflare Workers free plan, 100,000 requests/day, no card). It does exactly the same as `cpagrip-functions` (postback, reversals, convert) through the Firestore REST API.
1. Cloudflare dashboard -> Workers & Pages -> Create -> Create Worker -> name it e.g. `naijaremotehub-earn` -> Deploy -> Edit code -> replace everything with `cloudflare-worker/worker.js` -> Deploy.
2. Worker -> Settings -> Variables and Secrets -> add two **Secrets**: `SERVICE_ACCOUNT` (the full JSON key, same one stored in the GitHub secret) and `CPAGRIP_POSTBACK_PASSWORD` (a long random password).
3. Admin -> Earn Hub: paste the worker address (`https://naijaremotehub-earn.<account>.workers.dev`) in "Earn Hub API address", Save, then copy the postback URL into CPAGrip and replace `YOUR_PASSWORD`.
The service account needs only the "Cloud Datastore User" role (Firebase Admin SDK accounts already have it).

#### Adding the Earn Hub to an existing Cloudflare Worker
Paste `cloudflare-worker/earnhub-snippet.js` at the bottom of the existing Worker and add `const earn = await handleEarnHub(request, env); if (earn) return earn;` at the top of its `fetch`. Only paths ending in `/cpagrip-postback` and `/cpagrip-convert` are handled; everything else is untouched. Add the secret `CPAGRIP_POSTBACK_PASSWORD`; the Firebase service account secret is found automatically. Leave "Earn Hub API address" empty in Admin so the site uses `/api/...` on its own domain.
