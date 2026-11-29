# Consolidated image: the Angular UI is built and bundled into the Spring Boot jar, which serves it as
# static content next to the REST API. One container, one port:
#   docker build -t network-transactions .
#   docker run -d -p 8080:8080 -v nt-data:/app/data network-transactions
#   -> http://localhost:8080 (UI) and http://localhost:8080/api/... (API)
# Tests and scans run in the CI pipeline (.harness/pipeline.yaml), not in this build.

# ---- 1. Angular frontend -------------------------------------------------------------------------
FROM node:24-alpine AS frontend
WORKDIR /build
COPY frontend-angular/package.json frontend-angular/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend-angular/ ./
RUN npx ng build --configuration production

# ---- 2. Spring Boot backend (with the UI in src/main/resources/static) -------------------------
FROM maven:3.9-eclipse-temurin-25 AS backend
WORKDIR /build
COPY backend-springboot/pom.xml ./
RUN mvn -B -q dependency:go-offline
COPY backend-springboot/src ./src
COPY --from=frontend /build/dist/network-dashboard/browser/ ./src/main/resources/static/
RUN mvn -B -q package -DskipTests -Djacoco.skip=true \
    && cp target/network-transactions-backend-*.jar /build/app.jar

# ---- 3. Runtime ----------------------------------------------------------------------------------
FROM eclipse-temurin:25-jre
LABEL org.opencontainers.image.title="network-transactions" \
      org.opencontainers.image.description="Network transactions dashboard: Angular UI + Spring Boot API + SQLite" \
      org.opencontainers.image.source="https://github.com/easmement/network-transactions"
RUN groupadd --system app && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/data && chown -R app:app /app
WORKDIR /app
COPY --from=backend --chown=app:app /build/app.jar ./app.jar
USER app
# SQLite database (data/network-transactions.db); mount a volume to keep data between containers
VOLUME ["/app/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /api/stats/summary HTTP/1.0\\r\\n\\r\\n' >&3 && grep -q '200' <&3"]
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "app.jar"]
