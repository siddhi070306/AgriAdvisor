const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../middleware/auth');

const REFRESH_COOKIE_NAME = 'agriadvisor_refresh_token';

function getAccessExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '15m';
}

function getRefreshExpiryDays() {
    const days = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7);
    return Number.isFinite(days) && days >= 1 && days <= 30 ? days : 7;
}

function hashRefreshToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function constantTimeStringEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function signAccessToken(user) {
    const secret = getJwtSecret();
    if (!secret) {
        throw new Error('JWT_SECRET is not configured');
    }

    return jwt.sign(
        {
            userId: user._id.toString(),
            email: user.email,
            role: user.role,
            tokenVersion: user.tokenVersion || 0,
            type: 'access'
        },
        secret,
        {
            algorithm: 'HS256',
            expiresIn: getAccessExpiresIn()
        }
    );
}

function signOtpChallengeToken(user, purpose) {
    const secret = getJwtSecret();
    if (!secret) {
        throw new Error('JWT_SECRET is not configured');
    }

    return jwt.sign(
        {
            userId: user._id.toString(),
            email: user.email,
            purpose,
            tokenVersion: user.tokenVersion || 0,
            type: 'otp_challenge'
        },
        secret,
        {
            algorithm: 'HS256',
            expiresIn: '10m'
        }
    );
}

function verifyOtpChallengeToken(token, expectedPurpose) {
    const secret = getJwtSecret();
    if (!secret) {
        throw new Error('JWT_SECRET is not configured');
    }

    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (!decoded || decoded.type !== 'otp_challenge' || decoded.purpose !== expectedPurpose) {
        throw new Error('Invalid OTP challenge token');
    }
    return decoded;
}

function getRefreshCookieOptions() {
    const isProd = process.env.NODE_ENV === 'production';
    const maxAgeMs = getRefreshExpiryDays() * 24 * 60 * 60 * 1000;

    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? 'none' : 'lax',
        path: '/api/auth',
        maxAge: maxAgeMs
    };
}

async function issueAuthSession(user, res, ip) {
    const accessToken = signAccessToken(user);
    const rawSecret = crypto.randomBytes(48).toString('hex');
    const rawRefreshToken = `${user._id.toString()}.${rawSecret}`;

    user.refreshTokenHash = hashRefreshToken(rawRefreshToken);
    user.refreshTokenExpiresAt = new Date(Date.now() + getRefreshExpiryDays() * 24 * 60 * 60 * 1000);
    user.lastLoginAt = new Date();
    if (ip) {
        user.lastLoginIp = ip;
    }
    await user.save();

    if (res && typeof res.cookie === 'function') {
        res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions());
    }

    return {
        accessToken,
        refreshToken: rawRefreshToken
    };
}

function clearRefreshCookie(res) {
    if (res && typeof res.clearCookie === 'function') {
        const isProd = process.env.NODE_ENV === 'production';
        res.clearCookie(REFRESH_COOKIE_NAME, {
            httpOnly: true,
            secure: isProd,
            sameSite: isProd ? 'none' : 'lax',
            path: '/api/auth'
        });
    }
}

module.exports = {
    REFRESH_COOKIE_NAME,
    hashRefreshToken,
    constantTimeStringEqual,
    signAccessToken,
    signOtpChallengeToken,
    verifyOtpChallengeToken,
    issueAuthSession,
    clearRefreshCookie
};
