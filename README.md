# Reclaim v2

A responsive lost-and-found web app built with HTML, CSS, vanilla JavaScript and Supabase. No Node.js or build step is needed to run the front end.

## What is included

- Sign up, sign in, sign out and password reset via Supabase Auth
- Public browsing of open lost/found reports
- Authenticated report creation and owner-only report management
- Optional image upload to Supabase Storage (JPG, PNG, WebP, max 4 MB)
- Private claim submission and report-owner claim review
- Basic possible-match suggestions
- Profile display name
- Search, category and lost/found filters
- Responsive desktop/mobile layout and safety guidance
- PostgreSQL schema and Row Level Security policies in `supabase-schema.sql`

## 1. Create your Supabase project

1. Go to https://supabase.com/ and create an account/project.
2. Choose a strong database password. Do not share it.
3. Open the project dashboard.
4. Find **Project Settings → API** (or the project's API keys page).
5. Copy the **Project URL** and the **publishable key**. If your dashboard only shows the older `anon` public key, that can be used too.
6. Never use or expose the `service_role` / secret key in browser code.

## 2. Create the database and security rules

1. In Supabase, open **SQL Editor**.
2. Choose **New query**.
3. Open `supabase-schema.sql` from this folder, copy all its contents and paste into the SQL editor.
4. Click **Run**.
5. Confirm that `profiles`, `reports` and `claims` tables exist under **Table Editor** and the `report-images` bucket exists under **Storage**.

The SQL enables Row Level Security. Read the policies before publishing. Public visitors can read open reports and report images. Only signed-in users can create reports. Users can edit their own reports. Claims are readable only by the claimant and the report owner.

## 3. Connect the website

Open `config.js` and replace the two placeholders:

```js
window.RECLAIM_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "YOUR-PUBLISHABLE-OR-ANON-KEY"
};
```

These browser keys are designed to be public. Database security comes from Row Level Security, not hiding this key. Never paste a `service_role` key here.

## 4. Configure email authentication

1. In Supabase, open **Authentication → URL Configuration**.
2. For local testing, add the local address you use to open the site to allowed redirect URLs if Supabase asks for it.
3. Review **Authentication → Providers → Email**. Keep email verification enabled for real use.
4. For a deployed site, set the Site URL to the deployed domain and add that domain to the allowed redirect URLs.
5. Configure a proper SMTP provider before expecting reliable verification/reset emails at scale. Supabase's default email service is intended for limited testing.

## 5. Run locally

You can double-click `index.html` to preview the layout. For auth redirects and browser security consistency, a simple local static server is better. If you have VS Code, install the Live Server extension and choose **Open with Live Server**. No Node.js is needed.

## 6. Test in this order

- Create a test account using an email inbox you can access.
- Verify the email if verification is enabled, then sign in.
- Browse reports while signed in and while signed out.
- Create a lost report with no image.
- Create a found report with a small JPG/PNG/WebP image.
- Open the found report from a second test account and submit a claim.
- Sign back into the report owner's account and approve/decline the claim.
- Confirm account A cannot edit account B's report.
- Mark your own report resolved.
- Test search, category filters, mobile layout, sign out and password recovery.

Use test data only until all policies and flows have been checked.

## Important limitations before a public launch

This is a strong project foundation, not a fully moderated production service. Before opening it to a real campus community, add:
- A moderator/admin workflow to review spam, scams and inappropriate reports.
- A report/claim rate limit and abuse-reporting feature.
- A secure handover process agreed with campus management.
- Clear retention/deletion rules and a privacy notice.
- More thorough ownership verification and claim dispute handling.
- Automated tests and checks for the exact RLS behaviour.
- A production SMTP provider and deployed HTTPS domain.

The matching feature is a simple similarity suggestion, not AI and not proof that two reports concern the same object. Never treat a match or claim as verified ownership.

## File map

- `index.html`: page structure and dialogs
- `styles.css`: visual design and responsive layout
- `config.js`: Supabase URL and public browser key
- `app.js`: authentication, database calls, rendering and interactions
- `supabase-schema.sql`: database tables, indexes, RLS policies and image storage rules
