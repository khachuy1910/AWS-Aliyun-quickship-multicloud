import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    secret: process.env.JWT_SECRET || 'dev_quickship_jwt_secret_key_baseline_p3_32bytes',
    expiresInSeconds: 3600, // 60 minutes
  },
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'quickship',
    password: process.env.DB_PASSWORD || 'quickship_secret',
    name: process.env.DB_NAME || 'quickship',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  },
  idempotency: {
    ttlHours: 24,
    encryptionKey: process.env.IDEMPOTENCY_ENCRYPTION_KEY || '',
  },
  rateLimit: {
    loginPerMinute: 10,
    trackingPerMinute: 30,
  },
};
