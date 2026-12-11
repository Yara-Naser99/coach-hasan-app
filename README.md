# Coach Hasan app

React + TypeScript PWA, Netlify Functions API, Postgres on Neon (via DATABASE_URL).

## Run locally
    npm install
    npm test            # API tests on an in-memory Postgres (PGlite)
    npm run build
    node tests/e2e-server.mjs   # serves dist + API with sample invites on :8899 (good-en, good-ar, old)

## Hot reload while editing
    npm run dev:local   # open http://localhost:5173
The page updates as soon as you save a file in `src/`. The local test API (sample data, same accounts and links as above) restarts when you edit `server/`. Data resets on every API restart.

## Deploy (Netlify + Neon)
1. Create a free Postgres project at neon.tech and copy its connection string (starts with `postgresql://`).
2. Push this folder to GitHub and import it in Netlify (build `npm run build`, publish `dist`).
3. In Netlify > Project configuration > Environment variables add `DATABASE_URL` (the Neon connection string) and `VITE_COACH_WHATSAPP` (digits only, with country code).
4. Create the tables once, from your computer: `DATABASE_URL='<connection string>' npm run migrate` (run it again after pulling new migrations).
5. Create the coach account once: `COACH_USERNAME=... COACH_PASSWORD=... DATABASE_URL='<connection string>' npm run seed:coach`
6. Deploy, then open `/coach/login`.

## Slices
1. Auth: login, coach login, setup link, reset link, expired link  <- done
