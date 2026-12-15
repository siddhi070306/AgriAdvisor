const nodemailer = require('nodemailer');

let cachedTransporter = null;

function isPlaceholder(val) {
    if (!val) return true;
    const normalized = String(val).trim().toLowerCase();
    return (
        normalized === '' ||
        normalized.startsWith('your_') ||
        normalized.includes('example.com')
    );
}

function isSmtpConfigured() {
    return (
        !isPlaceholder(process.env.SMTP_HOST) &&
        !isPlaceholder(process.env.SMTP_USER) &&
        !isPlaceholder(process.env.SMTP_PASS)
    );
}

function getTransporter() {
    if (cachedTransporter) return cachedTransporter;

    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
        process.env.SMTP_SECURE === 'true' ||
        (process.env.SMTP_SECURE === undefined && port === 465);

    cachedTransporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        },
        tls: {
            minVersion: 'TLSv1.2',
            rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false'
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
    });

    return cachedTransporter;
}

function resetTransporter() {
    cachedTransporter = null;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const PURPOSE_META = {
    verify_email: {
        subject: 'Verify Your AgriAdvisor Email Address',
        heading: 'Email Verification Code',
        intro: 'Thank you for registering with AgriAdvisor. Enter the one-time verification code below to activate your account.'
    },
    login_2fa: {
        subject: 'AgriAdvisor Two-Factor Login Verification Code',
        heading: 'Two-Factor Login Code',
        intro: 'A sign-in attempt was made for your AgriAdvisor account. Enter this verification code to complete your login.'
    },
    login_otp: {
        subject: 'Your AgriAdvisor One-Time Sign-In Code',
        heading: 'One-Time Sign-In Code',
        intro: 'Use the verification code below to sign in securely to your AgriAdvisor account.'
    },
    reset_password: {
        subject: 'AgriAdvisor Password Reset Verification Code',
        heading: 'Password Reset Code',
        intro: 'We received a request to reset your AgriAdvisor password. Use the verification code below to set a new password.'
    }
};

async function sendOtpEmail({ to, name, code, purpose, expiryMinutes = 10 }) {
    const meta = PURPOSE_META[purpose] || PURPOSE_META.verify_email;
    const safeName = escapeHtml(name || 'Farmer');
    const safeCode = escapeHtml(code);

    if (!isSmtpConfigured()) {
        if (process.env.NODE_ENV !== 'production' && process.env.SMTP_DEV_FALLBACK === 'true') {
            console.warn(`[SMTP DEV FALLBACK] OTP for ${to} (${purpose}): ${code} (expires in ${expiryMinutes}m)`);
            return { accepted: [to], devFallback: true };
        }
        throw new Error('SMTP email service is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS.');
    }

    const transporter = getTransporter();
    const fromName = process.env.SMTP_FROM_NAME || 'AgriAdvisor Security';
    const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

    const text = [
        `Hello ${name || 'Farmer'},`,
        '',
        meta.intro,
        '',
        `Your 6-digit OTP code: ${code}`,
        `This code expires in ${expiryMinutes} minutes.`,
        '',
        'SECURITY NOTICE: Never share this code with anyone. AgriAdvisor will never ask for your password or OTP.',
        'If you did not request this code, please ignore this email and secure your account.'
    ].join('\n');

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(meta.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 8px 24px rgba(0,0,0,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#1b5e20,#2e7d32);padding:24px 28px;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:0.3px;">AgriAdvisor</h1>
              <p style="margin:6px 0 0;color:#dcedc8;font-size:13px;">Smart Agriculture &bull; Account Security</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h2 style="margin:0 0 12px;font-size:18px;color:#111827;">${escapeHtml(meta.heading)}</h2>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#4b5563;">Hello ${safeName},</p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#4b5563;">${escapeHtml(meta.intro)}</p>
              <div style="background:#f0fdf4;border:2px dashed #16a34a;border-radius:12px;padding:18px;text-align:center;margin:0 0 22px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#15803d;font-weight:700;margin-bottom:6px;">One-Time Verification Code</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#14532d;font-family:'Courier New',monospace;">${safeCode}</div>
                <div style="font-size:12px;color:#4b5563;margin-top:8px;">Valid for <strong>${Number(expiryMinutes)} minutes</strong></div>
              </div>
              <div style="background:#fef2f2;border-left:4px solid #dc2626;padding:12px 14px;border-radius:6px;font-size:12px;line-height:1.5;color:#7f1d1d;">
                <strong>Security Notice:</strong> Never share this OTP with anyone. AgriAdvisor support will never ask for your OTP or password. If you did not request this, you can safely ignore this email.
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#f9fafb;padding:16px 28px;text-align:center;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;">
              &copy; ${new Date().getFullYear()} AgriAdvisor. Automated security message &mdash; please do not reply.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return transporter.sendMail({
        from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
        to,
        subject: meta.subject,
        text,
        html
    });
}

async function verifySmtpConnection() {
    if (!isSmtpConfigured()) {
        return { configured: false, ok: false };
    }
    const transporter = getTransporter();
    await transporter.verify();
    return { configured: true, ok: true };
}

module.exports = {
    sendOtpEmail,
    verifySmtpConnection,
    isSmtpConfigured,
    resetTransporter
};
