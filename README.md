# Ikur.iq

Private messenger disguised as a calculator (beta). Installable web app (PWA).

- Looks and works like a normal calculator. Type your secret code and press `=` to open the messenger.
- End-to-end encryption (ECDH P-256 + AES-256-GCM, Web Crypto). The server stores only ciphertext; photos and voice notes are encrypted with a per-file key.
- Text, photos (re-encoded, location data stripped), voice notes, voice and video calls (WebRTC, peer-to-peer).
- Read receipts, typing indicator, online status, disappearing messages, key fingerprint verification.
- Auto-locks back to the calculator when the app is left or after 90 seconds idle.

## Setup
1. Supabase: run `supabase/schema.sql` in the SQL Editor. In Authentication → Sign In / Providers → Email, turn **off** "Confirm email".
2. `npm install && npm run build` — output in `dist/`, published to the `gh-pages` branch.

Config lives in `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` — the publishable key, safe in the client).
Optional TURN server for calls across strict networks: `VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_PASS`.
