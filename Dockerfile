# يبني البوت فقط (مجلد bot). لوحة التحكم وملفات Replit غير مطلوبة لتشغيله.
FROM node:22-slim
WORKDIR /app
COPY bot/package.json bot/package-lock.json ./
RUN npm ci --omit=dev
COPY bot/ ./
ENV NODE_ENV=production
CMD ["node", "index.js"]
