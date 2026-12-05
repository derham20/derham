# Deploying Derham

One server (`deploy@169.58.210.89`), the whole stack in Docker, reached only through an ngrok tunnel. There is no
domain or certificate to manage, and no port is opened on the server.

```
Browser ──https──▶ ngrok ──▶ ngrok container ──▶ client (nginx: the app, and /api → server)
                                                   │
                  internal Docker network only: server :8000, postgres, redis, rustfs
```

Why ngrok and not a Cloudflare quick tunnel: quick tunnels hold back Server-Sent Events until they end. The chat's
streamed answers and the analysis progress use SSE, so they would freeze, and long answers would hit Cloudflare's
100 s cutoff. ngrok passes SSE and WebSockets through. Its free plan shows visitors a "Visit Site" page once, and
allows one tunnel per account: don't run `make share` while the server's tunnel is up.

## How it's put together

- `docker-compose.prod.yaml` sits on top of `docker-compose.yaml`. It publishes no ports, restarts every service on
  failure or reboot, and adds the `ngrok` service. The server's `.env` sets
  `COMPOSE_FILE=docker-compose.yaml:docker-compose.prod.yaml`, so every `docker compose` command uses it.
- The app is built with `VITE_API_BASE_URL=/api`. nginx (`apps/client/nginx.conf`) forwards `/api/` to the API,
  including streams and WebSockets, with nothing buffered and 20 MB uploads allowed.
- The server's `.env` (mode 600, never in git) holds the API keys and these production values:
  `VITE_API_BASE_URL=/api`, `COOKIE_SECURE=true`, `APP_URL` and `CORS_ORIGINS` set to the ngrok address (live
  editing refuses other origins), `NGROK_AUTHTOKEN`, `NGROK_DOMAIN`, and `TRUSTED_PROXY_HOPS=2` (ngrok and nginx
  both append to X-Forwarded-For: without it, every visitor would share one rate-limit budget, that of the proxy).

## CI/CD

```
feat/*  ──push / PR──▶  staging  ──every passing push is deployed──▶  server
                           │
                           └──PR once it's good──▶  main (clean code, never deployed directly)
```

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main` and `staging`:

- **server**: ruff, pyright, and building the image
- **tests**: the backend tests against real Postgres (pgvector), Redis and RustFS service containers
- **client**: tsc and the production build
- **deploy** (pushes to `staging` only, after the three above pass): SSHes in with the `DEPLOY_SSH_KEY` secret and
  runs `scripts/server-update.sh` with this run's short-lived `GITHUB_TOKEN` for the pull. It then waits for
  `/api/health` to answer through the tunnel. Deploys queue one after another and are never cancelled halfway.

On the server, that key can do one thing only. Its line in `~deploy/.ssh/authorized_keys` is
`restrict,command="cd ~/derham && bash scripts/server-update.sh"`: no shell, no forwarding. Repository secrets:
`DEPLOY_SSH_KEY` (the private key) and `DEPLOY_KNOWN_HOSTS` (the server's host key, so Actions refuses an
impostor). An optional `DEPLOY_TARGET` variable points it at another server.

To rotate the key: delete the `github-actions-deploy@derham` line on the server, run
`ssh-keygen -t ed25519 -N "" -C github-actions-deploy@derham -f key`, add `key.pub` with the same prefix, then
`gh secret set DEPLOY_SSH_KEY < key`.

## Updating by hand

The server follows `staging`. To deploy without going through CI, push to `staging`, then on your laptop:

```bash
make deploy
```

This SSHes in and runs `scripts/server-update.sh`: `git pull`, every migration (each is safe to re-run), then
`docker compose up -d --build`. The repo is private, so your GitHub CLI login (`gh auth token`) is passed for the
pull over SSH. It is never stored on the server. Use `DEPLOY=user@host make deploy` for another server.

## Moving the data (first deploy, or a fresh copy)

```bash
make data-export                                   # here: derham-data.tar (database + uploaded files)
scp derham-data.tar deploy@169.58.210.89:derham/
ssh deploy@169.58.210.89 'cd derham && YES=1 bash scripts/data.sh import derham-data.tar'
```

The import replaces the server's database, then applies the migrations and starts everything. The law corpus comes
with its embeddings, so nothing is paid for again.

## Checking on it

```bash
ssh deploy@169.58.210.89 'cd derham && docker compose ps'
ssh deploy@169.58.210.89 'cd derham && docker compose logs -f server'   # or client, ngrok
```
