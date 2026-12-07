FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080

# No npm dependencies: only the app files are copied.
COPY server.js build.json ./
COPY public ./public

EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8080/health > /dev/null || exit 1

CMD ["node", "server.js"]
