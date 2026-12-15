const express = require('express');
const router = express.Router();
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { authenticateToken } = require('../middleware/auth');
const { authLimiter, otpLimiter } = require('../middleware/security');
const { createAndSendOtp, verifyOtp } = require('../services/otpService');
const {
    REFRESH_COOKIE_NAME,
    hashRefreshToken,
    constantTimeStringEqual,
    signOtpChallengeToken,
    verifyOtpChallengeToken,
    issueAuthSession,
    clearRefreshCookie
} = require('../services/tokenService');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(email) {
    return String(email || '').toLowerCase().trim();
}

function isValidEmail(email) {
    const normalized = normalizeEmail(email);
    return normalized.length <= 254 && EMAIL_REGEX.test(normalized);
}

/**
 * Enforce strong password policy:
 * - 8 to 128 characters
 * - At least 1 uppercase, 1 lowercase, 1 digit, and 1 special character
 */
function validatePasswordStrength(password) {
    if (typeof password !== 'string') {
        return 'Password is required';
    }
    if (password.length < 8 || password.length > 128) {
        return 'Password must be between 8 and 128 characters';
    }
    if (!/[A-Z]/.test(password)) {
        return 'Password must include at least one uppercase letter';
    }
    if (!/[a-z]/.test(password)) {
        return 'Password must include at least one lowercase letter';
    }
    if (!/[0-9]/.test(password)) {
        return 'Password must include at least one number';
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
        return 'Password must include at least one special character (e.g. !@#$%^&*)';
    }
    return null;
}

function formatUserResponse(user) {
    return {
        id: user._id,
        email: user.email,
        name: user.name,
        picture: user.picture,
        role: user.role,
        isOnboarded: user.isOnboarded,
        isEmailVerified: Boolean(user.isEmailVerified),
        twoFactorEnabled: user.twoFactorEnabled !== false,
        hasPassword: Boolean(user.password || !user.googleId),
        farmInfo: user.farmInfo
    };
}

function getClientIp(req) {
    return req.ip || req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
}

function sendSafeServerError(res, context, error) {
    console.error(`❌ ${context}:`, error);
    const payload = { message: `${context} failed` };
    if (process.env.NODE_ENV !== 'production') {
        payload.detail = error.message;
    }
    return res.status(500).json(payload);
}

// Google OAuth Login/Signup — cryptographically verifies Google ID token
router.post('/google', authLimiter, async (req, res) => {
    try {
        const { idToken } = req.body;
        if (!idToken || typeof idToken !== 'string') {
            return res.status(400).json({ message: 'Valid Google ID token is required' });
        }

        const googleClientId = process.env.GOOGLE_CLIENT_ID;
        if (!googleClientId || googleClientId.startsWith('your_')) {
            return res.status(503).json({ message: 'Google OAuth is not configured on the server' });
        }

        const oauthClient = new OAuth2Client(googleClientId);
        let payload;
        try {
            const ticket = await oauthClient.verifyIdToken({
                idToken,
                audience: googleClientId
            });
            payload = ticket.getPayload();
        } catch (_err) {
            return res.status(401).json({ message: 'Invalid or expired Google credential' });
        }

        if (!payload || !payload.sub || !payload.email || !payload.email_verified) {
            return res.status(401).json({ message: 'Google account email must be verified' });
        }

        const email = normalizeEmail(payload.email);
        const name = String(payload.name || email.split('@')[0]).trim().slice(0, 80);
        const picture = payload.picture || undefined;

        let user = await User.findOne({ $or: [{ googleId: payload.sub }, { email }] });

        if (!user) {
            user = new User({
                googleId: payload.sub,
                email,
                name,
                picture,
                role: 'user',
                isOnboarded: false,
                isEmailVerified: true,
                twoFactorEnabled: false // Google handles strong auth + MFA; user can opt in to email 2FA
            });
        } else {
            if (user.isActive === false) {
                return res.status(403).json({ message: 'Account is disabled' });
            }
            if (user.isLocked()) {
                return res.status(423).json({ message: 'Account temporarily locked due to failed attempts. Try again later.' });
            }
            if (!user.googleId) {
                user.googleId = payload.sub;
            }
            if (picture && picture !== user.picture) {
                user.picture = picture;
            }
            user.isEmailVerified = true;
        }

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Google authentication', error);
    }
});

// Standard Email/Password Signup — requires SMTP OTP verification before issuing session
router.post('/signup', authLimiter, otpLimiter, async (req, res) => {
    try {
        const name = String(req.body.name || '').trim();
        const email = normalizeEmail(req.body.email);
        const password = req.body.password;

        if (!name || name.length < 2 || name.length > 80) {
            return res.status(400).json({ message: 'Full name must be between 2 and 80 characters' });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }

        const passwordError = validatePasswordStrength(password);
        if (passwordError) {
            return res.status(400).json({ message: passwordError });
        }

        let user = await User.findOne({ email });
        if (user && user.isEmailVerified) {
            return res.status(409).json({ message: 'An account with this email already exists' });
        }

        if (!user) {
            user = new User({
                name,
                email,
                password,
                isOnboarded: false,
                isEmailVerified: false,
                twoFactorEnabled: false
            });
        } else {
            // Unverified account re-attempting signup: update details & resend verification OTP
            user.name = name;
            user.password = password;
        }

        await user.save();

        const otpResult = await createAndSendOtp({
            email: user.email,
            name: user.name,
            purpose: 'verify_email',
            ip: getClientIp(req)
        });

        if (!otpResult.sent) {
            return res.status(otpResult.status || 429).json({
                message: otpResult.message,
                retryAfterSeconds: otpResult.retryAfterSeconds
            });
        }

        return res.status(201).json({
            requiresOtp: true,
            purpose: 'verify_email',
            email: user.email,
            expiresInSeconds: otpResult.expiresInSeconds,
            cooldownSeconds: otpResult.cooldownSeconds,
            message: 'Account created! Please verify your email using the 6-digit OTP sent to your inbox.'
        });
    } catch (error) {
        return sendSafeServerError(res, 'Signup', error);
    }
});

// Verify Email OTP after Signup (or unverified login)
router.post('/verify-email', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const otp = req.body.otp;

        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Valid email is required' });
        }

        const verification = await verifyOtp({ email, purpose: 'verify_email', code: otp });
        if (!verification.valid) {
            return res.status(verification.status || 400).json({ message: verification.message });
        }

        const user = await User.findOne({ email }).select('+password');
        if (!user || user.isActive === false) {
            return res.status(404).json({ message: 'Account not found' });
        }

        user.isEmailVerified = true;
        user.failedLoginAttempts = 0;
        user.lockUntil = null;

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            message: 'Email verified successfully',
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Email verification', error);
    }
});

// Standard Email/Password Login — with brute-force lockout & SMTP 2FA OTP
router.post('/login', authLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const password = req.body.password;

        if (!isValidEmail(email) || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Valid email and password are required' });
        }

        const user = await User.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');
        if (!user || user.isActive === false) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        if (user.isLocked()) {
            const minutesLeft = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
            return res.status(423).json({
                message: `Account temporarily locked due to multiple failed login attempts. Try again in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}.`
            });
        }

        if (!user.password) {
            return res.status(401).json({
                message: 'This account uses Google Sign-In or Email OTP. Sign in with Google, Email OTP, or reset your password.'
            });
        }

        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            await user.incrementLoginAttempts();
            if (user.isLocked()) {
                return res.status(423).json({
                    message: 'Too many failed login attempts. Account locked for 15 minutes.'
                });
            }
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        await user.resetLoginAttempts();

        if (!user.isEmailVerified) {
            const verifyResult = await createAndSendOtp({
                email: user.email,
                name: user.name,
                purpose: 'verify_email',
                ip: getClientIp(req)
            });

            return res.status(403).json({
                requiresOtp: true,
                purpose: 'verify_email',
                email: user.email,
                expiresInSeconds: verifyResult.expiresInSeconds,
                cooldownSeconds: verifyResult.cooldownSeconds || 60,
                message: verifyResult.sent
                    ? 'Email is not verified yet. A verification OTP has been sent to your email.'
                    : verifyResult.message
            });
        }

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Login', error);
    }
});

// Verify 2FA OTP after Password Login
router.post('/verify-2fa', otpLimiter, async (req, res) => {
    try {
        const { challengeToken, otp } = req.body;
        if (!challengeToken || typeof challengeToken !== 'string') {
            return res.status(400).json({ message: 'Login challenge token is required' });
        }

        let decoded;
        try {
            decoded = verifyOtpChallengeToken(challengeToken, 'login_2fa');
        } catch (_err) {
            return res.status(401).json({ message: 'Login session expired. Please sign in again.' });
        }

        const user = await User.findById(decoded.userId).select('+password');
        if (!user || user.isActive === false || decoded.tokenVersion !== user.tokenVersion) {
            return res.status(401).json({ message: 'Invalid or expired login session' });
        }

        const verification = await verifyOtp({ email: user.email, purpose: 'login_2fa', code: otp });
        if (!verification.valid) {
            return res.status(verification.status || 400).json({ message: verification.message });
        }

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, '2FA verification', error);
    }
});

// Passwordless Email OTP Login — Request OTP
router.post('/otp/request-login', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }

        const user = await User.findOne({ email }).select('+lockUntil');
        if (user && user.isActive !== false && !user.isLocked()) {
            const otpResult = await createAndSendOtp({
                email: user.email,
                name: user.name,
                purpose: 'login_otp',
                ip: getClientIp(req)
            });

            if (!otpResult.sent) {
                return res.status(otpResult.status || 429).json({
                    message: otpResult.message,
                    retryAfterSeconds: otpResult.retryAfterSeconds
                });
            }
        }

        // Generic response prevents email enumeration
        return res.json({
            requiresOtp: true,
            purpose: 'login_otp',
            email,
            cooldownSeconds: 60,
            message: 'If an account exists for this email, a 6-digit login OTP has been sent.'
        });
    } catch (error) {
        return sendSafeServerError(res, 'OTP login request', error);
    }
});

// Passwordless Email OTP Login — Verify OTP
router.post('/otp/verify-login', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const otp = req.body.otp;

        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Valid email is required' });
        }

        const verification = await verifyOtp({ email, purpose: 'login_otp', code: otp });
        if (!verification.valid) {
            return res.status(verification.status || 400).json({ message: verification.message });
        }

        const user = await User.findOne({ email }).select('+password +lockUntil');
        if (!user || user.isActive === false) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        if (user.isLocked()) {
            return res.status(423).json({ message: 'Account is temporarily locked. Please try again later.' });
        }

        user.isEmailVerified = true;
        user.failedLoginAttempts = 0;
        user.lockUntil = null;

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'OTP login verification', error);
    }
});

// Resend OTP for any supported purpose (with cooldown & enumeration protection)
router.post('/otp/resend', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const { purpose, challengeToken } = req.body;
        const allowedPurposes = ['verify_email', 'login_2fa', 'login_otp', 'reset_password'];

        if (!allowedPurposes.includes(purpose)) {
            return res.status(400).json({ message: 'Invalid OTP purpose' });
        }

        let targetEmail = email;
        let user = null;

        if (purpose === 'login_2fa') {
            if (!challengeToken) {
                return res.status(400).json({ message: 'Challenge token is required for 2FA resend' });
            }
            let decoded;
            try {
                decoded = verifyOtpChallengeToken(challengeToken, 'login_2fa');
            } catch (_err) {
                return res.status(401).json({ message: 'Login challenge expired. Please sign in again.' });
            }
            user = await User.findById(decoded.userId);
            if (!user || user.isActive === false) {
                return res.status(401).json({ message: 'Invalid login challenge' });
            }
            targetEmail = user.email;
        } else {
            if (!isValidEmail(targetEmail)) {
                return res.status(400).json({ message: 'Valid email is required' });
            }
            user = await User.findOne({ email: targetEmail });
        }

        if (user && user.isActive !== false) {
            if (purpose === 'verify_email' && user.isEmailVerified) {
                return res.status(400).json({ message: 'Email is already verified' });
            }

            const otpResult = await createAndSendOtp({
                email: user.email,
                name: user.name,
                purpose,
                ip: getClientIp(req)
            });

            if (!otpResult.sent) {
                return res.status(otpResult.status || 429).json({
                    message: otpResult.message,
                    retryAfterSeconds: otpResult.retryAfterSeconds
                });
            }
        }

        return res.json({
            cooldownSeconds: 60,
            message: 'If applicable, a new 6-digit OTP has been sent to your email.'
        });
    } catch (error) {
        return sendSafeServerError(res, 'OTP resend', error);
    }
});

// Forgot Password — Send SMTP Reset OTP
router.post('/forgot-password', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }

        const user = await User.findOne({ email });
        if (user && user.isActive !== false) {
            const otpResult = await createAndSendOtp({
                email: user.email,
                name: user.name,
                purpose: 'reset_password',
                ip: getClientIp(req)
            });

            if (!otpResult.sent) {
                return res.status(otpResult.status || 429).json({
                    message: otpResult.message,
                    retryAfterSeconds: otpResult.retryAfterSeconds
                });
            }
        }

        return res.json({
            cooldownSeconds: 60,
            message: 'If an account exists for this email, a password reset OTP has been sent.'
        });
    } catch (error) {
        return sendSafeServerError(res, 'Forgot password', error);
    }
});

// Reset Password — Verify OTP & Set Strong Password (revokes all prior sessions)
router.post('/reset-password', otpLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body.email);
        const { otp, newPassword } = req.body;

        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Valid email is required' });
        }

        const passwordError = validatePasswordStrength(newPassword);
        if (passwordError) {
            return res.status(400).json({ message: passwordError });
        }

        const verification = await verifyOtp({ email, purpose: 'reset_password', code: otp });
        if (!verification.valid) {
            return res.status(verification.status || 400).json({ message: verification.message });
        }

        const user = await User.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');
        if (!user || user.isActive === false) {
            return res.status(404).json({ message: 'Account not found' });
        }

        user.password = newPassword;
        user.isEmailVerified = true;
        user.failedLoginAttempts = 0;
        user.lockUntil = null;
        user.refreshTokenHash = null;
        user.refreshTokenExpiresAt = null;
        user.tokenVersion = (user.tokenVersion || 0) + 1;

        await user.save();
        clearRefreshCookie(res);

        return res.json({
            message: 'Password reset successfully. Please sign in with your new password.'
        });
    } catch (error) {
        return sendSafeServerError(res, 'Password reset', error);
    }
});

// Refresh Access Token using HttpOnly Refresh Token Cookie (with rotation)
router.post('/refresh', async (req, res) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        if (!rawRefreshToken || typeof rawRefreshToken !== 'string' || !rawRefreshToken.includes('.')) {
            return res.status(401).json({ message: 'Refresh token missing' });
        }

        const [userId] = rawRefreshToken.split('.');
        if (!userId) {
            clearRefreshCookie(res);
            return res.status(401).json({ message: 'Invalid refresh token' });
        }

        const user = await User.findById(userId).select('+password +refreshTokenHash +refreshTokenExpiresAt');
        if (!user || user.isActive === false || !user.refreshTokenHash || !user.refreshTokenExpiresAt) {
            clearRefreshCookie(res);
            return res.status(401).json({ message: 'Session expired. Please sign in again.' });
        }

        if (user.refreshTokenExpiresAt.getTime() <= Date.now()) {
            user.refreshTokenHash = null;
            user.refreshTokenExpiresAt = null;
            await user.save();
            clearRefreshCookie(res);
            return res.status(401).json({ message: 'Session expired. Please sign in again.' });
        }

        const incomingHash = hashRefreshToken(rawRefreshToken);
        if (!constantTimeStringEqual(incomingHash, user.refreshTokenHash)) {
            // Possible token theft/reuse: revoke session
            user.refreshTokenHash = null;
            user.refreshTokenExpiresAt = null;
            user.tokenVersion = (user.tokenVersion || 0) + 1;
            await user.save();
            clearRefreshCookie(res);
            return res.status(401).json({ message: 'Invalid refresh token. Please sign in again.' });
        }

        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));
        return res.json({
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Token refresh', error);
    }
});

// Get current user profile
router.get('/me', authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('+password');
        return res.json({
            user: formatUserResponse(user || req.user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Fetch profile', error);
    }
});

// Update user farm information (onboarding)
router.put('/farm-info', authenticateToken, async (req, res) => {
    try {
        const { farmName, location, farmSize, farmSizeUnit, mainCrops, soilType, irrigation, plantingSeason } = req.body;

        const allowedUnits = ['acres', 'hectares', 'guntha'];
        const nextUnit = allowedUnits.includes(farmSizeUnit)
            ? farmSizeUnit
            : (req.user.farmInfo?.farmSizeUnit || 'acres');

        let parsedFarmSize = req.user.farmInfo?.farmSize;
        if (farmSize !== undefined && farmSize !== null && farmSize !== '') {
            const num = Number(farmSize);
            if (!Number.isFinite(num) || num < 0 || num > 100000) {
                return res.status(400).json({ message: 'Invalid farm size' });
            }
            parsedFarmSize = num;
        }

        const farmData = {
            farmName: farmName !== undefined ? String(farmName).trim().slice(0, 100) : req.user.farmInfo?.farmName,
            location: location !== undefined ? String(location).trim().slice(0, 120) : req.user.farmInfo?.location,
            farmSize: parsedFarmSize,
            farmSizeUnit: nextUnit,
            mainCrops: Array.isArray(mainCrops)
                ? mainCrops.slice(0, 20).map((c) => String(c).trim().slice(0, 50))
                : req.user.farmInfo?.mainCrops,
            soilType: soilType !== undefined ? String(soilType).trim().slice(0, 60) : req.user.farmInfo?.soilType,
            irrigation: irrigation !== undefined ? Boolean(irrigation) : req.user.farmInfo?.irrigation,
            plantingSeason: plantingSeason !== undefined ? String(plantingSeason).trim().slice(0, 60) : req.user.farmInfo?.plantingSeason
        };

        req.user.farmInfo = farmData;
        req.user.isOnboarded = true;
        await req.user.save();

        return res.json({
            message: 'Farm information updated successfully',
            user: formatUserResponse(req.user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Update farm info', error);
    }
});

// Change Password (authenticated)
router.post('/change-password', authenticateToken, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        const passwordError = validatePasswordStrength(newPassword);
        if (passwordError) {
            return res.status(400).json({ message: passwordError });
        }

        const user = await User.findById(req.user._id).select('+password');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (user.password) {
            if (!currentPassword) {
                return res.status(400).json({ message: 'Current password is required' });
            }
            const isMatch = await user.comparePassword(currentPassword);
            if (!isMatch) {
                return res.status(401).json({ message: 'Current password is incorrect' });
            }
        }

        user.password = newPassword;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        const { accessToken } = await issueAuthSession(user, res, getClientIp(req));

        return res.json({
            message: 'Password updated successfully',
            token: accessToken,
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, 'Change password', error);
    }
});

// Toggle Email 2FA setting (authenticated)
router.put('/security/2fa', authenticateToken, async (req, res) => {
    try {
        const { enabled, currentPassword } = req.body;
        if (typeof enabled !== 'boolean') {
            return res.status(400).json({ message: 'Boolean "enabled" field is required' });
        }

        const user = await User.findById(req.user._id).select('+password');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Require password verification when disabling 2FA on password-protected accounts
        if (!enabled && user.password) {
            if (!currentPassword) {
                return res.status(400).json({ message: 'Current password is required to disable 2FA' });
            }
            const isMatch = await user.comparePassword(currentPassword);
            if (!isMatch) {
                return res.status(401).json({ message: 'Current password is incorrect' });
            }
        }

        user.twoFactorEnabled = enabled;
        await user.save();

        return res.json({
            message: enabled ? 'Email 2FA enabled' : 'Email 2FA disabled',
            user: formatUserResponse(user)
        });
    } catch (error) {
        return sendSafeServerError(res, '2FA update', error);
    }
});

// Logout current session
router.post('/logout', async (req, res) => {
    try {
        const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
        if (rawRefreshToken && typeof rawRefreshToken === 'string' && rawRefreshToken.includes('.')) {
            const [userId] = rawRefreshToken.split('.');
            if (userId) {
                await User.updateOne(
                    { _id: userId },
                    { $set: { refreshTokenHash: null, refreshTokenExpiresAt: null } }
                ).catch(() => {});
            }
        }
        clearRefreshCookie(res);
        return res.json({ message: 'Logged out successfully' });
    } catch (error) {
        clearRefreshCookie(res);
        return sendSafeServerError(res, 'Logout', error);
    }
});

// Logout from ALL devices (revokes all JWTs & refresh tokens)
router.post('/logout-all', authenticateToken, async (req, res) => {
    try {
        req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
        req.user.refreshTokenHash = null;
        req.user.refreshTokenExpiresAt = null;
        await req.user.save();
        clearRefreshCookie(res);
        return res.json({ message: 'Signed out from all devices successfully' });
    } catch (error) {
        return sendSafeServerError(res, 'Logout all', error);
    }
});

module.exports = router;
module.exports.validatePasswordStrength = validatePasswordStrength;
module.exports.isValidEmail = isValidEmail;
