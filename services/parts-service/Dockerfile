FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js quote-schema.mjs quote-rules.mjs inventory.mjs ./
USER node
CMD ["node", "server.js"]
