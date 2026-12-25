const { createHmac, timingSafeEqual } = require('node:crypto');

const SESSION_COOKIE = 'guide_glow_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function safeEqual(left, right, secret) {
    const digest = value => createHmac('sha256', secret).update(value).digest();
    return timingSafeEqual(digest(left), digest(right));
}

function isSameOriginRequest(req) {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (!origin || !host) return false;
    try {
        return new URL(origin).host.toLowerCase() === host.toLowerCase();
    } catch {
        return false;
    }
}

function createSessionToken(secret) {
    const payload = Buffer.from(JSON.stringify({
        expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000
    })).toString('base64url');
    const signature = createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${signature}`;
}

function hasValidSession(req, secret) {
    const cookieHeader = req.headers.cookie || '';
    const cookie = cookieHeader.split(';').map(value => value.trim())
        .find(value => value.startsWith(`${SESSION_COOKIE}=`));
    if (!cookie) return false;

    const token = cookie.slice(SESSION_COOKIE.length + 1);
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return false;

    const expectedSignature = createHmac('sha256', secret).update(payload).digest('base64url');
    if (!safeEqual(signature, expectedSignature, secret)) return false;

    try {
        const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        return Number.isFinite(session.expiresAt) && session.expiresAt > Date.now();
    } catch {
        return false;
    }
}

function setSessionCookie(req, res, value, maxAge) {
    const secure = process.env.NODE_ENV === 'production'
        || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAge}${secure}`
    );
}

module.exports = async function adminAuth(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
    }

    if (req.method === 'POST' && !isSameOriginRequest(req)) {
        return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    if (req.method === 'POST' && req.body?.action === 'logout') {
        setSessionCookie(req, res, '', 0);
        return res.status(200).json({ authenticated: false });
    }

    const adminPassword = process.env.ADMIN_PASSWORD;
    const sessionSecret = process.env.ADMIN_SESSION_SECRET;
    const missingVariables = [];
    if (!adminPassword) missingVariables.push('ADMIN_PASSWORD');
    if (!sessionSecret) missingVariables.push('ADMIN_SESSION_SECRET');
    if (missingVariables.length > 0) {
        return res.status(503).json({
            error: `Add the following missing Vercel environment variable(s): ${missingVariables.join(', ')}.`
        });
    }
    if (Array.from(adminPassword).length < 12) {
        return res.status(503).json({ error: 'ADMIN_PASSWORD must be at least 12 characters long.' });
    }
    if (Buffer.byteLength(sessionSecret, 'utf8') < 32) {
        return res.status(503).json({ error: 'ADMIN_SESSION_SECRET must be at least 32 bytes long.' });
    }

    if (req.method === 'GET') {
        return res.status(200).json({ authenticated: hasValidSession(req, sessionSecret) });
    }

    let body;
    try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
        return res.status(400).json({ error: 'Invalid login request.' });
    }
    if (body?.action !== 'login' || typeof body.password !== 'string' || body.password.length > 1024) {
        return res.status(400).json({ error: 'Invalid login request.' });
    }

    if (!safeEqual(body.password, adminPassword, sessionSecret)) {
        return res.status(401).json({ authenticated: false });
    }

    setSessionCookie(req, res, createSessionToken(sessionSecret), SESSION_TTL_SECONDS);
    return res.status(200).json({ authenticated: true });
};
