FROM node:22-bookworm-slim
WORKDIR /app
COPY server/.npmrc server/package.json server/package-lock.json ./server/
RUN npm ci --prefix server --omit=dev
COPY client/package.json client/package-lock.json ./client/
RUN npm ci --prefix client
COPY . .
RUN npm run build --prefix client
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/src/index.js"]
