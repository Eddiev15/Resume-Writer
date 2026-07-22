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
ENV APPLICATIONS_DIR=/tmp/applications

RUN mkdir -p /tmp/applications && chown -R pwuser:pwuser /tmp/applications

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/data ./data
COPY --from=builder /app/templates ./templates
RUN mkdir -p /app/data/uploads /app/data/context /app/data/layout && chown -R pwuser:pwuser /app/data
COPY --from=builder /app/next.config.ts ./next.config.ts

USER pwuser
EXPOSE 3000
CMD ["sh", "-c", "npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
