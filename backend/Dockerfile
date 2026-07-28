# ── Build ─────────────────────────────────────────────────────────
FROM node:22-alpine AS build

WORKDIR /app

# Avval faqat manifest — kod o'zgarganda npm ci qayta ishlamasin.
COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# devDependencies'ni tashlaymiz — ular runtime'da kerak emas.
RUN npm prune --omit=dev

# ── Runtime ───────────────────────────────────────────────────────
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# root'dan ishlamaymiz.
RUN addgroup -S app && adduser -S app -G app

COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json ./
COPY --chown=app:app migrations ./migrations

USER app
EXPOSE 3000

# Konteyner sog'ligini Docker o'zi kuzatadi.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
