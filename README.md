# Coach Hasan app

React + TypeScript PWA, Netlify Functions API, Netlify Database (Postgres).

## Run locally
    npm install
    npm test            # API tests on an in-memory Postgres (PGlite)
    npm run build
    node tests/e2e-server.mjs   # serves dist + API with sample invites on :8899 (good-en, good-ar, old)

## Hot reload while editing
    npm run dev:local   # open http://localhost:5173
The page updates as soon as you save a file in `src/`. The local test API (sample data, same accounts and links as above) restarts when you edit `server/`. Data resets on every API restart.

## Deploy (Netlify)
1. Push this folder to a GitHub repo and import it in Netlify (build `npm run build`, publish `dist`).
2. Netlify Database: `npx netlify database init` once; the migration in `netlify/database/migrations` is applied on deploy.
3. Create the coach account once: `COACH_USERNAME=... COACH_PASSWORD=... DATABASE_URL=<connection string from the Netlify database dashboard> node scripts/seed-coach.mjs`
4. In Netlify > Site settings > Environment variables add `VITE_COACH_WHATSAPP` (digits only, with country code) for the "Message coach Hasan on WhatsApp" button on the expired-link screen.

## Slices
1. Auth: login, coach login, setup link, reset link, expired link  <- done
