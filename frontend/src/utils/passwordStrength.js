export function evaluatePasswordStrength(password = '') {
    const checks = {
        minLength: password.length >= 8,
        uppercase: /[A-Z]/.test(password),
        lowercase: /[a-z]/.test(password),
        number: /[0-9]/.test(password),
        special: /[^A-Za-z0-9]/.test(password)
    };

    const score = Object.values(checks).filter(Boolean).length;
    const isValid = score === 5 && password.length <= 128;

    let labelEn = 'Weak';
    let labelMr = 'कमकुवत';
    let color = '#ef4444';

    if (score >= 5) {
        labelEn = 'Strong';
        labelMr = 'मजबूत';
        color = '#16a34a';
    } else if (score >= 3) {
        labelEn = 'Medium';
        labelMr = 'मध्यम';
        color = '#f59e0b';
    }

    return { checks, score, isValid, labelEn, labelMr, color };
}
