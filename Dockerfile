FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production STATE_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js komodo.js ./
COPY public ./public
COPY assets ./assets
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
