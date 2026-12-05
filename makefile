.PHONY: up down reset migrate logs test check-frontend dev-addin check-addin addin-certs seed-law data-export data-import mail-test share deploy

FILE ?= derham-data.tar
DEPLOY ?= deploy@169.58.210.89

up: ## Build and start everything (client, server, postgres, redis), with the database brought up to date
	@test -f .env || cp .env.example .env
	docker compose up --build -d
	@# New code can need new columns: an existing database gets every migration (each is safe to re-run).
	@$(MAKE) --no-print-directory migrate
	@echo ""
	@echo "  App:  http://localhost:3001"
	@echo "  API:  http://localhost:8000/docs"
	@echo "  Files (RustFS console): http://localhost:9001"

down: ## Stop everything (keeps the database)
	docker compose down

reset: ## Wipe the database and start fresh (needed after a schema change)
	docker compose down -v
	$(MAKE) up

migrate: ## After a pull with a schema change: bring the database up to date and keep its data (safe to rerun)
	docker compose up -d --wait postgres
	@for m in apps/server/sql/migrations/*.sql; do \
		echo "Applying $$(basename $$m)"; \
		docker compose exec -T postgres psql -U derham -d derham -q -v ON_ERROR_STOP=1 < $$m || exit 1; \
	done

logs: ## Follow the server logs
	docker compose logs -f server

seed-law: ## Load the Algerian law corpus + seed policies, embed new articles (cached: never paid twice)
	docker compose up -d postgres
	cd apps/server && PYTHONPATH=src uv run python -m app.modules.legal.seed

data-export: ## Save the database (law corpus + embeddings, policies, accounts, contracts, chats) and uploaded files to derham-data.tar
	bash scripts/data.sh export $(FILE)

data-import: ## Load a data-export on this machine (replaces its database): make data-import FILE=derham-data.tar
	@test -f .env || cp .env.example .env
	YES=$(YES) bash scripts/data.sh import $(FILE)

test: ## Backend tests (needs postgres, redis and rustfs)
	docker compose up -d postgres redis rustfs
	cd apps/server && uv run pytest -q

check-frontend: ## Install, type-check and build the client
	cd apps/client && pnpm install --frozen-lockfile && pnpm exec tsc --noEmit && pnpm exec vite build

dev-addin: ## Start the Word Add-in HTTPS dev server (https://localhost:3002)
	cd apps/word-addin && pnpm dev

check-addin: ## Install, type-check and build the Word Add-in
	cd apps/word-addin && pnpm install --frozen-lockfile && pnpm build

addin-certs: ## Install trusted local HTTPS certificates for Microsoft Word (macOS/Windows)
	cd apps/word-addin && pnpm certs

deploy: ## Ship what's pushed to the server (docs/DEPLOY.md): pull, migrate, rebuild. Lends it your GitHub CLI login for the pull, never stored there
	@command -v gh >/dev/null || (echo "Install the GitHub CLI and run: gh auth login" && exit 1)
	gh auth token | ssh $(DEPLOY) 'cd ~/derham && bash scripts/server-update.sh'

share: ## Let someone elsewhere try the app: a public ngrok link to it (API on :8000 must be up). Ctrl+C stops it
	@command -v ngrok >/dev/null || (echo "Install ngrok, then run once: ngrok config add-authtoken <your token>" && exit 1)
	cd apps/client && VITE_API_BASE_URL=/api pnpm exec vite build --outDir dist-share
	cd apps/client || exit 1; ./node_modules/.bin/vite preview --outDir dist-share --port 4173 --strictPort & PREVIEW=$$!; \
		trap "kill $$PREVIEW 2>/dev/null" EXIT INT TERM; ngrok http 4173

mail-test: ## Send one test email with the SMTP settings in .env: make mail-test TO=you@example.com
	@test -n "$(TO)" || (echo "Usage: make mail-test TO=you@example.com" && exit 1)
	cd apps/server && PYTHONPATH=src uv run python -m app.core.mail $(TO)
