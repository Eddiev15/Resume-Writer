# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/playwright:v1.61.1-jammy AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM mcr.microsoft.com/playwright:v1.61.1-jammy AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM mcr.microsoft.com/playwright:v1.61.1-jammy AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATA_DIR=/app/data
ENV APPLICATIONS_DIR=/app/applications

# Metric-compatible fonts for Word/Windows resume stacks (Calibri→Carlito, Arial→Liberation).
USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    fonts-crosextra-carlito \
    fonts-liberation \
    fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

# Writable dirs for Free-tier ephemeral storage + seeded library data
RUN mkdir -p /app/applications/generate-runs /app/data/uploads /app/data/context /app/data/layout \
  && chown -R pwuser:pwuser /app/applications /app/data

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/data ./data
COPY --from=builder /app/templates ./templates
COPY --from=builder /app/next.config.ts ./next.config.ts

RUN chown -R pwuser:pwuser /app/data

USER pwuser
EXPOSE 3000

# Render sets PORT; bind all interfaces for the health check.
CMD ["sh", "-c", "mkdir -p \"${APPLICATIONS_DIR:-/app/applications}\" \"${APPLICATIONS_DIR:-/app/applications}/generate-runs\" \"${DATA_DIR:-/app/data}/uploads\" \"${DATA_DIR:-/app/data}/context\" \"${DATA_DIR:-/app/data}/layout\" && exec npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
