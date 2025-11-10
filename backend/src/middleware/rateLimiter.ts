import rateLimit from 'express-rate-limit';

export const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // 10 requests per hour
  message: 'Too many export requests from this IP, please try again after an hour',
  standardHeaders: true,
  legacyHeaders: false,
});
