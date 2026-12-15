# Holy Ghost Refining House International Church

## Run locally

Use Node.js 18 or newer. Set a private administrator password of at least 16 characters, then start the server:

```sh
ADMIN_PASSWORD="replace-with-a-private-long-password" npm start
```

Open `http://localhost:3000` for the public site and `/admin` for content management. The server binds to `0.0.0.0` by default; `PORT` and `HOST` can be set for deployment. Use HTTPS before exposing the site publicly.

The admin password is read from the environment, never stored in the content database. Admin sessions use an HttpOnly, SameSite cookie and expire after 12 hours. Content and uploads live under `DATA_DIR` (locally `data/`); back up this directory. Uploaded JPEG, PNG, WebP, and PDF files are stored without image recompression.

Seed records and the visible concept copy are illustrative drafts. Confirm church details and obtain permission for member stories and media before publishing them.

## Deploy on Render

The included `render.yaml` configures a Node web service, a persistent 1 GB disk for CMS content and uploads, and `/health` as the deployment health check. In Render, create a new Blueprint from this repository and enter a unique `ADMIN_PASSWORD` (at least 16 characters) when prompted. Keep the Render disk attached: without persistent storage, CMS data and uploaded media would be lost on redeploy. Render may charge for the web service and persistent disk.

The health endpoint lets Render reject a deployment that does not start correctly. A failed deployment should not replace the current healthy deployment; check Render's deployment events/logs if the check fails.
