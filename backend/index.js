require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');

const http = require('http');
const { Server } = require('socket.io');
const RiskAlertService = require('./services/riskAlertService');
const { authenticateToken, socketAuthMiddleware } = require('./middleware/auth');
const {
    helmetMiddleware,
    sanitizeInput,
    isOriginAllowed,
    apiLimiter
} = require('./middleware/security');

const app = express();
const server = http.createServer(app);

// Trust proxy when behind Nginx / Render / Vercel / reverse proxy for accurate rate-limit IPs
app.set('trust proxy', 1);

const corsOriginHandler = (origin, callback) => {
    if (isOriginAllowed(origin)) {
        return callback(null, true);
    }
    return callback(new Error('Origin not allowed by CORS policy'));
};

const io = new Server(server, {
    cors: {
        origin: corsOriginHandler,
        methods: ['GET', 'POST'],
        credentials: true
    }
});

// Require authenticated JWT on Socket.IO connections
io.use(socketAuthMiddleware);

const PORT = process.env.PORT || 5000;

// Security & Parsing Middleware
app.use(helmetMiddleware);
app.use(cors({
    origin: corsOriginHandler,
    credentials: true
}));
app.use(express.json({ limit: '100kb' }));
app.use((req, _res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});
app.use(cookieParser());
app.use(sanitizeInput);
app.use('/api/', apiLimiter);

// Request logger (avoids logging sensitive bodies/tokens)
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
});

// Basic Route
app.get('/', (req, res) => {
    res.send('AgriAdvisor API is running...');
});

// Models
const CommunityPost = require('./models/CommunityPost');

// Routes
const authRoutes = require('./routes/auth');
const postRoutes = require('./routes/posts');
const cropRoutes = require('./routes/crops');
const trendRoutes = require('./routes/trends');
const syncRoutes = require('./routes/sync');
const ttsRoutes = require('./routes/tts');
const feedbackRoutes = require('./routes/feedback');
const weatherRiskRoutes = require('./routes/weatherRisk');
const cropOptimizationRoutes = require('./routes/cropOptimization');

app.use('/api/auth', authRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/crops', cropRoutes);
app.use('/api/trends', trendRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/tts', ttsRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/weather-risk', weatherRiskRoutes);
app.use('/api/crop-optimization', cropOptimizationRoutes);

// Detailed recommendation route
const { generateRecommendations } = require('./services/scoringEngine');
const { getRealTimeWeather } = require('./services/weatherService');

app.post('/api/recommend-crops', async (req, res) => {
    try {
        const lat = req.body.lat !== undefined ? Number(req.body.lat) : undefined;
        const lon = req.body.lon !== undefined ? Number(req.body.lon) : undefined;
        if ((lat !== undefined && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
            (lon !== undefined && (!Number.isFinite(lon) || lon < -180 || lon > 180))) {
            return res.status(400).json({ error: 'Invalid coordinates' });
        }

        const weather = await getRealTimeWeather(lat, lon);
        const recommendations = await generateRecommendations(req.body, weather);
        res.json({ weather, ...recommendations });
    } catch (err) {
        console.error('Recommend crops error:', err);
        res.status(500).json({
            error: process.env.NODE_ENV === 'production' ? 'Failed to generate recommendations' : err.message
        });
    }
});

// Fetch all community posts
app.get('/api/community/posts', async (req, res) => {
    try {
        const posts = await CommunityPost.find().sort({ createdAt: -1 }).limit(100);
        res.json(posts);
    } catch (_err) {
        res.status(500).json({ error: 'Failed to fetch posts' });
    }
});

// Create a community post via REST API (authenticated, author derived from JWT)
app.post('/api/community/post', authenticateToken, async (req, res) => {
    try {
        const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
        const location = typeof req.body.location === 'string' ? req.body.location.trim().slice(0, 120) : '';
        const clientId = typeof req.body.clientId === 'string' ? req.body.clientId.slice(0, 100) : undefined;

        if (!content || content.length > 2000) {
            return res.status(400).json({ error: 'Post content must be between 1 and 2000 characters' });
        }

        const newPost = new CommunityPost({
            content,
            authorId: String(req.user._id),
            authorName: req.user.name || 'शेतकरी मित्र',
            location: location || req.user.farmInfo?.location || 'गावाकडून',
            clientId
        });

        await newPost.save();

        const broadcastData = {
            ...newPost.toObject(),
            user: newPost.authorName,
            timestamp: newPost.createdAt
        };

        // Emit via Socket.IO for real-time update
        io.emit('receiveMessage', broadcastData);

        // Global notification event
        io.emit('community:newActivity', {
            type: 'post',
            authorId: String(newPost.authorId),
            authorName: newPost.authorName,
            content: newPost.content,
            timestamp: newPost.createdAt,
            _id: newPost._id
        });

        return res.status(201).json(newPost);
    } catch (err) {
        console.error('❌ Error creating post:', err);
        return res.status(500).json({
            error: process.env.NODE_ENV === 'production' ? 'Database save failed' : 'Database save failed: ' + err.message
        });
    }
});

// JSON error handler for 404s — MUST be after all route definitions
app.use((req, res, next) => {
    if (req.url.startsWith('/api/')) {
        return res.status(404).json({ error: 'API route not found' });
    }
    next();
});

// Global error handler (handles CORS errors and unexpected failures without leaking stack traces)
app.use((err, req, res, _next) => {
    if (err && err.message === 'Origin not allowed by CORS policy') {
        return res.status(403).json({ error: 'CORS origin denied' });
    }
    console.error('Unhandled error:', err);
    return res.status(err.status || 500).json({
        error: process.env.NODE_ENV === 'production' ? 'Internal server error' : (err.message || 'Internal server error')
    });
});

// Socket.IO logic (authenticated via socketAuthMiddleware)
const ALLOWED_ROOMS = new Set(['farmers-community']);

io.on('connection', (socket) => {
    console.log('Authenticated user connected:', socket.id, socket.user?.email);

    socket.on('joinRoom', (room) => {
        if (typeof room === 'string' && ALLOWED_ROOMS.has(room)) {
            socket.join(room);
        }
    });

    socket.on('sendMessage', async (data, callback) => {
        if (!socket.user) {
            if (callback) callback({ success: false, error: 'Unauthorized' });
            return;
        }

        const room = typeof data?.room === 'string' && ALLOWED_ROOMS.has(data.room)
            ? data.room
            : 'farmers-community';
        const message = typeof data?.message === 'string' ? data.message.trim() : '';
        const location = typeof data?.location === 'string' ? data.location.trim().slice(0, 120) : '';
        const clientId = typeof data?.clientId === 'string' ? data.clientId.slice(0, 100) : undefined;

        if (!message || message.length > 2000) {
            if (callback) callback({ success: false, error: 'Message must be 1 to 2000 characters' });
            return;
        }

        try {
            const newPost = new CommunityPost({
                content: message,
                authorId: String(socket.user._id),
                authorName: socket.user.name || 'शेतकरी मित्र',
                location: location || socket.user.farmInfo?.location || 'गावाकडून',
                clientId
            });
            await newPost.save();

            const broadcastData = {
                ...newPost.toObject(),
                user: newPost.authorName,
                timestamp: newPost.createdAt
            };

            io.to(room).emit('receiveMessage', broadcastData);

            io.emit('community:newActivity', {
                type: 'message',
                authorId: String(newPost.authorId),
                authorName: newPost.authorName,
                content: newPost.content,
                timestamp: newPost.createdAt,
                _id: newPost._id
            });

            if (callback) callback({ success: true, data: broadcastData });
        } catch (err) {
            console.error('Error saving post:', err);
            if (callback) callback({ success: false, error: 'Failed to save message' });
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
    });
});

if (require.main === module) {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
        console.warn('⚠️ SECURITY WARNING: JWT_SECRET is missing or shorter than 32 characters. Set a strong secret in backend/.env.');
        if (process.env.NODE_ENV === 'production') {
            console.error('FATAL ERROR: Strong JWT_SECRET is required in production');
            process.exit(1);
        }
    }

    const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!MONGO_URI) {
        console.error('FATAL ERROR: MONGO_URI or MONGODB_URI is not defined in .env');
        process.exit(1);
    }

    mongoose.connect(MONGO_URI)
        .then(() => console.log('✅ MongoDB connected successfully'))
        .catch(err => {
            console.error('❌ MongoDB connection error:', err.message);
            console.warn('⚠️ Server will continue running without database connection.');
        });

    const riskAlertService = new RiskAlertService(io);

    server.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

module.exports = app;
module.exports.server = server;
