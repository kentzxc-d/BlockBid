const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: '../web/.env.local' }); // Use the same .env.local from the frontend

const app = express();
const port = process.env.PORT || 5000;

app.disable('x-powered-by');

const allowedOrigins = (process.env.ALLOWED_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Middleware
app.use(
  cors({
    origin: (origin, cb) =>
      !origin || allowedOrigins.includes(origin)
        ? cb(null, true)
        : cb(new Error('Not allowed by CORS')),
  })
);
app.use(express.json());

const createUserRateLimiter = (maxRequests, windowMs) => {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.user?.userId || req.ip || 'anonymous';
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    entry.count += 1;
    return next();
  };
};

// Routes
const evaluateBidsRouter = require('./routes/evaluate-bids');
const aiEnhanceRouter = require('./routes/ai-enhance');
const { syncEvents } = require('./services/syncEvents');
const { requireAuth } = require('./middleware/auth');

app.use('/api/evaluate-bids', requireAuth, createUserRateLimiter(10, 60 * 1000), evaluateBidsRouter);
app.use('/api/ai/enhance', requireAuth, createUserRateLimiter(20, 60 * 1000), aiEnhanceRouter);

// Basic health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'BlockBid Express Backend is running.' });
});

app.use((err, req, res, next) => {
  if (err && err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Not allowed by CORS' });
  }
  console.error('Unhandled Express Error:', err);
  return res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Backend server running on http://localhost:${port}`);
    
    // Start the background blockchain sync (runs immediately, then every 15 seconds)
    console.log("Starting background blockchain sync...");
    syncEvents();
    setInterval(syncEvents, 15 * 1000);
  });
}

module.exports = app;
