FROM node:22-bookworm-slim
WORKDIR /app
COPY server/package.json server/package-lock.json* ./server/
RUN npm install --prefix server --omit=dev
COPY client/package.json client/package-lock.json* ./client/
RUN npm install --prefix client
COPY . .
RUN npm run build --prefix client
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/src/index.js"]
