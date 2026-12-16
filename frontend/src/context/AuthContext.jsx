import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

const AuthContext = createContext(null);

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [token, setToken] = useState(() => localStorage.getItem('token'));
    const [loading, setLoading] = useState(true);
    const tokenRef = useRef(token);

    const API_URL = import.meta.env.VITE_API_URL || '';

    const setSession = useCallback((nextToken, nextUser) => {
        tokenRef.current = nextToken;
        if (nextToken) {
            localStorage.setItem('token', nextToken);
        } else {
            localStorage.removeItem('token');
        }
        setToken(nextToken);
        setUser(nextUser || null);
    }, []);

    const parseResponse = async (response, fallbackMsg) => {
        const contentType = response.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');
        const data = isJson ? await response.json() : null;

        if (!response.ok) {
            const err = new Error(data?.message || data?.error || fallbackMsg || `Server error (${response.status})`);
            err.status = response.status;
            err.data = data;
            throw err;
        }

        if (!isJson) {
            throw new Error('Invalid response from server. Expected JSON.');
        }

        return data;
    };

    const refreshAccessToken = useCallback(async () => {
        try {
            const response = await fetch(`${API_URL}/api/auth/refresh`, {
                method: 'POST',
                credentials: 'include'
            });
            if (!response.ok) return null;
            const data = await response.json();
            if (data?.token && data?.user) {
                setSession(data.token, data.user);
                return data.token;
            }
            return null;
        } catch {
            return null;
        }
    }, [API_URL, setSession]);

    const authFetch = useCallback(async (path, options = {}) => {
        const url = path.startsWith('http') ? path : `${API_URL}${path}`;
        const headers = new Headers(options.headers || {});
        const activeToken = tokenRef.current;
        if (activeToken && !headers.has('Authorization')) {
            headers.set('Authorization', `Bearer ${activeToken}`);
        }

        let response = await fetch(url, {
            ...options,
            headers,
            credentials: 'include'
        });

        if (response.status === 401) {
            const newToken = await refreshAccessToken();
            if (newToken) {
                headers.set('Authorization', `Bearer ${newToken}`);
                response = await fetch(url, {
                    ...options,
                    headers,
                    credentials: 'include'
                });
            }
        }

        return response;
    }, [API_URL, refreshAccessToken]);

    // Restore session securely on mount
    useEffect(() => {
        let active = true;
        const restoreSession = async () => {
            try {
                const stored = localStorage.getItem('token');
                if (stored) {
                    tokenRef.current = stored;
                    const res = await fetch(`${API_URL}/api/auth/me`, {
                        headers: { Authorization: `Bearer ${stored}` },
                        credentials: 'include'
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (active) setSession(stored, data.user);
                        return;
                    }
                }

                // Attempt silent refresh via HttpOnly cookie
                const refreshed = await refreshAccessToken();
                if (!refreshed && active) {
                    setSession(null, null);
                }
            } catch {
                if (active) setSession(null, null);
            } finally {
                if (active) setLoading(false);
            }
        };

        restoreSession();
        return () => {
            active = false;
        };
    }, [API_URL, refreshAccessToken, setSession]);

    const login = async (idToken) => {
        const response = await fetch(`${API_URL}/api/auth/google`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ idToken })
        });
        const data = await parseResponse(response, 'Google login failed');
        setSession(data.token, data.user);
        return data.user;
    };

    const loginEmail = async (email, password) => {
        const response = await fetch(`${API_URL}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, password })
        });
        const data = await parseResponse(response, 'Login failed');
        if (data.requiresOtp) {
            return data;
        }
        setSession(data.token, data.user);
        return { user: data.user };
    };

    const verify2fa = async (challengeToken, otp) => {
        const response = await fetch(`${API_URL}/api/auth/verify-2fa`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ challengeToken, otp })
        });
        const data = await parseResponse(response, '2FA verification failed');
        setSession(data.token, data.user);
        return data.user;
    };

    const register = async (name, email, password) => {
        const response = await fetch(`${API_URL}/api/auth/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ name, email, password })
        });
        const data = await parseResponse(response, 'Signup failed');
        if (data.token && data.user) {
            setSession(data.token, data.user);
        }
        return data;
    };

    const verifyEmailOtp = async (email, otp) => {
        const response = await fetch(`${API_URL}/api/auth/verify-email`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, otp })
        });
        const data = await parseResponse(response, 'Email verification failed');
        setSession(data.token, data.user);
        return data.user;
    };

    const requestLoginOtp = async (email) => {
        const response = await fetch(`${API_URL}/api/auth/otp/request-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email })
        });
        return parseResponse(response, 'Failed to send login OTP');
    };

    const verifyLoginOtp = async (email, otp) => {
        const response = await fetch(`${API_URL}/api/auth/otp/verify-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, otp })
        });
        const data = await parseResponse(response, 'OTP verification failed');
        setSession(data.token, data.user);
        return data.user;
    };

    const resendOtp = async ({ email, purpose, challengeToken }) => {
        const response = await fetch(`${API_URL}/api/auth/otp/resend`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, purpose, challengeToken })
        });
        return parseResponse(response, 'Failed to resend OTP');
    };

    const forgotPassword = async (email) => {
        const response = await fetch(`${API_URL}/api/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email })
        });
        return parseResponse(response, 'Failed to request password reset OTP');
    };

    const resetPassword = async ({ email, otp, newPassword }) => {
        const response = await fetch(`${API_URL}/api/auth/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email, otp, newPassword })
        });
        return parseResponse(response, 'Password reset failed');
    };

    const changePassword = async ({ currentPassword, newPassword }) => {
        const response = await authFetch('/api/auth/change-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await parseResponse(response, 'Failed to change password');
        if (data.token && data.user) {
            setSession(data.token, data.user);
        }
        return data;
    };

    const toggleTwoFactor = async (enabled, currentPassword) => {
        const response = await authFetch('/api/auth/security/2fa', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled, currentPassword })
        });
        const data = await parseResponse(response, 'Failed to update 2FA setting');
        if (data.user) {
            setUser(data.user);
        }
        return data;
    };

    const logout = async () => {
        try {
            await fetch(`${API_URL}/api/auth/logout`, {
                method: 'POST',
                headers: tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}` } : {},
                credentials: 'include'
            });
        } catch (error) {
            console.error('Logout error:', error);
        } finally {
            setSession(null, null);
        }
    };

    const logoutAllDevices = async () => {
        try {
            await authFetch('/api/auth/logout-all', { method: 'POST' });
        } finally {
            setSession(null, null);
        }
    };

    const updateFarmInfo = async (farmData) => {
        const response = await authFetch('/api/auth/farm-info', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(farmData)
        });
        const data = await parseResponse(response, 'Failed to update farm info');
        setUser(data.user);
        return data.user;
    };

    const value = {
        user,
        token,
        loading,
        authFetch,
        login,
        loginEmail,
        verify2fa,
        register,
        verifyEmailOtp,
        requestLoginOtp,
        verifyLoginOtp,
        resendOtp,
        forgotPassword,
        resetPassword,
        changePassword,
        toggleTwoFactor,
        logout,
        logoutAllDevices,
        updateFarmInfo,
        isAuthenticated: !!user,
        isOnboarded: user?.isOnboarded || false
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};
