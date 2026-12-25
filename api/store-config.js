module.exports = async function storeConfig(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Method not allowed.' });
    }

    const configuredPhone = process.env.CONTACT_PHONE?.trim();
    const whatsappPhone = configuredPhone?.replace(/\D/g, '');
    if (!configuredPhone || !/^\+?[0-9\s()-]+$/.test(configuredPhone)
        || !whatsappPhone || !/^\d{8,15}$/.test(whatsappPhone)) {
        return res.status(503).json({ error: 'Store contact is not configured correctly.' });
    }

    return res.status(200).json({ whatsappPhone });
};
