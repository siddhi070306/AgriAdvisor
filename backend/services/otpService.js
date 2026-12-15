const crypto = require('crypto');
const OtpToken = require('../models/OtpToken');
const { sendOtpEmail } = require('./emailService');

const RESEND_COOLDOWN_SECONDS = 60;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_VERIFY_ATTEMPTS = 5;

function getOtpExpiryMinutes() {
    const mins = Number(process.env.OTP_EXPIRY_MINUTES || 10);
    return Number.isFinite(mins) && mins >= 1 && mins <= 30 ? mins : 10;
}

function getOtpSecret() {
    const secret = process.env.OTP_SECRET || process.env.JWT_SECRET;
    if (!secret) {
        if (process.env.NODE_ENV === 'production') {
            throw new Error('OTP_SECRET or JWT_SECRET must be configured in production');
        }
        return 'dev-ephemeral-otp-secret-change-in-env';
    }
    return secret;
}

function generateOtpCode() {
    return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(email, purpose, code) {
    const normalizedEmail = String(email).toLowerCase().trim();
    const payload = `${normalizedEmail}:${purpose}:${String(code).trim()}`;
    return crypto
        .createHmac('sha256', getOtpSecret())
        .update(payload)
        .digest('hex');
}

function constantTimeHexEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

async function createAndSendOtp({ email, name, purpose, ip }) {
    const normalizedEmail = String(email).toLowerCase().trim();
    const expiryMinutes = getOtpExpiryMinutes();
    const now = Date.now();

    const existing = await OtpToken.findOne({ email: normalizedEmail, purpose });

    if (existing) {
        const elapsedMs = now - existing.lastSentAt.getTime();
        const cooldownMs = RESEND_COOLDOWN_SECONDS * 1000;

        if (elapsedMs < cooldownMs) {
            const retryAfterSeconds = Math.ceil((cooldownMs - elapsedMs) / 1000);
            return {
                sent: false,
                status: 429,
                retryAfterSeconds,
                message: `Please wait ${retryAfterSeconds} seconds before requesting a new OTP.`
            };
        }

        if (existing.expiresAt.getTime() > now && existing.sendCount >= MAX_SENDS_PER_WINDOW) {
            return {
                sent: false,
                status: 429,
                retryAfterSeconds: Math.ceil((existing.expiresAt.getTime() - now) / 1000),
                message: 'Maximum OTP send limit reached. Please try again after the current OTP window expires.'
            };
        }
    }

    const code = generateOtpCode();
    const codeHash = hashOtp(normalizedEmail, purpose, code);
    const expiresAt = new Date(now + expiryMinutes * 60 * 1000);

    const nextSendCount = existing && existing.expiresAt.getTime() > now
        ? existing.sendCount + 1
        : 1;

    await OtpToken.findOneAndUpdate(
        { email: normalizedEmail, purpose },
        {
            email: normalizedEmail,
            purpose,
            codeHash,
            attempts: 0,
            maxAttempts: MAX_VERIFY_ATTEMPTS,
            sendCount: nextSendCount,
            lastSentAt: new Date(now),
            expiresAt,
            requestedIp: ip || null
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
        await sendOtpEmail({
            to: normalizedEmail,
            name,
            code,
            purpose,
            expiryMinutes
        });
    } catch (mailError) {
        // Roll back OTP record if SMTP send failed so user can retry immediately
        await OtpToken.deleteOne({ email: normalizedEmail, purpose }).catch(() => {});
        throw mailError;
    }

    return {
        sent: true,
        expiresInSeconds: expiryMinutes * 60,
        cooldownSeconds: RESEND_COOLDOWN_SECONDS
    };
}

async function verifyOtp({ email, purpose, code }) {
    const normalizedEmail = String(email).toLowerCase().trim();
    const cleanCode = String(code || '').trim();

    if (!/^\d{6}$/.test(cleanCode)) {
        return { valid: false, status: 400, message: 'OTP must be a valid 6-digit code.' };
    }

    const record = await OtpToken.findOne({ email: normalizedEmail, purpose });
    if (!record) {
        return { valid: false, status: 400, message: 'OTP not found or already used. Please request a new code.' };
    }

    if (record.expiresAt.getTime() <= Date.now()) {
        await OtpToken.deleteOne({ _id: record._id });
        return { valid: false, status: 400, message: 'OTP has expired. Please request a new code.' };
    }

    if (record.attempts >= record.maxAttempts) {
        await OtpToken.deleteOne({ _id: record._id });
        return { valid: false, status: 429, message: 'Too many invalid OTP attempts. Please request a new code.' };
    }

    const expectedHash = hashOtp(normalizedEmail, purpose, cleanCode);
    const matches = constantTimeHexEqual(expectedHash, record.codeHash);

    if (!matches) {
        const nextAttempts = record.attempts + 1;
        if (nextAttempts >= record.maxAttempts) {
            await OtpToken.deleteOne({ _id: record._id });
            return {
                valid: false,
                status: 429,
                message: 'Too many invalid OTP attempts. Please request a new code.'
            };
        }

        record.attempts = nextAttempts;
        await record.save();
        const remaining = record.maxAttempts - nextAttempts;
        return {
            valid: false,
            status: 400,
            message: `Invalid OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        };
    }

    // Consume OTP atomically (single-use)
    await OtpToken.deleteOne({ _id: record._id });
    return { valid: true };
}

module.exports = {
    generateOtpCode,
    hashOtp,
    createAndSendOtp,
    verifyOtp,
    RESEND_COOLDOWN_SECONDS,
    MAX_VERIFY_ATTEMPTS
};
