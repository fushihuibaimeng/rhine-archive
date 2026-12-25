# 多阶段构建：先构建前端，再带上后端与数据目录运行
# 用法：docker build -t rhine-archive . && docker run -p 3200:3200 \
#         -v rhine_data:/data -e SESSION_SECRET=xxxx rhine-archive

FROM node:22-alpine AS web
WORKDIR /app
COPY package*.json ./
RUN npm install --registry=https://registry.npmmirror.com
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3200 \
    DATA_DIR=/data \
    PGLITE_DIR=/data/pg \
    UPLOAD_DIR=/data/uploads

COPY package*.json ./
RUN npm install --omit=dev --registry=https://registry.npmmirror.com
COPY server ./server
COPY --from=web /app/dist ./dist

RUN mkdir -p /data/uploads
VOLUME ["/data"]
EXPOSE 3200
CMD ["node", "server/index.mjs"]
