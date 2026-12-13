FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV NODE_ENV=production DB_PATH=/data/quoteround.db PORT=3000
VOLUME /data
EXPOSE 3000
CMD ["node","src/server.js"]
