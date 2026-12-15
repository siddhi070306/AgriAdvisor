const express = require('express');
const router = express.Router();
const Post = require('../models/Post');
const { authenticateToken } = require('../middleware/auth');

// Get all posts
router.get('/', async (req, res) => {
    try {
        const posts = await Post.find().sort({ createdAt: -1 }).limit(100);
        res.json(posts);
    } catch (_err) {
        res.status(500).json({ message: 'Failed to fetch posts' });
    }
});

// Create a post (authenticated)
router.post('/', authenticateToken, async (req, res) => {
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    const location = typeof req.body.location === 'string' ? req.body.location.trim().slice(0, 120) : '';
    const en = typeof req.body.en === 'string' ? req.body.en.trim().slice(0, 2000) : undefined;

    if (!content || content.length > 2000) {
        return res.status(400).json({ message: 'Post content must be between 1 and 2000 characters' });
    }

    const post = new Post({
        user: req.user.name || 'शेतकरी मित्र',
        location: location || req.user.farmInfo?.location || 'गावाकडून',
        content,
        en
    });

    try {
        const newPost = await post.save();
        res.status(201).json(newPost);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

module.exports = router;
