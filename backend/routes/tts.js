const express = require('express');
const router = express.Router();
const { SarvamAIClient } = require('sarvamai');
const { authenticateToken } = require('../middleware/auth');
const { ttsLimiter } = require('../middleware/security');

router.post('/', authenticateToken, ttsLimiter, async (req, res) => {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    const lang = req.body.lang === 'mr' ? 'mr' : 'en';
    const apiKey = process.env.SARVAM_API_KEY;

    if (!text) {
        return res.status(400).json({ error: 'Text is required' });
    }

    if (text.length > 1500) {
        return res.status(400).json({ error: 'Text must not exceed 1500 characters' });
    }

    if (!apiKey) {
        console.error('SARVAM_API_KEY is missing');
        return res.status(500).json({ error: 'TTS configuration error' });
    }

    try {
        const client = new SarvamAIClient({
            apiSubscriptionKey: apiKey
        });

        const langCode = lang === 'mr' ? 'mr-IN' : 'en-IN';

        const response = await client.textToSpeech.convert({
            text,
            target_language_code: langCode,
            speaker: 'shubh',
            pace: 1.1,
            speech_sample_rate: 22050,
            enable_preprocessing: true,
            model: 'bulbul:v3'
        });

        if (response && response.audios && response.audios.length > 0) {
            const audioBuffer = Buffer.from(response.audios[0], 'base64');
            res.set({
                'Content-Type': 'audio/wav',
                'Content-Length': audioBuffer.length,
                'Cache-Control': 'no-cache'
            });
            return res.send(audioBuffer);
        }

        return res.status(500).json({ error: 'No audio content received from TTS provider' });
    } catch (error) {
        console.error('Sarvam TTS Route Error:', error);
        return res.status(500).json({ error: 'Failed to process Text-to-Speech' });
    }
});

module.exports = router;
