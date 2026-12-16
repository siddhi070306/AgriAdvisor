import React, { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import './GoogleLoginButton.css';

const GoogleLoginButton = ({ onSuccess, onError }) => {
    const { login } = useAuth();
    const [googleError, setGoogleError] = useState(false);

    const handleSuccess = async (credentialResponse) => {
        try {
            if (!credentialResponse?.credential) {
                throw new Error('Missing Google credential token');
            }
            // Send raw Google ID token so backend cryptographically verifies signature & audience
            const user = await login(credentialResponse.credential);
            if (onSuccess) {
                onSuccess(user);
            }
        } catch (error) {
            console.error('Login failed:', error);
            if (onError) {
                onError(error);
            }
        }
    };

    const handleError = () => {
        console.warn('Google Login unavailable — origin may not be configured in Google Cloud Console.');
        setGoogleError(true);
    };

    if (googleError) {
        return null;
    }

    return (
        <div className="google-login-container">
            <GoogleLogin
                onSuccess={handleSuccess}
                onError={handleError}
                theme="filled_blue"
                size="large"
                text="continue_with"
                shape="rectangular"
                width="300"
            />
        </div>
    );
};

export default GoogleLoginButton;
