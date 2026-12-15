const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

const userSchema = new mongoose.Schema({
    googleId: {
        type: String,
        unique: true,
        sparse: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
        index: true
    },
    password: {
        type: String,
        select: false,
        required: function () {
            return !this.googleId; // Password required if not Google login
        }
    },
    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 80
    },
    picture: {
        type: String
    },
    farmInfo: {
        farmName: { type: String, trim: true, maxlength: 100 },
        location: { type: String, trim: true, maxlength: 120 },
        farmSize: Number,
        farmSizeUnit: {
            type: String,
            enum: ['acres', 'hectares', 'guntha'],
            default: 'acres'
        },
        mainCrops: [String],
        soilType: { type: String, trim: true, maxlength: 60 },
        irrigation: Boolean,
        plantingSeason: { type: String, trim: true, maxlength: 60 }
    },
    role: {
        type: String,
        enum: ['user', 'admin'],
        default: 'user'
    },
    isOnboarded: {
        type: Boolean,
        default: false
    },
    isEmailVerified: {
        type: Boolean,
        default: false
    },
    twoFactorEnabled: {
        type: Boolean,
        default: false
    },
    failedLoginAttempts: {
        type: Number,
        default: 0,
        select: false
    },
    lockUntil: {
        type: Date,
        default: null,
        select: false
    },
    lastLoginAt: {
        type: Date
    },
    lastLoginIp: {
        type: String,
        select: false
    },
    passwordChangedAt: {
        type: Date,
        select: false
    },
    tokenVersion: {
        type: Number,
        default: 0
    },
    refreshTokenHash: {
        type: String,
        default: null,
        select: false
    },
    refreshTokenExpiresAt: {
        type: Date,
        default: null,
        select: false
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, {
    timestamps: true,
    toJSON: {
        transform: function (_doc, ret) {
            delete ret.password;
            delete ret.refreshTokenHash;
            delete ret.refreshTokenExpiresAt;
            delete ret.failedLoginAttempts;
            delete ret.lockUntil;
            delete ret.lastLoginIp;
            delete ret.__v;
            return ret;
        }
    }
});

// Hash password before saving with stronger cost factor (12)
userSchema.pre('save', async function () {
    if (!this.isModified('password') || !this.password) return;

    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    this.passwordChangedAt = new Date();
});

// Compare candidate password against stored hash
userSchema.methods.comparePassword = async function (candidatePassword) {
    if (!this.password || !candidatePassword) return false;
    return bcrypt.compare(candidatePassword, this.password);
};

// Check whether account is currently locked due to failed logins
userSchema.methods.isLocked = function () {
    return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

// Increment failed login attempts and lock account after threshold
userSchema.methods.incrementLoginAttempts = async function () {
    // Reset expired lock
    if (this.lockUntil && this.lockUntil.getTime() <= Date.now()) {
        this.failedLoginAttempts = 1;
        this.lockUntil = null;
    } else {
        this.failedLoginAttempts = (this.failedLoginAttempts || 0) + 1;
        if (this.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
            this.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        }
    }
    await this.save();
};

// Reset failed login counter after successful auth
userSchema.methods.resetLoginAttempts = async function () {
    if (this.failedLoginAttempts > 0 || this.lockUntil) {
        this.failedLoginAttempts = 0;
        this.lockUntil = null;
        await this.save();
    }
};

module.exports = mongoose.model('User', userSchema);
module.exports.MAX_FAILED_ATTEMPTS = MAX_FAILED_ATTEMPTS;
module.exports.LOCK_DURATION_MS = LOCK_DURATION_MS;
