const mongoose = require('mongoose');

const OTP_PURPOSES = ['verify_email', 'login_2fa', 'login_otp', 'reset_password'];

const otpTokenSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        lowercase: true,
        trim: true
    },
    purpose: {
        type: String,
        required: true,
        enum: OTP_PURPOSES
    },
    codeHash: {
        type: String,
        required: true
    },
    attempts: {
        type: Number,
        default: 0
    },
    maxAttempts: {
        type: Number,
        default: 5
    },
    sendCount: {
        type: Number,
        default: 1
    },
    lastSentAt: {
        type: Date,
        default: Date.now
    },
    expiresAt: {
        type: Date,
        required: true
    },
    requestedIp: {
        type: String
    }
}, {
    timestamps: true
});

// One active OTP per email + purpose
otpTokenSchema.index({ email: 1, purpose: 1 }, { unique: true });

// Automatically remove expired OTP documents in MongoDB
otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('OtpToken', otpTokenSchema);
module.exports.OTP_PURPOSES = OTP_PURPOSES;
