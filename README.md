# Portfolio

Personal desk portfolio for [imaad6.vercel.app](https://imaad6.vercel.app).

## Badges

Credly and Accredible badges are **prefetched into the repo** so the page does not wait on live API calls.

- Manifest + images live under `assets/badges/`
- The page loads `/assets/badges/manifest.json` once on boot
- GitHub Action `.github/workflows/sync-badges.yml` refreshes them every 8 hours (and on manual dispatch) via `scripts/fetch-badges.js`

## Local server

```bash
npm start
```
