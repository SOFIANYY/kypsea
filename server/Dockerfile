FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .

ENV NODE_ENV=production
ENV PORT=4000
ENV UPLOAD_DIR=/data/uploads
RUN mkdir -p /data/uploads
VOLUME /data/uploads
EXPOSE 4000

CMD ["node", "src/index.js"]
