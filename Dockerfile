FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY server ./server
COPY web ./web
RUN npm run build
# The database and its key live on the mounted volume, never in the image.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 CRM_DB=/data/shivam-crm.db NODE_NO_WARNINGS=1
EXPOSE 8080
COPY start.sh ./
CMD ["sh", "start.sh"]
