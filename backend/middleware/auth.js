const jwt = require('jsonwebtoken');
const User = require('../models/User');

function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 16) {
        if (process.env.NODE_ENV === 'production') {
            throw new Error('JWT_SECRET must be set and at least 16 characters in production');
        }
    }
    return secret;
}

function extractBearerToken(authHeader) {
    if (!authHeader || typeof authHeader !== 'string') return null;
    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) return null;
    return parts[1].trim();
}

// Middleware to verify JWT access token and check tokenVersion revocation
const authenticateToken = async (req, res, next) => {
    try {
        const token = extractBearerToken(req.headers['authorization']);
        if (!token) {
            return res.status(401).json({ message: 'Access token required' });
        }

        const secret = getJwtSecret();
        if (!secret) {
            return res.status(500).json({ message: 'Server authentication configuration error' });
        }

        let decoded;
        try {
            decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
        } catch (_err) {
            return res.status(401).json({ message: 'Invalid or expired token' });
        }

        if (!decoded || decoded.type !== 'access' || !decoded.userId) {
            return res.status(401).json({ message: 'Invalid token type' });
        }

        const user = await User.findById(decoded.userId);
        if (!user || user.isActive === false) {
            return res.status(401).json({ message: 'User account not found or inactive' });
        }

        if (decoded.tokenVersion !== user.tokenVersion) {
            return res.status(401).json({ message: 'Session has been revoked. Please sign in again.' });
        }

        req.user = user;
        req.auth = decoded;
        next();
    } catch (error) {
        console.error('Auth middleware error:', error.message);
        res.status(500).json({ message: 'Authentication verification failed' });
    }
};

// Middleware to check if user is admin
const isAdmin = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        next();
    } else {
        res.status(403).json({ message: 'Admin access required' });
    }
};

// Socket.IO handshake authentication middleware
const socketAuthMiddleware = async (socket, next) => {
    try {
        const token =
            socket.handshake.auth?.token ||
            extractBearerToken(socket.handshake.headers?.authorization);

        if (!token) {
            return next(new Error('Authentication token required'));
        }

        const secret = getJwtSecret();
        if (!secret) {
            return next(new Error('Server authentication configuration error'));
        }

        const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
        if (!decoded || decoded.type !== 'access' || !decoded.userId) {
            return next(new Error('Invalid authentication token'));
        }

        const user = await User.findById(decoded.userId);
        if (!user || user.isActive === false || decoded.tokenVersion !== user.tokenVersion) {
            return next(new Error('Session expired or revoked'));
        }

        socket.user = user;
        next();
    } catch (_err) {
        next(new Error('Invalid or expired authentication token'));
    }
};

module.exports = {
    authenticateToken,
    isAdmin,
    socketAuthMiddleware,
    getJwtSecret,
    extractBearerToken
};
