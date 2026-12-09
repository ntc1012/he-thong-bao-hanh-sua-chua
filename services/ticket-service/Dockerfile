FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js workflow.mjs quote-workflow.mjs ./
USER node
CMD ["node", "server.js"]
