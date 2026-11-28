import express from 'express';
import { buildCorsMiddleware } from './middleware/corsPolicy';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import routes from './routes';

export const app = express();

// Trust exactly N reverse-proxy hops (Render's load balancer = 1). Forwarded headers from further out
// are ignored, so clients cannot spoof their IP to dodge rate limits. Override with TRUST_PROXY_HOPS.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

app.use(helmet());
// Strict origin allowlist (CORS_ORIGIN) — see middleware/corsPolicy.ts
app.use(buildCorsMiddleware());

// Standard API Rate Limiter (Protection against brute-force and DDoS)
const apiLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'TooManyRequests',
    message: 'Too many requests from this IP. Please try again after 15 minutes.',
  },
  skip: () => process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TESTS !== '1', // Skip in automated test suites
});

app.use('/api', apiLimiter);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Mount API routes
app.use('/api', routes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'NotFound',
    message: `API route ${req.method} ${req.originalUrl} not found.`,
  });
});

export default app;

