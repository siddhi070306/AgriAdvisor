import React, { useState } from 'react';
import {
    Bell,
    Moon,
    Sun,
    ChevronRight,
    LogOut,
    Languages,
    ShieldCheck,
    Lock,
    Smartphone,
    CheckCircle2,
    AlertCircle
} from 'lucide-react';
import { motion as Motion } from 'framer-motion';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { evaluatePasswordStrength } from '../utils/passwordStrength';
import '../styles/SettingsScreen.css';

const SettingsScreen = ({ isDarkMode, toggleTheme, isEnglish, onLogout }) => {
    const { toggleLanguage } = useLanguage();
    const { user, changePassword, logout, logoutAllDevices } = useAuth();
    const lang = isEnglish ? 'en' : 'mr';

    const [showChangePassword, setShowChangePassword] = useState(false);
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [secBusy, setSecBusy] = useState(false);
    const [secError, setSecError] = useState('');
    const [secSuccess, setSecSuccess] = useState('');

    const settings = [
        {
            id: 'language',
            icon: Languages,
            label_mr: 'English / Marathi',
            label_en: 'English / Marathi',
            color: '#4CAF50',
            onClick: toggleLanguage
        },
        {
            id: 'notifications',
            icon: Bell,
            label_mr: 'सूचना',
            label_en: 'Notifications',
            color: '#FF9800'
        },
        {
            id: 'theme',
            icon: isDarkMode ? Sun : Moon,
            label_mr: isDarkMode ? 'लाईट मोड' : 'डार्क मोड',
            label_en: isDarkMode ? 'Light Mode' : 'Dark Mode',
            isToggle: true,
            onClick: toggleTheme,
            color: isDarkMode ? '#FFD54F' : '#607D8B'
        }
    ];

    const handleChangePassword = async (e) => {
        e.preventDefault();
        setSecError('');
        setSecSuccess('');

        const strength = evaluatePasswordStrength(newPassword);
        if (!strength.isValid) {
            setSecError(
                lang === 'en'
                    ? 'New password must be 8+ chars with uppercase, lowercase, number, and symbol.'
                    : 'नवीन पासवर्ड किमान ८ अक्षरांचा असावा आणि त्यात मोठे अक्षर, लहान अक्षर, अंक व चिन्ह असावे.'
            );
            return;
        }
        if (newPassword !== confirmPassword) {
            setSecError(lang === 'en' ? 'Passwords do not match' : 'पासवर्ड जुळत नाहीत');
            return;
        }

        setSecBusy(true);
        try {
            const res = await changePassword({ currentPassword, newPassword });
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            setShowChangePassword(false);
            setSecSuccess(res.message || (lang === 'en' ? 'Password updated successfully' : 'पासवर्ड यशस्वीरित्या बदलला'));
        } catch (err) {
            setSecError(err.message);
        } finally {
            setSecBusy(false);
        }
    };

    const handleLogout = async () => {
        await logout();
        if (onLogout) onLogout();
    };

    const handleLogoutAll = async () => {
        setSecBusy(true);
        try {
            await logoutAllDevices();
            if (onLogout) onLogout();
        } finally {
            setSecBusy(false);
        }
    };

    const inputStyle = {
        width: '100%',
        padding: '10px 12px',
        borderRadius: '10px',
        border: isDarkMode ? '1px solid #4b5563' : '1px solid #d1d5db',
        background: isDarkMode ? '#111827' : 'white',
        color: isDarkMode ? '#f9fafb' : '#111827',
        fontSize: '0.9rem'
    };

    return (
        <Motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            style={{
                width: '100%',
                margin: '0 auto',
                padding: '20px'
            }}
        >
            <div style={{
                background: isDarkMode ? '#111827' : 'white',
                borderRadius: '24px',
                padding: '24px',
                boxShadow: isDarkMode ? '0 10px 30px rgba(0,0,0,0.5)' : '0 10px 30px rgba(0,0,0,0.06)',
                border: isDarkMode ? '1px solid #374151' : '1px solid #f0f0f0',
                width: '100%',
                color: isDarkMode ? '#f3f4f6' : '#111827'
            }}>
                <div style={{ marginBottom: '32px' }}>
                    <h1 className="marathi" style={{ fontSize: '1.75rem', color: isDarkMode ? '#fff' : 'var(--primary-dark)', marginBottom: '4px' }}>
                        {lang === 'en' ? 'Settings' : 'सेटिंग्ज'}
                    </h1>
                    <p className="english-sub" style={{ fontSize: '1rem', color: isDarkMode ? '#9ca3af' : 'var(--text-muted)' }}>
                        {lang === 'en' ? 'Manage your preferences & account security' : 'तुमच्या आवडीनिवडी आणि खाते सुरक्षा व्यवस्थापित करा'}
                    </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {settings.map((item) => (
                        <div
                            key={item.id}
                            onClick={item.onClick}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '16px',
                                background: isDarkMode ? '#1f2937' : '#f9fafb',
                                borderRadius: '18px',
                                cursor: 'pointer',
                                border: isDarkMode ? '1px solid #374151' : '1px solid #f0f0f0',
                                transition: 'all 0.2s ease'
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                <div style={{
                                    background: `${item.color}20`,
                                    padding: '10px',
                                    borderRadius: '12px',
                                    color: item.color,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <item.icon size={20} />
                                </div>
                                <div>
                                    <div className="marathi" style={{ fontSize: '1rem', fontWeight: 700, color: isDarkMode ? '#fff' : 'var(--text-main)' }}>
                                        {lang === 'en' ? item.label_en : item.label_mr}
                                    </div>
                                    <div className="english-sub" style={{ fontSize: '0.75rem', color: isDarkMode ? '#9ca3af' : 'var(--text-muted)' }}>
                                        {lang === 'en' ? item.label_mr : item.label_en}
                                    </div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {item.isToggle ? (
                                    <div style={{
                                        width: '44px',
                                        height: '24px',
                                        background: isDarkMode ? 'var(--primary)' : '#d1d5db',
                                        borderRadius: '12px',
                                        position: 'relative',
                                        transition: 'all 0.3s'
                                    }}>
                                        <div style={{
                                            width: '18px',
                                            height: '18px',
                                            background: 'white',
                                            borderRadius: '50%',
                                            position: 'absolute',
                                            top: '3px',
                                            left: isDarkMode ? '23px' : '3px',
                                            transition: 'all 0.3s'
                                        }} />
                                    </div>
                                ) : (
                                    <ChevronRight size={18} color={isDarkMode ? '#4b5563' : '#cbd5e1'} />
                                )}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Account Security Section */}
                <div style={{ marginTop: '28px', paddingTop: '24px', borderTop: isDarkMode ? '1px solid #374151' : '1px solid #e5e7eb' }}>
                    <h2 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <ShieldCheck size={20} color="#16a34a" />
                        <span>{lang === 'en' ? 'Account Security' : 'खाते सुरक्षा'}</span>
                    </h2>

                    {secError && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#fee2e2', color: '#dc2626', padding: '10px 12px', borderRadius: '10px', marginBottom: '12px', fontSize: '0.85rem' }}>
                            <AlertCircle size={16} />
                            <span>{secError}</span>
                        </div>
                    )}
                    {secSuccess && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#dcfce7', color: '#15803d', padding: '10px 12px', borderRadius: '10px', marginBottom: '12px', fontSize: '0.85rem' }}>
                            <CheckCircle2 size={16} />
                            <span>{secSuccess}</span>
                        </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {/* Change Password */}
                        <div
                            onClick={() => setShowChangePassword((v) => !v)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '16px',
                                background: isDarkMode ? '#1f2937' : '#f9fafb',
                                borderRadius: '18px',
                                cursor: 'pointer',
                                border: isDarkMode ? '1px solid #374151' : '1px solid #f0f0f0'
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                <div style={{ background: '#3b82f620', padding: '10px', borderRadius: '12px', color: '#3b82f6', display: 'flex' }}>
                                    <Lock size={20} />
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.98rem', fontWeight: 700 }}>
                                        {lang === 'en' ? 'Change Password' : 'पासवर्ड बदला'}
                                    </div>
                                    <div style={{ fontSize: '0.78rem', color: isDarkMode ? '#9ca3af' : 'var(--text-muted)' }}>
                                        {lang === 'en' ? 'Update password and revoke old sessions' : 'पासवर्ड अद्यतनित करा आणि जुने सत्र रद्द करा'}
                                    </div>
                                </div>
                            </div>
                            <ChevronRight size={18} color={isDarkMode ? '#4b5563' : '#cbd5e1'} />
                        </div>

                        {showChangePassword && (
                            <form onSubmit={handleChangePassword} style={{ padding: '16px', borderRadius: '14px', background: isDarkMode ? '#1f2937' : '#f9fafb', border: isDarkMode ? '1px solid #374151' : '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {user?.hasPassword && (
                                    <input
                                        type="password"
                                        value={currentPassword}
                                        onChange={(e) => setCurrentPassword(e.target.value)}
                                        placeholder={lang === 'en' ? 'Current password' : 'सध्याचा पासवर्ड'}
                                        style={inputStyle}
                                        required
                                    />
                                )}
                                <input
                                    type="password"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    placeholder={lang === 'en' ? 'New strong password (8+ chars, A-z, 0-9, !@#)' : 'नवीन मजबूत पासवर्ड'}
                                    style={inputStyle}
                                    required
                                />
                                <input
                                    type="password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    placeholder={lang === 'en' ? 'Confirm new password' : 'नवीन पासवर्डची पुष्टी करा'}
                                    style={inputStyle}
                                    required
                                />
                                <button type="submit" disabled={secBusy} style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'var(--primary)', color: 'white', fontWeight: 700, cursor: 'pointer' }}>
                                    {secBusy ? (lang === 'en' ? 'Updating...' : 'अद्यतनित करत आहे...') : (lang === 'en' ? 'Save New Password' : 'नवीन पासवर्ड जतन करा')}
                                </button>
                            </form>
                        )}

                        {/* Sign Out All Devices */}
                        <button
                            type="button"
                            onClick={handleLogoutAll}
                            disabled={secBusy}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '10px',
                                padding: '14px',
                                borderRadius: '16px',
                                background: isDarkMode ? '#1f2937' : '#f9fafb',
                                border: isDarkMode ? '1px solid #374151' : '1px solid #e5e7eb',
                                color: isDarkMode ? '#f3f4f6' : '#374151',
                                fontWeight: 700,
                                cursor: 'pointer'
                            }}
                        >
                            <Smartphone size={18} />
                            <span>{lang === 'en' ? 'Sign Out From All Devices' : 'सर्व डिव्हाइसेसवरून लॉगआउट करा'}</span>
                        </button>
                    </div>
                </div>

                <div style={{ marginTop: '28px' }}>
                    <button
                        onClick={handleLogout}
                        style={{
                            width: '100%',
                            padding: '16px',
                            borderRadius: '18px',
                            background: isDarkMode ? 'rgba(239, 68, 68, 0.1)' : '#fff1f2',
                            border: isDarkMode ? '1px solid rgba(239, 68, 68, 0.2)' : '1px solid #ffe4e6',
                            color: '#ef4444',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '12px',
                            cursor: 'pointer',
                            transition: 'all 0.2s'
                        }}
                    >
                        <LogOut size={20} />
                        <span className="marathi">{lang === 'en' ? 'Log Out' : 'लॉगआउट'}</span>
                    </button>
                </div>
            </div>
        </Motion.div>
    );
};

export default SettingsScreen;
