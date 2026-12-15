const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_that_is_at_least_32_characters_long';
process.env.OTP_SECRET = 'test_otp_secret_key_that_is_at_least_32_characters_long';

const {
    sanitizeObject,
    hasDangerousQueryKeys,
    isOriginAllowed
} = require('../middleware/security');
const { validatePasswordStrength, isValidEmail } = require('../routes/auth');
const {
    generateOtpCode,
    hashOtp
} = require('../services/otpService');
const {
    signAccessToken,
    signOtpChallengeToken,
    verifyOtpChallengeToken,
    hashRefreshToken,
    constantTimeStringEqual
} = require('../services/tokenService');
const { isSmtpConfigured, sendOtpEmail } = require('../services/emailService');

test('Password strength policy rejects weak passwords and accepts strong ones', () => {
    assert.ok(validatePasswordStrength('123456') !== null);
    assert.ok(validatePasswordStrength('password123') !== null);
    assert.ok(validatePasswordStrength('Password123') !== null);
    assert.ok(validatePasswordStrength('Password!') !== null);
    assert.ok(validatePasswordStrength('Pass1!') !== null);
    assert.equal(validatePasswordStrength('Farmer@2026!'), null);
});

test('Email validator normalizes and validates properly', () => {
    assert.equal(isValidEmail('Farmer@Agri.COM '), true);
    assert.equal(isValidEmail('invalid-email'), false);
    assert.equal(isValidEmail('a@b'), false);
});

test('Input sanitizer strips NoSQL operators, dotted keys, prototype pollution, and null bytes', () => {
    const payload = {
        email: 'user@agri.com\0',
        $where: '1 == 1',
        'nested.key': 'bad',
        profile: {
            $gt: '',
            name: 'Valid\0Name'
        },
        items: [{ $ne: null, ok: 'yes' }]
    };
    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"safe":"ok"}');

    sanitizeObject(payload);
    sanitizeObject(protoPayload);

    assert.equal(payload.email, 'user@agri.com');
    assert.equal(Object.hasOwn(payload, '$where'), false);
    assert.equal(Object.hasOwn(payload, 'nested.key'), false);
    assert.equal(Object.hasOwn(payload.profile, '$gt'), false);
    assert.equal(payload.profile.name, 'ValidName');
    assert.equal(Object.hasOwn(payload.items[0], '$ne'), false);
    assert.equal(payload.items[0].ok, 'yes');
    assert.equal(({}).polluted, undefined);
    assert.equal(protoPayload.safe, 'ok');

    assert.equal(hasDangerousQueryKeys({ $gt: '1' }), true);
    assert.equal(hasDangerousQueryKeys({ 'user.role': 'admin' }), true);
    assert.equal(hasDangerousQueryKeys({ cropType: 'wheat' }), false);
});

test('CORS origin allowlist blocks unknown origins in production and allows configured ones', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevOrigins = process.env.CORS_ORIGINS;

    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://agriadvisor.app,https://www.agriadvisor.app';

    assert.equal(isOriginAllowed('https://agriadvisor.app'), true);
    assert.equal(isOriginAllowed('https://evil-attacker.com'), false);

    process.env.NODE_ENV = prevEnv;
    if (prevOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevOrigins;
});

test('OTP generation & HMAC hashing produce 6-digit codes and deterministic hashes', () => {
    for (let i = 0; i < 20; i += 1) {
        const code = generateOtpCode();
        assert.match(code, /^\d{6}$/);
    }

    const h1 = hashOtp('Farmer@Example.com', 'login_2fa', '123456');
    const h2 = hashOtp('farmer@example.com', 'login_2fa', '123456');
    const h3 = hashOtp('farmer@example.com', 'reset_password', '123456');

    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
    assert.equal(h1.length, 64);
});

test('Token service signs and verifies access, challenge, and refresh tokens', () => {
    const fakeUser = {
        _id: '65a1b2c3d4e5f60718293a4b',
        email: 'farmer@agri.com',
        role: 'user',
        tokenVersion: 2
    };

    const access = signAccessToken(fakeUser);
    assert.equal(typeof access, 'string');
    assert.equal(access.split('.').length, 3);

    const challenge = signOtpChallengeToken(fakeUser, 'login_2fa');
    const decoded = verifyOtpChallengeToken(challenge, 'login_2fa');
    assert.equal(decoded.userId, fakeUser._id);
    assert.equal(decoded.tokenVersion, 2);

    assert.throws(() => verifyOtpChallengeToken(challenge, 'reset_password'));
    assert.throws(() => verifyOtpChallengeToken(access, 'login_2fa'));

    const rawRefresh = `${fakeUser._id}.${crypto.randomBytes(24).toString('hex')}`;
    const rh1 = hashRefreshToken(rawRefresh);
    const rh2 = hashRefreshToken(rawRefresh);
    assert.equal(constantTimeStringEqual(rh1, rh2), true);
    assert.equal(constantTimeStringEqual(rh1, '0'.repeat(64)), false);
});

test('SMTP email service validates config and supports dev fallback when explicitly enabled', async () => {
    const prevHost = process.env.SMTP_HOST;
    const prevUser = process.env.SMTP_USER;
    const prevPass = process.env.SMTP_PASS;
    const prevFallback = process.env.SMTP_DEV_FALLBACK;

    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    process.env.SMTP_DEV_FALLBACK = 'false';

    assert.equal(isSmtpConfigured(), false);
    await assert.rejects(
        () => sendOtpEmail({ to: 'farmer@agri.com', name: 'Farmer', code: '654321', purpose: 'verify_email' }),
        /SMTP email service is not configured/
    );

    process.env.SMTP_DEV_FALLBACK = 'true';
    const res = await sendOtpEmail({ to: 'farmer@agri.com', name: 'Farmer', code: '654321', purpose: 'verify_email' });
    assert.equal(res.devFallback, true);

    if (prevHost !== undefined) process.env.SMTP_HOST = prevHost;
    if (prevUser !== undefined) process.env.SMTP_USER = prevUser;
    if (prevPass !== undefined) process.env.SMTP_PASS = prevPass;
    if (prevFallback !== undefined) process.env.SMTP_DEV_FALLBACK = prevFallback;
    else delete process.env.SMTP_DEV_FALLBACK;
});
