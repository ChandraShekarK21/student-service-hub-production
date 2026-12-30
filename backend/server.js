const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
dotenv.config();
const http = require('http');
const { Server } = require('socket.io');

const connectDB = require('./config/db');
const { authMiddleware, requireStudent, requireAdmin } = require('./middleware/authMiddleware');

const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const cartRoutes = require('./routes/cartRoutes');
const orderRoutes = require('./routes/orderRoutes');
const profileRoutes = require('./routes/profileRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const adminRoutes = require('./routes/adminRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const Admin = require('./models/Admin');
const { seedProducts } = require('./utils/seedData');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Student = require('./models/Student');



const app = express();
const PORT = process.env.PORT || 5000;
app.set('trust proxy', 1);

const configuredOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = new Set(configuredOrigins);
const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (process.env.NODE_ENV !== 'production') {
    return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  }
  return false;
};
const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
  credentials: true
};

app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/images', express.static('images'));

// Notifications are now handled by notificationRoutes
// See /api/notifications

// Serve static frontend
const frontendPath = path.join(__dirname, '..', 'frontend');
const frontendBuildPath = path.join(frontendPath, 'dist');
const frontendStaticPath = fs.existsSync(path.join(frontendBuildPath, 'index.html')) &&
  fs.existsSync(path.join(frontendBuildPath, 'admin-index.html'))
  ? frontendBuildPath
  : frontendPath;
app.use(express.static(frontendStaticPath));

app.get(['/admin', '/admin/*'], (req, res) => {
  res.sendFile(path.join(frontendStaticPath, 'admin-index.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(frontendStaticPath, 'index.html'));
});

const seedAdmin = async () => {
  if (process.env.DEMO_MODE === 'true') {
    console.log('ℹ️ Demo mode: admin seeding is handled by the demo provisioning script');
    return;
  }

  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !password) {
    console.warn('⚠️ Admin seeding skipped: ADMIN_USERNAME and ADMIN_PASSWORD are required');
    return;
  }

  const existing = await Admin.findOne({ username });
  if (!existing) {
    const hashed = await bcrypt.hash(password, 10);
    await Admin.create({ username, password: hashed });
    console.log(`✅ Admin seeded: ${username}`);
  }
};

const start = async () => {
  await connectDB();
  await seedAdmin();
  await seedProducts();

  // Create HTTP server and Socket.io
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST'],
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required'));

    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (payload.role === 'admin') {
        const admin = await Admin.findById(payload.id).select('tokenVersion').lean();
        if (!admin || (payload.tokenVersion || 0) !== (admin.tokenVersion || 0)) {
          return next(new Error('Session revoked'));
        }
      } else {
        const student = await Student.findById(payload.id).select('firstLogin tokenVersion').lean();
        if (!student || student.firstLogin || (payload.tokenVersion || 0) !== (student.tokenVersion || 0)) {
          return next(new Error('Session revoked'));
        }
      }
      socket.user = payload;
      next();
    } catch (err) {
      next(new Error('Invalid or expired token'));
    }
  });

  // Make io accessible globally
  global.io = io;

  // Socket.io connection handling
  io.on('connection', (socket) => {
    console.log(`✅ Client connected: ${socket.id}`);

    socket.use(async (packet, next) => {
      try {
        if (socket.user.role === 'admin') {
          const admin = await Admin.findById(socket.user.id).select('tokenVersion').lean();
          if (!admin || (socket.user.tokenVersion || 0) !== (admin.tokenVersion || 0)) {
            socket.disconnect(true);
            return next(new Error('Session revoked'));
          }
          return next();
        }

        const student = await Student.findById(socket.user.id).select('firstLogin tokenVersion').lean();
        if (!student || student.firstLogin || (socket.user.tokenVersion || 0) !== (student.tokenVersion || 0)) {
          socket.disconnect(true);
          return next(new Error('Session revoked'));
        }
        next();
      } catch (err) {
        next(err);
      }
    });

    if (socket.user.role === 'admin') {
      socket.join('admin-room');
      console.log(`Admin ${socket.id} joined admin room`);
    } else if (socket.user.role === 'student' && socket.user.id) {
      socket.join(`student-${socket.user.id}`);
      console.log(`Student ${socket.user.id} joined their room`);
    }

    socket.on('join-student-room', () => {
      if (socket.user.role === 'student' && socket.user.id) {
        socket.join(`student-${socket.user.id}`);
      }
    });

    socket.on('join-admin-room', () => {
      if (socket.user.role === 'admin') socket.join('admin-room');
    });

    socket.on('disconnect', () => {
      console.log(`❌ Client disconnected: ${socket.id}`);
    });
  });

  httpServer.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
  });
};

start();
