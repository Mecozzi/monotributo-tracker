# --- build ---
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_BILLING_URL=http://localhost:3001
ARG VITE_FISCAL_URL=http://localhost:3002
ENV VITE_BILLING_URL=$VITE_BILLING_URL VITE_FISCAL_URL=$VITE_FISCAL_URL
RUN npm run build

# --- runtime ---
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
