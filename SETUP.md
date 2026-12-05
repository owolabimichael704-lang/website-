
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
2. For a new project, run the complete `supabase/schema.sql` file. For an existing project, run the required migration(s): `supabase/migrations_marketplace_features.sql` for marketplace fields and `supabase/migrations_video_uploads.sql` to enable video uploads.
3. Confirm it completes successfully. The current schema supports available, reserved, and sold listings, buyer requests and reports, public view-count increments, price history, per-listing reviews, and editable marketplace figures.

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

Publish the complete folder to a static host such as Netlify, Cloudflare Pages, or GitHub Pages. Add the deployed site URL to the Supabase redirect URL allowlist. Keep `index.html`, `market.html`, `admin.html`, `manifest.webmanifest`, `service-worker.js`, `touchline-icon.svg`, scripts, styles, account images, and `supabase-config.js` together. Install prompts and service workers require HTTPS or localhost. Do not publish `supabase/schema.sql` as a public page; it is okay to keep the SQL file in your source repository.

## Managing listings

Open `admin.html` and sign in. Add/edit listing details, included items, seller information, previous price, buyer reviews, view count, availability, and media. Select up to three photos/videos in the order they should appear. Photos may be JPG, PNG, or WebP up to 8 MB; videos may be MP4, WebM, or MOV up to 50 MB. Mark a listing **Sold** to place it in the sold archive. Use **Marketplace stats** to enter verified deal and buyer-rating totals; blank values remain unpublished, and review examples are explicitly marked until replaced with real feedback. Use the inbox panels to review squad requests and reports.

Visitors see database-backed listings and listing changes without refreshing once Realtime is enabled. If Supabase is not configured, the site continues to show its clearly labeled sample listings.
