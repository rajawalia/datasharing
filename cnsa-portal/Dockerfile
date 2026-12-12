FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV PORT=8080 DB_PATH=/data/cnsa.db NODE_ENV=production
VOLUME /data
EXPOSE 8080
# SEED_DEMO=1 loads the synthetic demo sites once, on first start.
CMD ["sh", "-c", "[ \"$SEED_DEMO\" = \"1\" ] && node src/seed.js; exec node src/server.js"]
