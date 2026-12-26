FROM docker.io/library/node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY config.json ./
COPY src ./src
CMD ["node", "src/index.js"]
