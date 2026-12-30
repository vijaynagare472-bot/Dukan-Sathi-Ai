FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY prisma ./prisma
COPY src ./src
RUN NODE_OPTIONS="--max-old-space-size=700" npx prisma generate && NODE_OPTIONS="--max-old-space-size=700" npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl && addgroup -S dukan && adduser -S dukan -G dukan
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --no-save --no-package-lock prisma@6.19.3 && npm cache clean --force
COPY prisma ./prisma
COPY --from=builder /app/dist ./dist
RUN NODE_OPTIONS="--max-old-space-size=512" npx prisma generate
USER dukan
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
