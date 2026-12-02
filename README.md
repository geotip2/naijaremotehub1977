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

Open `js/site-config.js` and fill in `supportEmail` and/or `whatsapp` (digits only with country code, for example `2348012345678`). Whatever you fill in appears on the Contact page. Leave a value empty to hide it.

## Domain

`robots.txt`, `sitemap.xml` and the share image in `index.html` use `https://naijaremotehub-6f584.web.app`. If you connect a custom domain, replace that address in those three places.

## Business rules in the app

- Membership plans, prices and level 1 / level 2 commissions are set by the admin in the Admin panel (Plans).
- Points exchange rate (naira per point) is set by the admin.
- Minimum withdrawal: ₦5,000. The amount leaves the wallet when requested and is returned if the request is rejected.
- Only one admin-controlled flag (`is_admin` on the user document) opens the admin panel in the browser, so your **Firestore security rules** must stop members from changing `is_admin`, `is_paid`, `balance` and `points_balance` on their own documents. Review them whenever you change features.

## Deploy

1. Install Node.js 20+ and the Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
2. In the project folder run `firebase use naijaremotehub-6f584`.
3. Publish the website: `firebase deploy --only hosting`.

The `functions` block and `/api/*` rewrites in `firebase.json` are left over from an earlier server-side design. This repository does not contain a `functions/` folder, so deploy with `--only hosting` (and `--only firestore` for rules, which live in your Firebase project).

## Never commit secrets

Do not commit service-account JSON files, `.env` files or the Paystack **secret** key. The Firebase web API key and the Paystack **public** key in `js/core.js` are public identifiers by design. Restrict the Firebase API key to your website domains in Google Cloud Console.
