import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import routes from './routes';

export const app = express();

// Trust reverse proxy (Nginx / Cloudflare)
app.set('trust proxy', 1);

app.use(helmet());
// Permissive CORS for Production (Vercel, custom domain) & Localhost
const configuredOrigin = process.env.CORS_ORIGIN;
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (!origin) return callback(null, true);

      if (
        origin === 'http://localhost:5173' ||
        origin === 'http://localhost:3000' ||
        origin.endsWith('.vercel.app') ||
        (configuredOrigin && (origin === configuredOrigin || origin === configuredOrigin.replace(/\/$/, '')))
      ) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
  })
);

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
  skip: () => process.env.NODE_ENV === 'test', // Skip in automated test suites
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

