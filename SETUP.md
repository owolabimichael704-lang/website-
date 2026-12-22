
# Touchline Market: live listings setup

The storefront works in demo mode until Supabase is configured. Supabase stores listings and uploaded images, enforces admin-only changes with database policies, and sends listing changes to visitors in real time.

## 1. Create the Supabase project

1. Create a project at [supabase.com](https://supabase.com/).
2. Open **Project Settings > API** and copy the Project URL and the publishable key (or legacy `anon` key).
3. Open `supabase-config.js` and put those values in `url` and `publishableKey`.
4. Never use or paste the `service_role` key in this website. It bypasses security policies.

The URL and publishable/anon key are intended for browser use. Database row-level security is what restricts edits.

## 2. Create the database and media storage

1. In the Supabase dashboard, open **SQL Editor**.
2. For a new project, run the complete `supabase/schema.sql` file. For an existing project, run the required migration(s): `supabase/migrations_marketplace_features.sql` for marketplace fields and `supabase/migrations_video_uploads.sql` to enable video uploads. Then follow the seller submission migration instructions below.
3. Confirm it completes successfully. The base schema supports available, reserved, and sold listings, buyer requests and reports, public view-count increments, price history, legacy review data, and editable marketplace figures. New buyer reviews are managed separately after the submissions/reviews migration is applied.

## 3. Create your administrator login

1. In Supabase, open **Authentication > Users** and add a user with an email and password. Disable public signups in **Authentication > Providers > Email** if the option is available.
2. Copy that user's UUID from the Users list.
3. In **SQL Editor**, replace `YOUR_AUTH_USER_UUID` below and run:

```sql
insert into public.admin_users (user_id)
values ('YOUR_AUTH_USER_UUID');
```

Only users in `admin_users` can create or edit listings and upload/delete listing media. The admin page does not offer public account registration.

## 4. Run and publish

For local testing, open the project through a local web server (for example, VS Code Live Server); do not use `file://` for Supabase authentication. Add your local URL to **Authentication > URL Configuration > Redirect URLs**. Then open `admin.html`, sign in, and add a test listing. Confirm it appears on `market.html`, then edit its price or status to test live updates.

Deploy the complete folder to Vercel. The account submission form uses the Vercel serverless function in `api/submissions.js`, so a static-only host cannot provide the submission endpoint. Add the deployed site URL to the Supabase redirect URL allowlist. Keep the HTML pages, `api/`, `supabase-config.js`, scripts, styles, images, manifest, and service worker in the project. Install prompts and service workers require HTTPS or localhost. Do not publish SQL files as public pages; it is okay to keep them in the source repository.

To test the submission API locally, use `vercel dev` with the server-only environment variables set; a static Live Server can render the form but cannot execute `api/submissions.js`.

## Managing listings

Open `admin.html` and sign in. Add/edit listing details, included items, seller information, previous price, view count, availability, and media. Select up to three photos/videos in the order they should appear. Photos may be JPG, PNG, or WebP up to 8 MB; videos may be MP4, WebM, or MOV up to 50 MB. Mark a listing **Sold** to place it in the sold archive. Use **Marketplace stats** to enter verified deal and buyer-rating totals; blank values remain unpublished. Manage buyer reviews separately in the Reviews panel. Use the inbox panels to review squad requests and reports.

Visitors see database-backed listings and listing changes without refreshing once Realtime is enabled. If Supabase is not configured, the site continues to show its clearly labeled sample listings.

## Seller submissions, private media, and reviews

### 1. Apply the database migration

After running `supabase/schema.sql` and any required existing marketplace/video migrations, run `supabase/migrations_submissions_reviews.sql` in the Supabase SQL Editor. This creates:

- `account_submissions`, with private seller contact fields, `pending` moderation state, media paths, dates, and approval/rejection references.
- `submission_rate_limits` and the atomic `consume_submission_rate_limit` function. The API allows up to three submission starts per IP hash per hour.
- The private `submission-media` storage bucket. Only an authenticated Touchline admin can read/manage its objects; browser uploads use short-lived signed upload tokens issued server-side.
- `buyer_reviews`, where only visible reviews are public and only an authenticated admin can write.
- `marketplace_settings`, which holds the owner/seller WhatsApp routing choice and owner number.
- An approval function that atomically creates the normal Available listing and marks its submission approved.

The migration also allows a listing to have no squad rating, since the seller form makes that field optional. Existing listings and the admin's manual listing editor remain unchanged.

Do not add an anonymous table policy or public storage policy for `account_submissions`, `submission_rate_limits`, or `submission-media`. Pending contact details and media are not public. Approval copies media into the existing public `listing-images` bucket; only those approved listing URLs are displayed in the public market.

### 2. Configure Vercel server-only environment variables

In **Vercel > Project > Settings > Environment Variables**, set these for every environment where account submission should work:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | The same Supabase project URL used by `supabase-config.js`. |
| `SUPABASE_SERVICE_ROLE_KEY` | The Supabase `service_role` secret from **Project Settings > API**. Server-side only; never put it in `supabase-config.js`, HTML, or any `VITE_`/`NEXT_PUBLIC_` variable. |
| `SUBMISSION_RATE_LIMIT_SECRET` | A randomly generated secret of at least 32 characters used to hash IP addresses before rate-limit storage. |

Save the variables and redeploy. The current `supabase-config.js` URL and publishable/anon key are intentionally browser-visible; database and storage policies protect privileged operations. Never set the service-role key as a client/build variable or commit it to the repository. The Vercel API validates submitted text, platform, Nigerian WhatsApp format, image/video counts, declared MIME types, and file sizes; the private bucket also enforces its allowed MIME types and 50 MB per-object ceiling. The final upload metadata is checked server-side before a record changes from its private `uploading` state to `pending`.

The form has a honeypot and a server-side rate limit. Requests over the limit receive an error and must wait for the one-hour window to expire. Rate-limit data contains a keyed hash rather than a raw IP address.

### 3. Administer submissions and contact routing

Sign in to the existing `admin.html` with the same Supabase admin user. The existing `is_touchline_admin()` check is still required before any management panel is shown. In **Submissions**, review private seller details and signed media, then approve, edit-and-approve, reject with an optional reason, or delete. Approval creates an Available NGN listing and preserves the submission date as its listing date.

In **WhatsApp button**, choose **Seller's WhatsApp** or **Owner's WhatsApp**. Enter the owner number in international digits (for example, `234811...`). This is the single admin-controlled routing setting used for market and shortlist buttons.

In **Reviews**, add/edit a review with an optional 1–5 star rating, optional screenshot, and date. Hide/publish and delete actions are admin-only. Visitors can only read visible reviews at `reviews.html`; there is no public review submission form.

### 4. Install icon replacement

The manifest currently uses `touchline-icon.svg` as the 512 px and maskable placeholder and `touchline-icon-192.svg` as the 192 px placeholder. Replace those paths/content with your provided logo assets and update the matching entries in `manifest.webmanifest` if their names or formats differ.

The service worker caches only the static public app shell and styles/scripts/fonts. It never caches `admin.html`/`admin.js`, listing/API responses, or uploaded media. `vercel.json` also marks the admin HTML/JS and API responses `no-store` so browser HTTP caches do not retain them. Offline navigation falls back to `offline.html`; current listings and reviews require a connection.

## Manual test checklist

- **Submission form:** submit valid Mobile, PlayStation, Xbox, and PC examples; try local `0811...` and international `+234 811...` numbers; verify stored format starts `234`; test optional rating/description, image previews, image compression, video, upload progress, and success message.
- **Validation and spam:** try no image, 9 images, unsupported file extensions/MIME, image over 5 MB after compression, video over 50 MB, malformed email/phone, missing ownership confirmation, and double-click submit. Verify clear errors, no duplicate record, and the fourth request from the same IP in an hour is rate limited.
- **Privacy:** query `account_submissions` and `submission-media` while signed out; confirm anonymous access is denied and pending submissions do not appear in `market.html` or public APIs. Confirm email and WhatsApp appear only after admin sign-in.
- **Admin approval:** sign in with the existing admin; verify newest pending submissions, counts, filters, seller contact, image gallery, and video. Approve one directly and another with edits; verify both become Available listings with NGN price, uploaded media, and the configured WhatsApp route.
- **Reject/delete:** reject with and without a reason, verify status/filter/counts; delete a submission and confirm private media cleanup. Confirm unauthenticated users cannot access moderation.
- **Reviews:** add, edit, hide, publish, and delete reviews with/without optional rating and screenshot. Verify only visible reviews appear on `reviews.html` and no review form is present publicly. Verify listing details/cards no longer show buyer review content.
- **WhatsApp routing:** switch between seller and owner routing and check the card, detail, and saved-list buttons use the selected number.
- **PWA install:** visit over HTTPS, install from a supported browser prompt or browser menu, verify standalone mode hides the desktop menu, shows the five-tab bottom bar, highlights the active tab, respects the bottom safe area, and keeps content clear of the bar.
- **Offline:** load the app shell once, disconnect, open public pages and confirm the friendly offline state/current listings are not served from cache. Try `admin.html` and confirm no cached admin page or private/listing/upload data is shown.
