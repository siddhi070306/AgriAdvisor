const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively sanitize an object in-place to block NoSQL operator injection ($gt, $where, etc.),
 * dotted keys, prototype pollution keys, and null bytes.
 */
function sanitizeObject(value, depth = 0) {
    if (depth > 10 || value === null || value === undefined) return value;

    if (typeof value === 'string') {
        return value.replace(/\0/g, '');
    }

    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
            value[i] = sanitizeObject(value[i], depth + 1);
        }
        return value;
    }

    if (typeof value === 'object') {
        for (const key of Object.keys(value)) {
            if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
                delete value[key];
                continue;
            }
            value[key] = sanitizeObject(value[key], depth + 1);
        }
    }

    return value;
}

/**
 * Inspect query keys without mutating Express 5's read-only req.query getter.
 */
function hasDangerousQueryKeys(obj, depth = 0) {
    if (depth > 6 || !obj || typeof obj !== 'object') return false;
    for (const key of Object.keys(obj)) {
        if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
            return true;
        }
        const val = obj[key];
        if (val && typeof val === 'object' && hasDangerousQueryKeys(val, depth + 1)) {
            return true;
        }
    }
    return false;
}

/**
 * Express middleware to sanitize body/params and reject NoSQL operator payloads in query strings.
 */
const sanitizeInput = (req, res, next) => {
    if (req.body && typeof req.body === 'object') {
        sanitizeObject(req.body);
    }
    if (req.params && typeof req.params === 'object') {
        sanitizeObject(req.params);
    }
    if (req.query && hasDangerousQueryKeys(req.query)) {
        return res.status(400).json({ message: 'Invalid query parameters' });
    }
    next();
};

/**
 * Helmet HTTP security headers configured for API + SPA cross-origin access.
 */
const helmetMiddleware = helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
});

/**
 * Build CORS origin allowlist from environment or safe local dev defaults.
 */
function getAllowedOrigins() {
    const raw = process.env.CORS_ORIGINS || process.env.FRONTEND_URL || '';
    const configured = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    if (configured.length > 0) {
        return configured;
    }

    if (process.env.NODE_ENV === 'production') {
        return [];
    }

    return [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4173',
        'http://127.0.0.1:4173'
    ];
}

function isOriginAllowed(origin) {
    // Allow requests without Origin header (server-to-server, mobile apps, curl)
    if (!origin) return true;
    const allowed = getAllowedOrigins();
    if (allowed.includes(origin)) return true;

    // Allow local network Vite dev servers in non-production
    if (process.env.NODE_ENV !== 'production') {
        if (/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)) {
            return true;
        }
    }
    return false;
}

const createLimiter = (windowMs, max, message) => rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message }
});

const apiLimiter = createLimiter(
    15 * 60 * 1000,
    300,
    'Too many requests from this IP. Please try again later.'
);

const authLimiter = createLimiter(
    15 * 60 * 1000,
    20,
    'Too many authentication attempts. Please wait 15 minutes and try again.'
);

const otpLimiter = createLimiter(
    15 * 60 * 1000,
    8,
    'Too many OTP requests. Please wait 15 minutes before requesting another code.'
);

const ttsLimiter = createLimiter(
    15 * 60 * 1000,
    40,
    'Too many speech synthesis requests. Please try again shortly.'
);

module.exports = {
    helmetMiddleware,
    sanitizeInput,
    sanitizeObject,
    hasDangerousQueryKeys,
    getAllowedOrigins,
    isOriginAllowed,
    apiLimiter,
    authLimiter,
    otpLimiter,
    ttsLimiter
};
