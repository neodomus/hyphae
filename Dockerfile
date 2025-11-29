# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY backend/package*.json ./

# Install dependencies
RUN npm ci --only=production

# Production stage
FROM node:20-alpine

# Add non-root user for security
RUN addgroup -g 1001 -S hyphae && \
    adduser -u 1001 -S hyphae -G hyphae

WORKDIR /app

# Copy node_modules from builder
COPY --from=builder /app/node_modules ./node_modules

# Copy application code
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/db ./db
COPY backend/knexfile.js ./
COPY backend/config.example.json ./config.json

# Create directories for runtime data
RUN mkdir -p /app/db /app/logs /app/csv && \
    chown -R hyphae:hyphae /app

# Switch to non-root user
USER hyphae

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD wget -q --spider http://localhost:3000/health || exit 1

# Start command
CMD ["node", "src/server.js"]
