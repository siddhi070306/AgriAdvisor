const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const nodemailer = require('nodemailer');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'integration_test_jwt_secret_key_32_plus_chars';
process.env.OTP_SECRET = 'integration_test_otp_secret_key_32_plus_chars';
process.env.SMTP_HOST = 'smtp.test.local';
process.env.SMTP_PORT = '587';
process.env.SMTP_USER = 'sender@test.local';
process.env.SMTP_PASS = 'test-app-password';

const sentEmails = [];
nodemailer.createTransport = () => ({
    sendMail: async (mailOptions) => {
        sentEmails.push(mailOptions);
        return { accepted: [mailOptions.to], messageId: `mock-${sentEmails.length}` };
    },
    verify: async () => true
});

const User = require('../models/User');
const OtpToken = require('../models/OtpToken');
const app = require('../index');

// In-memory store backing Mongoose model methods for isolated HTTP integration testing
const usersStore = new Map();
const otpStore = new Map();

function wrapUserDoc(raw) {
    if (!raw) return null;
    const doc = Object.assign(new User(raw), raw);
    doc.isModified = () => false;
    doc.save = async function () {
        const existing = usersStore.get(this.email);
        const bcrypt = require('bcryptjs');
        if (this.password && (!existing || existing.password !== this.password)) {
            if (!this.password.startsWith('$2')) {
                const salt = await bcrypt.genSalt(10);
                this.password = await bcrypt.hash(this.password, salt);
            }
        }
        const plain = {
            _id: this._id,
            googleId: this.googleId,
            email: this.email,
            password: this.password,
            name: this.name,
            picture: this.picture,
            farmInfo: this.farmInfo,
            role: this.role,
            isOnboarded: this.isOnboarded,
            isEmailVerified: this.isEmailVerified,
            twoFactorEnabled: this.twoFactorEnabled,
            failedLoginAttempts: this.failedLoginAttempts || 0,
            lockUntil: this.lockUntil || null,
            lastLoginAt: this.lastLoginAt,
            lastLoginIp: this.lastLoginIp,
            tokenVersion: this.tokenVersion || 0,
            refreshTokenHash: this.refreshTokenHash || null,
            refreshTokenExpiresAt: this.refreshTokenExpiresAt || null,
            isActive: this.isActive !== false
        };
        usersStore.set(this.email, plain);
        return this;
    };
    return doc;
}

User.findOne = (query) => {
    const exec = async () => {
        if (query.email) {
            return wrapUserDoc(usersStore.get(String(query.email).toLowerCase()));
        }
        if (query.$or) {
            for (const cond of query.$or) {
                if (cond.email && usersStore.has(cond.email)) return wrapUserDoc(usersStore.get(cond.email));
            }
        }
        return null;
    };
    const chain = {
        select: () => chain,
        then: (resolve, reject) => exec().then(resolve, reject)
    };
    return chain;
};

User.findById = (id) => {
    const exec = async () => {
        for (const u of usersStore.values()) {
            if (String(u._id) === String(id)) return wrapUserDoc(u);
        }
        return null;
    };
    const chain = {
        select: () => chain,
        then: (resolve, reject) => exec().then(resolve, reject)
    };
    return chain;
};

User.updateOne = async (filter, update) => {
    for (const u of usersStore.values()) {
        if (String(u._id) === String(filter._id) && update.$set) {
            Object.assign(u, update.$set);
        }
    }
};

User.prototype.save = async function () {
    const bcrypt = require('bcryptjs');
    if (this.password && !this.password.startsWith('$2')) {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
    }
    const plain = {
        _id: this._id,
        googleId: this.googleId,
        email: this.email,
        password: this.password,
        name: this.name,
        picture: this.picture,
        farmInfo: this.farmInfo,
        role: this.role,
        isOnboarded: this.isOnboarded,
        isEmailVerified: this.isEmailVerified,
        twoFactorEnabled: this.twoFactorEnabled,
        failedLoginAttempts: this.failedLoginAttempts || 0,
        lockUntil: this.lockUntil || null,
        lastLoginAt: this.lastLoginAt,
        lastLoginIp: this.lastLoginIp,
        tokenVersion: this.tokenVersion || 0,
        refreshTokenHash: this.refreshTokenHash || null,
        refreshTokenExpiresAt: this.refreshTokenExpiresAt || null,
        isActive: this.isActive !== false
    };
    usersStore.set(this.email, plain);
    return this;
};

function otpKey(email, purpose) {
    return `${String(email).toLowerCase()}::${purpose}`;
}

OtpToken.findOne = async ({ email, purpose }) => {
    const rec = otpStore.get(otpKey(email, purpose));
    if (!rec) return null;
    return {
        ...rec,
        save: async function () {
            otpStore.set(otpKey(this.email, this.purpose), { ...this });
        }
    };
};

OtpToken.findOneAndUpdate = async ({ email, purpose }, update) => {
    const key = otpKey(email, purpose);
    const rec = {
        _id: `${Date.now()}-${Math.random()}`,
        ...update
    };
    otpStore.set(key, rec);
    return rec;
};

OtpToken.deleteOne = async (filter) => {
    if (filter._id) {
        for (const [k, v] of otpStore.entries()) {
            if (v._id === filter._id) otpStore.delete(k);
        }
    } else if (filter.email && filter.purpose) {
        otpStore.delete(otpKey(filter.email, filter.purpose));
    }
};

function extractOtpFromLastEmail() {
    const last = sentEmails[sentEmails.length - 1];
    assert.ok(last, 'Expected an SMTP email to have been sent');
    const match = last.text.match(/Your 6-digit OTP code:\s*(\d{6})/);
    assert.ok(match, 'Expected 6-digit OTP in email body');
    return match[1];
}

const { Duplex, PassThrough } = require('node:stream');

function injectRequest(expressApp, { method = 'GET', path = '/', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const bodyBuf = body !== undefined ? Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) : null;

        const normalizedHeaders = {};
        for (const [k, v] of Object.entries(headers)) {
            normalizedHeaders[k.toLowerCase()] = v;
        }
        if (bodyBuf && !normalizedHeaders['content-length']) {
            normalizedHeaders['content-length'] = String(bodyBuf.length);
        }

        const chunks = [];
        const socket = new Duplex({
            read() {},
            write(chunk, _encoding, cb) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                cb();
            }
        });
        socket.remoteAddress = '127.0.0.1';
        socket.encrypted = false;

        const req = new PassThrough();
        req.method = method;
        req.url = path;
        req.headers = normalizedHeaders;
        req.httpVersion = '1.1';
        req.httpVersionMajor = 1;
        req.httpVersionMinor = 1;
        req.socket = socket;
        req.connection = socket;
        req.complete = false;
        req.on('end', () => {
            req.complete = true;
        });

        const res = new http.ServerResponse(req);
        res.assignSocket(socket);

        res.on('finish', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const sep = raw.indexOf('\r\n\r\n');
            const rawBody = sep !== -1 ? raw.slice(sep + 4) : raw;
            const outHeaders = res.getHeaders();
            resolve({
                status: res.statusCode,
                headers: {
                    get: (name) => {
                        const val = outHeaders[name.toLowerCase()];
                        return Array.isArray(val) ? val.join('; ') : val;
                    }
                },
                json: async () => JSON.parse(rawBody),
                text: async () => rawBody
            });
        });

        expressApp(req, res, (err) => {
            if (err) reject(err);
        });

        process.nextTick(() => {
            if (bodyBuf) req.push(bodyBuf);
            req.push(null);
        });
    });
}

test('Full end-to-end Auth, SMTP OTP, 2FA, Password Reset, and Route Security Integration', async () => {
    // 1. Security headers & unauthenticated route protection
    const rootRes = await injectRequest(app, { method: 'GET', path: '/' });
    assert.equal(rootRes.status, 200);
    assert.ok(rootRes.headers.get('x-content-type-options'), 'Helmet headers should be set');

    for (const [method, path] of [
        ['POST', '/api/community/post'],
        ['POST', '/api/posts'],
        ['POST', '/api/crops/seed'],
        ['POST', '/api/sync'],
        ['POST', '/api/tts'],
        ['GET', '/api/auth/me']
    ]) {
        const res = await injectRequest(app, {
            method,
            path,
            headers: { 'Content-Type': 'application/json' },
            body: method === 'POST' ? { content: 'hi', text: 'hi' } : undefined
        });
        assert.equal(res.status, 401, `${method} ${path} should require authentication`);
    }

    // 2. Legacy spoofable Google auth without idToken is rejected
    const spoofGoogle = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/google',
        headers: { 'Content-Type': 'application/json' },
        body: { googleId: 'fake', email: 'victim@agri.com', name: 'Attacker' }
    });
    assert.equal(spoofGoogle.status, 400);

    // 3. NoSQL injection query params rejected
    const nosqlRes = await injectRequest(app, { method: 'GET', path: '/api/trends?$where=1' });
    assert.equal(nosqlRes.status, 400);

    // 4. Weak password rejected on signup
    const weakSignup = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/signup',
        headers: { 'Content-Type': 'application/json' },
        body: { name: 'Farmer Ram', email: 'ram@agri.com', password: '123456' }
    });
    assert.equal(weakSignup.status, 400);

    // 5. Strong signup sends SMTP verification OTP and does NOT issue token yet
    const signupRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/signup',
        headers: { 'Content-Type': 'application/json' },
        body: { name: 'Farmer Ram', email: 'ram@agri.com', password: 'Farmer@2026!' }
    });
    assert.equal(signupRes.status, 201);
    const signupBody = await signupRes.json();
    assert.equal(signupBody.requiresOtp, true);
    assert.equal(signupBody.purpose, 'verify_email');
    assert.equal(signupBody.token, undefined);

    const verifyCode = extractOtpFromLastEmail();
    assert.equal(sentEmails[sentEmails.length - 1].to, 'ram@agri.com');

    // 6. Verify email OTP activates account and issues access token + HttpOnly refresh cookie
    const verifyEmailRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/verify-email',
        headers: { 'Content-Type': 'application/json' },
        body: { email: 'ram@agri.com', otp: verifyCode }
    });
    assert.equal(verifyEmailRes.status, 200);
    const verifyEmailBody = await verifyEmailRes.json();
    assert.ok(verifyEmailBody.token);
    assert.equal(verifyEmailBody.user.isEmailVerified, true);
    const setCookie = verifyEmailRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /agriadvisor_refresh_token=/);
    assert.match(setCookie, /HttpOnly/i);

    // 7. Non-admin user cannot call admin-only /api/crops/seed or /api/sync
    const seedRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/crops/seed',
        headers: { Authorization: `Bearer ${verifyEmailBody.token}` }
    });
    assert.equal(seedRes.status, 403);

    // 8. Verified password login completes directly without requiring OTP every login
    const loginRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/login',
        headers: { 'Content-Type': 'application/json' },
        body: { email: 'ram@agri.com', password: 'Farmer@2026!' }
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.requiresOtp, undefined);
    assert.ok(loginBody.token);
    const activeToken = loginBody.token;

    // 9. Forgot password & reset password via SMTP OTP revokes previous JWTs
    otpStore.clear();
    const forgotRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/forgot-password',
        headers: { 'Content-Type': 'application/json' },
        body: { email: 'ram@agri.com' }
    });
    assert.equal(forgotRes.status, 200);
    const resetCode = extractOtpFromLastEmail();

    const resetRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/reset-password',
        headers: { 'Content-Type': 'application/json' },
        body: {
            email: 'ram@agri.com',
            otp: resetCode,
            newPassword: 'NewFarmer@2026!'
        }
    });
    assert.equal(resetRes.status, 200);

    // Old token must now be rejected because tokenVersion was incremented
    const oldTokenMe = await injectRequest(app, {
        method: 'GET',
        path: '/api/auth/me',
        headers: { Authorization: `Bearer ${activeToken}` }
    });
    assert.equal(oldTokenMe.status, 401);

    // 10. Account lockout after 5 wrong password attempts
    for (let i = 0; i < 4; i += 1) {
        const fail = await injectRequest(app, {
            method: 'POST',
            path: '/api/auth/login',
            headers: { 'Content-Type': 'application/json' },
            body: { email: 'ram@agri.com', password: 'WrongPassword@1' }
        });
        assert.equal(fail.status, 401);
    }
    const fifthFail = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/login',
        headers: { 'Content-Type': 'application/json' },
        body: { email: 'ram@agri.com', password: 'WrongPassword@1' }
    });
    assert.equal(fifthFail.status, 423);

    // 11. Passwordless OTP login works when account is unlocked
    const storedRam = usersStore.get('ram@agri.com');
    storedRam.lockUntil = null;
    storedRam.failedLoginAttempts = 0;
    otpStore.clear();

    const reqLoginOtp = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/otp/request-login',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
        body: { email: 'ram@agri.com' }
    });
    assert.equal(reqLoginOtp.status, 200);
    const loginOtpCode = extractOtpFromLastEmail();

    const verifyLoginOtp = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/otp/verify-login',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
        body: { email: 'ram@agri.com', otp: loginOtpCode }
    });
    assert.equal(verifyLoginOtp.status, 200);
    const verifyLoginOtpBody = await verifyLoginOtp.json();
    assert.ok(verifyLoginOtpBody.token);

    // 12. Verify OTP rate limiter blocks excessive requests from the first IP (127.0.0.1 already used 5; 6-8 allowed, 9th returns 429)
    for (let i = 0; i < 3; i += 1) {
        const allowedRes = await injectRequest(app, {
            method: 'POST',
            path: '/api/auth/forgot-password',
            headers: { 'Content-Type': 'application/json' },
            body: { email: 'ram@agri.com' }
        });
        assert.equal(allowedRes.status, 200);
        otpStore.clear();
    }

    const rateLimitedRes = await injectRequest(app, {
        method: 'POST',
        path: '/api/auth/forgot-password',
        headers: { 'Content-Type': 'application/json' },
        body: { email: 'ram@agri.com' }
    });
    assert.equal(rateLimitedRes.status, 429);
});
