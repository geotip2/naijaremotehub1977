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
js/withdrawals.js       Withdrawal status tracker for members; admin approve / reject with reference or reason
js/referrals.js         Referral dashboard: share buttons, Level 1 / Level 2 network, earnings per person and month
js/progress.js          Course progress, completion rewards and certificates
js/audit.js             Admin audit log (who did what, with search and CSV export)
js/support.js           Support tickets: member form and replies, admin inbox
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

## New data and Firestore rules

These features add fields and collections. If your rules are strict, allow them:

- `audit_logs`: admins may read and create; nobody may update or delete.
- `support_tickets`: a member may create a ticket with their own `uid` and read, update their own tickets; admins may read and update all.
- `users`: members must be able to update their own `courseProgress` and `courseRewarded` maps and `points_balance` (course rewards are paid by the browser, like the other points features, so they are not tamper-proof; move them to a Cloud Function if abuse becomes a concern).
- `testimonials`: documents are named by the member's uid. A member may create or update their own (status must be `pending`), any signed-in user may read documents whose `status` is `approved`, admins may read, update and delete all.
- `users`: members also update their own `phone`, `location`, `bio`, `profileUpdatedAt`, `dailyStreak` and `bestStreak`.
- `materials`: new optional field `completion_points`.
- `withdrawals`: optional `payoutReference` and `rejectionReason`.

Example for the two new collections (adjust the admin check if you use a custom claim):

```
function isAdmin() { return request.auth != null && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.is_admin == true; }
match /audit_logs/{id} { allow read, create: if isAdmin(); allow update, delete: if false; }
match /support_tickets/{id} {
  allow create: if request.auth != null && request.resource.data.uid == request.auth.uid;
  allow read, update: if request.auth != null && (resource.data.uid == request.auth.uid || isAdmin());
}
```

## Deploy

1. Install Node.js 20+ and the Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
2. In the project folder run `firebase use naijaremotehub-6f584`.
3. Publish the website: `firebase deploy --only hosting`.

The `functions` block and `/api/*` rewrites in `firebase.json` point to the Firebase backend that is already running in the project. This repository does not contain a `functions/` folder, so deploy the website with `--only hosting` and leave the backend and Firestore rules to the place you manage them from.

## Never commit secrets

Do not commit service-account JSON files, `.env` files or the Paystack **secret** key. The Firebase web API key and the Paystack **public** key in `js/core.js` are public identifiers by design. Restrict the Firebase API key to your website domains in Google Cloud Console.
