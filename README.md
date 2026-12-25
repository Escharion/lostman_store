# Guide Glow Collection

## Deploy to Vercel

Import this repository into Vercel. The configured build publishes the generated `public/` storefront, while Vercel deploys the functions in the root `api/` directory as server-side endpoints.

The Vercel build compiles Tailwind CSS into the `public/` deployment output; it does not depend on Tailwind's browser CDN. The two API functions remain at the project root and are deployed as Vercel Functions.

In the Vercel project settings, add these environment variables for every environment where the site will run:

- `CONTACT_PHONE` - customer-facing WhatsApp number, including country code.
- `ADMIN_PASSWORD` - a unique password of at least 12 characters. Set it in Vercel; do not commit it.
- `ADMIN_SESSION_SECRET` - at least 32 bytes of random data used to sign the HttpOnly admin session cookie. Generate a unique value, for example with `openssl rand -base64 32`.

Redeploy after changing environment variables. Admin login is verified by `/api/admin-auth`, which uses same-origin POST checks and a signed, eight-hour, HttpOnly, SameSite session cookie. The password and signing secret are never included in the storefront JavaScript. WhatsApp contact configuration is served at runtime by `/api/store-config`. `vercel.json` adds baseline browser security headers.

If admin sign-in reports a missing variable, confirm `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` are both added to the same Vercel project and the Production environment, then create a new Production deployment. The API reports a specific message if either variable is missing or too short; the minimum password length is 12 characters and the session secret minimum is 32 bytes.

## Current storage and production limitations

Products and order history remain in each visitor's browser local storage. They are not shared across visitors or devices, can be cleared by the browser, and are not protected server-side by the admin session. The admin screen is therefore a local convenience UI, not a protected backend management system. Do not store sensitive customer data or treat this implementation as a production order-management backend until a shared database and authenticated server-side product/order endpoints are added.

The admin endpoint also has no distributed login rate limiter. Configure a Vercel Firewall/rate-limit rule for `/api/admin-auth` before exposing password login to the public internet. The browser limit of 100 catalog entries and 1 MB per uploaded image applies only to this local-storage implementation.
