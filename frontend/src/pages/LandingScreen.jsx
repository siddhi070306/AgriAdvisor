import React, { useState, useEffect } from 'react';
import { motion as Motion } from 'framer-motion';
import {
    Mail,
    ArrowRight,
    Languages,
    Eye,
    EyeOff,
    Sprout,
    User,
    ShieldCheck,
    KeyRound,
    RefreshCw,
    Lock,
    CheckCircle2,
    AlertCircle
} from 'lucide-react';
import LandingImg from '../assets/landing 2.webp';
import HeroVideo from '../assets/hero-video.mp4';
import { useAuth } from '../context/AuthContext';
import GoogleLoginButton from '../components/GoogleLoginButton';
import { evaluatePasswordStrength } from '../utils/passwordStrength';
import '../styles/LandingScreen.css';

const PasswordStrengthMeter = ({ password, isEnglish }) => {
    if (!password) return null;
    const { checks, score, labelEn, labelMr, color } = evaluatePasswordStrength(password);

    const rules = [
        { ok: checks.minLength, en: '8+ chars', mr: '८+ अक्षरे' },
        { ok: checks.uppercase, en: 'A-Z', mr: 'मोठे अक्षर' },
        { ok: checks.lowercase, en: 'a-z', mr: 'लहान अक्षर' },
        { ok: checks.number, en: '0-9', mr: 'अंक' },
        { ok: checks.special, en: 'Symbol (!@#)', mr: 'चिन्ह (!@#)' }
    ];

    return (
        <div style={{ marginTop: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <div style={{ flex: 1, height: '6px', background: '#e5e7eb', borderRadius: '999px', overflow: 'hidden', marginRight: '10px' }}>
                    <div
                        style={{
                            width: `${(score / 5) * 100}%`,
                            height: '100%',
                            background: color,
                            transition: 'all 0.25s ease'
                        }}
                    />
                </div>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color }}>
                    {isEnglish ? labelEn : labelMr}
                </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {rules.map((r, idx) => (
                    <span
                        key={idx}
                        style={{
                            fontSize: '0.7rem',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: r.ok ? '#dcfce7' : '#f3f4f6',
                            color: r.ok ? '#15803d' : '#6b7280',
                            fontWeight: 600
                        }}
                    >
                        {r.ok ? '✓ ' : '• '}
                        {isEnglish ? r.en : r.mr}
                    </span>
                ))}
            </div>
        </div>
    );
};

const LandingScreen = ({ isDesktop }) => {
    const [view, setView] = useState('landing'); // 'landing', 'login', 'signup', 'otp_login', 'verify_otp', 'forgot_password'
    const [isEnglish, setIsEnglish] = useState(true);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [name, setName] = useState('');
    const [otp, setOtp] = useState('');
    const [otpPurpose, setOtpPurpose] = useState('verify_email'); // 'verify_email' | 'login_2fa' | 'login_otp' | 'reset_password'
    const [challengeToken, setChallengeToken] = useState('');
    const [resetStep, setResetStep] = useState('request'); // 'request' | 'confirm'
    const [resendCooldown, setResendCooldown] = useState(0);
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [infoMsg, setInfoMsg] = useState('');
    const [loading, setLoading] = useState(false);

    const {
        loginEmail,
        verify2fa,
        register,
        verifyEmailOtp,
        requestLoginOtp,
        verifyLoginOtp,
        resendOtp,
        forgotPassword,
        resetPassword
    } = useAuth();

    useEffect(() => {
        if (resendCooldown <= 0) return;
        const timer = setInterval(() => {
            setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [resendCooldown]);

    const switchView = (nextView) => {
        setView(nextView);
        setError('');
        setInfoMsg('');
        setOtp('');
        if (nextView === 'forgot_password') {
            setResetStep('request');
            setNewPassword('');
            setConfirmPassword('');
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');
        setInfoMsg('');
        setLoading(true);
        try {
            const result = await loginEmail(email, password);
            if (result?.requiresOtp) {
                setOtpPurpose(result.purpose || 'login_2fa');
                setChallengeToken(result.challengeToken || '');
                setResendCooldown(result.cooldownSeconds || 60);
                setInfoMsg(result.message || (isEnglish ? 'Enter the 6-digit OTP sent to your email.' : 'तुमच्या ईमेलवर पाठवलेला ६-अंकी OTP प्रविष्ट करा.'));
                setOtp('');
                setView('verify_otp');
            }
        } catch (err) {
            if (err?.data?.requiresOtp) {
                setOtpPurpose(err.data.purpose || 'verify_email');
                setChallengeToken(err.data.challengeToken || '');
                setResendCooldown(err.data.cooldownSeconds || 60);
                setInfoMsg(err.message);
                setOtp('');
                setView('verify_otp');
            } else {
                setError(err.message || 'Login failed');
            }
        } finally {
            setLoading(false);
        }
    };

    const handleSignup = async (e) => {
        e.preventDefault();
        setError('');
        setInfoMsg('');

        const strength = evaluatePasswordStrength(password);
        if (!strength.isValid) {
            setError(
                isEnglish
                    ? 'Please choose a stronger password (8+ chars with uppercase, lowercase, number, and symbol).'
                    : 'कृपया मजबूत पासवर्ड निवडा (८+ अक्षरे, मोठे व लहान अक्षर, अंक आणि चिन्ह).'
            );
            return;
        }

        setLoading(true);
        try {
            const result = await register(name, email, password);
            if (result?.requiresOtp) {
                setOtpPurpose('verify_email');
                setChallengeToken('');
                setResendCooldown(result.cooldownSeconds || 60);
                setInfoMsg(result.message || (isEnglish ? 'Verification OTP sent to your email.' : 'पडताळणी OTP तुमच्या ईमेलवर पाठवला आहे.'));
                setOtp('');
                setView('verify_otp');
            }
        } catch (err) {
            setError(err.message || 'Signup failed');
        } finally {
            setLoading(false);
        }
    };

    const handleRequestLoginOtp = async (e) => {
        e.preventDefault();
        setError('');
        setInfoMsg('');
        setLoading(true);
        try {
            const result = await requestLoginOtp(email);
            setOtpPurpose('login_otp');
            setChallengeToken('');
            setResendCooldown(result.cooldownSeconds || 60);
            setInfoMsg(result.message);
            setOtp('');
            setView('verify_otp');
        } catch (err) {
            setError(err.message || 'Failed to send login OTP');
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        setError('');
        setInfoMsg('');
        if (!/^\d{6}$/.test(otp.trim())) {
            setError(isEnglish ? 'Please enter the 6-digit OTP code.' : 'कृपया ६-अंकी OTP कोड प्रविष्ट करा.');
            return;
        }

        setLoading(true);
        try {
            if (otpPurpose === 'verify_email') {
                await verifyEmailOtp(email, otp.trim());
            } else if (otpPurpose === 'login_2fa') {
                await verify2fa(challengeToken, otp.trim());
            } else if (otpPurpose === 'login_otp') {
                await verifyLoginOtp(email, otp.trim());
            }
        } catch (err) {
            setError(err.message || 'OTP verification failed');
        } finally {
            setLoading(false);
        }
    };

    const handleResendOtp = async (purposeOverride) => {
        const activePurpose = purposeOverride || otpPurpose;
        if (resendCooldown > 0 || loading) return;
        setError('');
        setInfoMsg('');
        setLoading(true);
        try {
            const result = await resendOtp({
                email,
                purpose: activePurpose,
                challengeToken: activePurpose === 'login_2fa' ? challengeToken : undefined
            });
            setResendCooldown(result.cooldownSeconds || 60);
            setInfoMsg(result.message || (isEnglish ? 'A new OTP has been sent to your email.' : 'तुमच्या ईमेलवर नवीन OTP पाठवला आहे.'));
        } catch (err) {
            if (err?.data?.retryAfterSeconds) {
                setResendCooldown(err.data.retryAfterSeconds);
            }
            setError(err.message || 'Could not resend OTP');
        } finally {
            setLoading(false);
        }
    };

    const handleForgotPasswordSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setInfoMsg('');

        if (resetStep === 'request') {
            setLoading(true);
            try {
                const res = await forgotPassword(email);
                setResendCooldown(res.cooldownSeconds || 60);
                setInfoMsg(res.message);
                setResetStep('confirm');
            } catch (err) {
                setError(err.message || 'Failed to send reset OTP');
            } finally {
                setLoading(false);
            }
            return;
        }

        if (!/^\d{6}$/.test(otp.trim())) {
            setError(isEnglish ? 'Enter the 6-digit reset OTP.' : '६-अंकी रीसेट OTP प्रविष्ट करा.');
            return;
        }
        const strength = evaluatePasswordStrength(newPassword);
        if (!strength.isValid) {
            setError(isEnglish ? 'New password does not meet strength requirements.' : 'नवीन पासवर्ड सुरक्षा अटी पूर्ण करत नाही.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError(isEnglish ? 'Passwords do not match.' : 'पासवर्ड जुळत नाहीत.');
            return;
        }

        setLoading(true);
        try {
            const res = await resetPassword({ email, otp: otp.trim(), newPassword });
            setPassword('');
            setNewPassword('');
            setConfirmPassword('');
            setOtp('');
            setView('login');
            setInfoMsg(res.message || (isEnglish ? 'Password reset successful! Sign in below.' : 'पासवर्ड यशस्वीरित्या रीसेट झाला! खाली साइन इन करा.'));
        } catch (err) {
            setError(err.message || 'Password reset failed');
        } finally {
            setLoading(false);
        }
    };

    // Landing Page View
    if (view === 'landing') {
        return (
            <Motion.div
                key="landing"
                initial={{ opacity: 1 }}
                exit={{ opacity: isDesktop ? 1 : 0 }}
                transition={{ duration: 0.3 }}
                className="landing-page"
            >
                <video
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="hero-video"
                >
                    <source src={HeroVideo} type="video/mp4" />
                </video>
                <div className="hero-dark-overlay"></div>

                {/* Top Navbar */}
                <nav className="landing-navbar">
                    <div className="nav-container-landing">
                        <div className="nav-left-landing">
                            <div className="landing-brand">
                                <Sprout size={28} className="leaf-logo-landing" />
                                <span className="brand-name-landing">AgriAdvisor</span>
                            </div>
                        </div>

                        <div className="nav-right-landing">
                            <div className="landing-lang-toggle-container">
                                <button
                                    className="lang-toggle-landing-minimal"
                                    onClick={() => setIsEnglish(!isEnglish)}
                                >
                                    {isEnglish ? 'मराठी' : 'English'}
                                </button>
                            </div>
                        </div>
                    </div>
                </nav>

                <Motion.div
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.8 }}
                    className="hero-content-overlay"
                >
                    <h1 className="hero-title-main">AGRI-ADVISOR</h1>
                    <p className="hero-subtitle-sub">{isEnglish ? 'SMART AGRICULTURE • DATA-DRIVEN DECISIONS' : 'स्मार्ट कृषी • डेटा-चालित निर्णय'}</p>

                    <button
                        onClick={() => switchView('login')}
                        className="hero-discover-btn"
                    >
                        {isEnglish ? 'DISCOVER' : 'शोध घ्या'}
                    </button>
                </Motion.div>
            </Motion.div>
        );
    }

    const getHeaderContent = () => {
        if (view === 'signup') {
            return {
                icon: <Sprout size={40} color="var(--primary)" />,
                title: isEnglish ? 'Create Secure Account' : 'सुरक्षित खाते तयार करा',
                subtitle: isEnglish ? 'Verified via email OTP for your farm safety' : 'तुमच्या शेताच्या सुरक्षिततेसाठी ईमेल OTP द्वारे पडताळणी'
            };
        }
        if (view === 'otp_login') {
            return {
                icon: <KeyRound size={38} color="var(--primary)" />,
                title: isEnglish ? 'Sign In with Email OTP' : 'ईमेल OTP ने साइन इन करा',
                subtitle: isEnglish ? 'Receive a one-time 6-digit code via email' : 'ईमेलद्वारे एक-वेळचा ६-अंकी कोड मिळवा'
            };
        }
        if (view === 'verify_otp') {
            const titles = {
                verify_email: isEnglish ? 'Verify Your Email' : 'तुमचा ईमेल सत्यापित करा',
                login_2fa: isEnglish ? 'Two-Factor Verification' : 'दोन-टप्पे पडताळणी (2FA)',
                login_otp: isEnglish ? 'Enter Login OTP' : 'लॉगिन OTP प्रविष्ट करा'
            };
            return {
                icon: <ShieldCheck size={40} color="var(--primary)" />,
                title: titles[otpPurpose] || titles.verify_email,
                subtitle: isEnglish
                    ? `Enter the 6-digit code sent to ${email}`
                    : `${email} वर पाठवलेला ६-अंकी कोड प्रविष्ट करा`
            };
        }
        if (view === 'forgot_password') {
            return {
                icon: <Lock size={38} color="var(--primary)" />,
                title: isEnglish ? 'Reset Password' : 'पासवर्ड रीसेट करा',
                subtitle: resetStep === 'request'
                    ? (isEnglish ? 'We will send a 6-digit OTP to your registered email' : 'आम्ही तुमच्या नोंदणीकृत ईमेलवर ६-अंकी OTP पाठवू')
                    : (isEnglish ? `Verify OTP sent to ${email} and set a strong password` : `${email} वर पाठवलेला OTP तपासा आणि मजबूत पासवर्ड सेट करा`)
            };
        }
        return {
            icon: <Sprout size={40} color="var(--primary)" />,
            title: isEnglish ? 'Sign In' : 'साइन इन करा',
            subtitle: isEnglish ? 'Enter your credentials to access your account' : 'तुमच्या खात्यात प्रवेश करण्यासाठी तुमची माहिती प्रविष्ट करा'
        };
    };

    const header = getHeaderContent();

    return (
        <Motion.div
            key="auth-container"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="login-container"
        >
            {/* Left Side - Hero Image (Desktop Only) */}
            {isDesktop && (
                <Motion.div
                    className="login-hero"
                    initial={{ x: 0 }}
                    animate={{ x: 0 }}
                    style={{
                        backgroundImage: `linear-gradient(rgba(46, 125, 50, 0.72), rgba(27, 94, 32, 0.85)), url(${LandingImg})`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                    }}
                >
                    <div className="hero-content">
                        <Motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.8, delay: 0.2 }}
                        >
                            <h2 className="hero-title">
                                {isEnglish ? 'Welcome to AgriAdvisor' : 'AgriAdvisor मध्ये आपले स्वागत आहे'}
                            </h2>
                            <p className="hero-subtitle">
                                {isEnglish
                                    ? 'Get personalized insights and expert guidance for your farm'
                                    : 'तुमच्या शेतासाठी वैयक्तिक माहिती आणि तज्ञ मार्गदर्शन मिळवा'}
                            </p>
                            <div className="hero-features">
                                <div className="feature-item">✓ {isEnglish ? 'OTP Verified Accounts & Recovery' : 'OTP द्वारे सत्यापित खाते आणि रिकव्हरी'}</div>
                                <div className="feature-item">✓ {isEnglish ? 'Personalized Crop Plans' : 'वैयक्तिक पीक योजना'}</div>
                                <div className="feature-item">✓ {isEnglish ? 'Encrypted Farm Data' : 'एन्क्रिप्टेड शेत डेटा'}</div>
                                <div className="feature-item">✓ {isEnglish ? 'Connect with Experts' : 'तज्ञांशी संपर्क साधा'}</div>
                            </div>
                        </Motion.div>
                    </div>
                </Motion.div>
            )}

            {/* Right Side - Auth Form */}
            <div className="login-form-container">
                <Motion.div
                    initial={{ opacity: 0, x: isDesktop ? 100 : 0, y: isDesktop ? 0 : 20 }}
                    animate={{ opacity: 1, x: 0, y: 0 }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="login-form-wrapper"
                >
                    {/* Language Toggle */}
                    <div className="language-toggle-container">
                        <button
                            type="button"
                            className="language-toggle-btn"
                            onClick={() => setIsEnglish(!isEnglish)}
                        >
                            <Languages size={18} />
                            <span>{isEnglish ? 'मराठी' : 'English'}</span>
                        </button>
                    </div>

                    <div className="login-header">
                        <div className="logo-container">
                            {header.icon}
                        </div>
                        <h2 className="login-title">{header.title}</h2>
                        <p className="login-subtitle">{header.subtitle}</p>
                    </div>

                    {error && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center', backgroundColor: '#fee2e2', color: '#dc2626', padding: '12px', borderRadius: '10px', marginBottom: '18px', fontSize: '0.88rem', textAlign: 'center', border: '1px solid #fecaca' }}>
                            <AlertCircle size={18} style={{ flexShrink: 0 }} />
                            <span>{error}</span>
                        </div>
                    )}

                    {infoMsg && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center', backgroundColor: '#dcfce7', color: '#15803d', padding: '12px', borderRadius: '10px', marginBottom: '18px', fontSize: '0.88rem', textAlign: 'center', border: '1px solid #bbf7d0' }}>
                            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                            <span>{infoMsg}</span>
                        </div>
                    )}

                    {/* View: Login or Signup */}
                    {(view === 'login' || view === 'signup') && (
                        <form className="login-form" onSubmit={view === 'login' ? handleLogin : handleSignup}>
                            {view === 'signup' && (
                                <div className="form-group">
                                    <label className="form-label">
                                        {isEnglish ? 'Full Name' : 'पूर्ण नाव'}
                                    </label>
                                    <div className="input-wrapper">
                                        <User size={20} className="input-icon" />
                                        <input
                                            type="text"
                                            className="form-input"
                                            placeholder={isEnglish ? 'Enter your full name' : 'तुमचे पूर्ण नाव प्रविष्ट करा'}
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                            minLength={2}
                                            maxLength={80}
                                            required
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="form-group">
                                <label className="form-label">
                                    {isEnglish ? 'Email Address' : 'ईमेल पत्ता'}
                                </label>
                                <div className="input-wrapper">
                                    <Mail size={20} className="input-icon" />
                                    <input
                                        type="email"
                                        className="form-input"
                                        placeholder={isEnglish ? 'Enter your email' : 'तुमचा ईमेल प्रविष्ट करा'}
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        autoComplete="email"
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">
                                    {isEnglish ? 'Password' : 'पासवर्ड'}
                                </label>
                                <div className="input-wrapper">
                                    <Lock size={20} className="input-icon" />
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        className="form-input"
                                        placeholder={isEnglish ? 'Enter your password' : 'तुमचा पासवर्ड प्रविष्ट करा'}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        style={{ paddingRight: '45px' }}
                                        autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                                        required
                                        minLength={view === 'signup' ? 8 : 1}
                                    />
                                    <button
                                        type="button"
                                        className="password-toggle"
                                        onClick={() => setShowPassword(!showPassword)}
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                    >
                                        {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                                    </button>
                                </div>
                                {view === 'signup' && <PasswordStrengthMeter password={password} isEnglish={isEnglish} />}
                            </div>

                            {view === 'login' && (
                                <div className="form-options" style={{ justifyContent: 'flex-end' }}>
                                    <button
                                        type="button"
                                        className="forgot-password"
                                        onClick={() => switchView('forgot_password')}
                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                                    >
                                        {isEnglish ? 'Forgot Password?' : 'पासवर्ड विसरलात?'}
                                    </button>
                                </div>
                            )}

                            <button type="submit" className="submit-btn" disabled={loading}>
                                {loading
                                    ? (isEnglish ? 'Securing session...' : 'प्रक्रिया सुरू आहे...')
                                    : (view === 'login'
                                        ? (isEnglish ? 'Sign In' : 'साइन इन करा')
                                        : (isEnglish ? 'Sign Up & Send OTP' : 'नोंदणी करा आणि OTP पाठवा'))}
                                <ArrowRight size={20} />
                            </button>
                        </form>
                    )}

                    {/* View: Passwordless Email OTP Login Request */}
                    {view === 'otp_login' && (
                        <form className="login-form" onSubmit={handleRequestLoginOtp}>
                            <div className="form-group">
                                <label className="form-label">
                                    {isEnglish ? 'Registered Email Address' : 'नोंदणीकृत ईमेल पत्ता'}
                                </label>
                                <div className="input-wrapper">
                                    <Mail size={20} className="input-icon" />
                                    <input
                                        type="email"
                                        className="form-input"
                                        placeholder={isEnglish ? 'Enter your email' : 'तुमचा ईमेल प्रविष्ट करा'}
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                    />
                                </div>
                            </div>
                            <button type="submit" className="submit-btn" disabled={loading}>
                                {loading ? (isEnglish ? 'Sending OTP...' : 'OTP पाठवत आहे...') : (isEnglish ? 'Send Login OTP' : 'लॉगिन OTP पाठवा')}
                                <ArrowRight size={20} />
                            </button>
                            <button
                                type="button"
                                onClick={() => switchView('login')}
                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.9rem', textDecoration: 'underline' }}
                            >
                                {isEnglish ? '← Back to Password Sign In' : '← पासवर्ड साइन इनवर परत जा'}
                            </button>
                        </form>
                    )}

                    {/* View: Verify 6-Digit SMTP OTP */}
                    {view === 'verify_otp' && (
                        <form className="login-form" onSubmit={handleVerifyOtp}>
                            <div className="form-group">
                                <label className="form-label">
                                    {isEnglish ? '6-Digit Verification Code' : '६-अंकी पडताळणी कोड'}
                                </label>
                                <div className="input-wrapper">
                                    <KeyRound size={20} className="input-icon" />
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="one-time-code"
                                        className="form-input"
                                        placeholder="000000"
                                        value={otp}
                                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                        maxLength={6}
                                        style={{ letterSpacing: '0.45em', fontWeight: 800, fontSize: '1.25rem', textAlign: 'center', paddingLeft: '16px' }}
                                        required
                                    />
                                </div>
                            </div>

                            <button type="submit" className="submit-btn" disabled={loading || otp.length !== 6}>
                                {loading ? (isEnglish ? 'Verifying...' : 'तपासत आहे...') : (isEnglish ? 'Verify & Continue' : 'सत्यापित करा आणि पुढे जा')}
                                <ShieldCheck size={20} />
                            </button>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                                <button
                                    type="button"
                                    onClick={() => handleResendOtp()}
                                    disabled={resendCooldown > 0 || loading}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        background: 'none',
                                        border: 'none',
                                        color: resendCooldown > 0 ? '#9ca3af' : 'var(--primary)',
                                        fontWeight: 700,
                                        cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                                        fontSize: '0.88rem'
                                    }}
                                >
                                    <RefreshCw size={15} />
                                    {resendCooldown > 0
                                        ? (isEnglish ? `Resend OTP in ${resendCooldown}s` : `${resendCooldown} सेकंदात पुन्हा पाठवा`)
                                        : (isEnglish ? 'Resend OTP' : 'OTP पुन्हा पाठवा')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => switchView('login')}
                                    style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.88rem', textDecoration: 'underline' }}
                                >
                                    {isEnglish ? 'Change account' : 'खाते बदला'}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* View: Forgot Password via SMTP OTP */}
                    {view === 'forgot_password' && (
                        <form className="login-form" onSubmit={handleForgotPasswordSubmit}>
                            <div className="form-group">
                                <label className="form-label">
                                    {isEnglish ? 'Email Address' : 'ईमेल पत्ता'}
                                </label>
                                <div className="input-wrapper">
                                    <Mail size={20} className="input-icon" />
                                    <input
                                        type="email"
                                        className="form-input"
                                        placeholder={isEnglish ? 'Enter your registered email' : 'तुमचा नोंदणीकृत ईमेल प्रविष्ट करा'}
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        disabled={resetStep === 'confirm'}
                                        required
                                    />
                                </div>
                            </div>

                            {resetStep === 'confirm' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label">
                                            {isEnglish ? '6-Digit Reset OTP' : '६-अंकी रीसेट OTP'}
                                        </label>
                                        <div className="input-wrapper">
                                            <KeyRound size={20} className="input-icon" />
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                className="form-input"
                                                placeholder="000000"
                                                value={otp}
                                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                                maxLength={6}
                                                style={{ letterSpacing: '0.4em', fontWeight: 700, textAlign: 'center', paddingLeft: '16px' }}
                                                required
                                            />
                                        </div>
                                    </div>

                                    <div className="form-group">
                                        <label className="form-label">
                                            {isEnglish ? 'New Strong Password' : 'नवीन मजबूत पासवर्ड'}
                                        </label>
                                        <div className="input-wrapper">
                                            <Lock size={20} className="input-icon" />
                                            <input
                                                type={showPassword ? 'text' : 'password'}
                                                className="form-input"
                                                placeholder={isEnglish ? 'Create a strong password' : 'मजबूत पासवर्ड तयार करा'}
                                                value={newPassword}
                                                onChange={(e) => setNewPassword(e.target.value)}
                                                style={{ paddingRight: '45px' }}
                                                required
                                            />
                                            <button
                                                type="button"
                                                className="password-toggle"
                                                onClick={() => setShowPassword(!showPassword)}
                                            >
                                                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                                            </button>
                                        </div>
                                        <PasswordStrengthMeter password={newPassword} isEnglish={isEnglish} />
                                    </div>

                                    <div className="form-group">
                                        <label className="form-label">
                                            {isEnglish ? 'Confirm New Password' : 'नवीन पासवर्डची पुष्टी करा'}
                                        </label>
                                        <div className="input-wrapper">
                                            <Lock size={20} className="input-icon" />
                                            <input
                                                type={showPassword ? 'text' : 'password'}
                                                className="form-input"
                                                placeholder={isEnglish ? 'Re-enter new password' : 'नवीन पासवर्ड पुन्हा प्रविष्ट करा'}
                                                value={confirmPassword}
                                                onChange={(e) => setConfirmPassword(e.target.value)}
                                                required
                                            />
                                        </div>
                                    </div>
                                </>
                            )}

                            <button type="submit" className="submit-btn" disabled={loading}>
                                {loading
                                    ? (isEnglish ? 'Processing...' : 'प्रक्रिया सुरू आहे...')
                                    : (resetStep === 'request'
                                        ? (isEnglish ? 'Send Reset OTP' : 'रीसेट OTP पाठवा')
                                        : (isEnglish ? 'Reset Password' : 'पासवर्ड रीसेट करा'))}
                                <ArrowRight size={20} />
                            </button>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                {resetStep === 'confirm' ? (
                                    <button
                                        type="button"
                                        onClick={() => handleResendOtp('reset_password')}
                                        disabled={resendCooldown > 0 || loading}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: resendCooldown > 0 ? '#9ca3af' : 'var(--primary)',
                                            fontWeight: 700,
                                            cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                                            fontSize: '0.88rem'
                                        }}
                                    >
                                        {resendCooldown > 0
                                            ? (isEnglish ? `Resend in ${resendCooldown}s` : `${resendCooldown}s मध्ये पुन्हा पाठवा`)
                                            : (isEnglish ? 'Resend Reset OTP' : 'रीसेट OTP पुन्हा पाठवा')}
                                    </button>
                                ) : <span />}
                                <button
                                    type="button"
                                    onClick={() => switchView('login')}
                                    style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.88rem', textDecoration: 'underline' }}
                                >
                                    {isEnglish ? '← Back to Sign In' : '← साइन इनवर परत जा'}
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Google Sign-In Option (Login & Signup views) */}
                    {(view === 'login' || view === 'signup') && (
                        <div style={{ marginTop: '20px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', margin: '16px 0', gap: '12px' }}>
                                <div style={{ flex: 1, height: '1px', background: '#e5e7eb' }}></div>
                                <span style={{ fontSize: '0.8rem', color: '#9ca3af', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                    {isEnglish ? 'OR' : 'किंवा'}
                                </span>
                                <div style={{ flex: 1, height: '1px', background: '#e5e7eb' }}></div>
                            </div>
                            <GoogleLoginButton
                                onSuccess={() => setLoading(false)}
                                onError={(err) => {
                                    setError(err.message || (isEnglish ? 'Google Login Failed' : 'Google लॉगिन अयशस्वी'));
                                    setLoading(false);
                                }}
                            />
                        </div>
                    )}

                    {/* Toggle between Login/Signup */}
                    {(view === 'login' || view === 'signup') && (
                        <div className="signup-link">
                            <span>
                                {view === 'login'
                                    ? (isEnglish ? "Don't have an account?" : 'खाते नाही?')
                                    : (isEnglish ? 'Already have an account?' : 'आधीच खाते आहे?')}
                            </span>
                            <a href="#" onClick={(e) => { e.preventDefault(); switchView(view === 'login' ? 'signup' : 'login'); }}>
                                {view === 'login' ? (isEnglish ? 'Sign Up' : 'नोंदणी करा') : (isEnglish ? 'Sign In' : 'साइन इन करा')}
                            </a>
                        </div>
                    )}

                    {/* Back to Landing */}
                    <div style={{ textAlign: 'center', marginTop: '16px' }}>
                        <button
                            type="button"
                            onClick={() => switchView('landing')}
                            style={{
                                background: 'none',
                                border: 'none',
                                color: 'var(--text-muted)',
                                cursor: 'pointer',
                                fontSize: '0.9rem',
                                textDecoration: 'underline'
                            }}
                        >
                            {isEnglish ? '← Back to Home' : '← होम वर परत जा'}
                        </button>
                    </div>
                </Motion.div>
            </div>
        </Motion.div>
    );
};

export default LandingScreen;
