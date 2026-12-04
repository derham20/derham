# Production image: build the SPA, serve it with nginx.
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
# Slow or flaky networks: wait longer and retry more before failing the build.
RUN pnpm install --frozen-lockfile --fetch-timeout 300000 --fetch-retries 5 --network-concurrency 8
COPY . .
# Vite inlines VITE_* at build time.
ARG VITE_API_BASE_URL=http://localhost:8000
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN pnpm exec vite build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 3000
