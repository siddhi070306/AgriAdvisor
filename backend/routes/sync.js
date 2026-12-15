const express = require('express');
const router = express.Router();
const { runMandiUpdateJob } = require('../jobs/mandiUpdateJob');
const { authenticateToken, isAdmin } = require('../middleware/auth');

/**
 * POST /api/sync
 * Triggers the mandi price update job manually (admin only).
 */
router.post('/', authenticateToken, isAdmin, async (req, res) => {
    try {
        runMandiUpdateJob();

        return res.status(200).json({
            success: true,
            message: 'Mandi price sync started in background. The ticker will update in a few minutes.'
        });
    } catch (_err) {
        return res.status(500).json({
            success: false,
            message: 'Failed to start mandi sync'
        });
    }
});

module.exports = router;
