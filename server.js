import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import authRouter from './src/routes/auth.js';
import spotifyRouter from './src/routes/spotify.js';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

// Middlewares
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Basic health check route
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Kasuno Music Backend is running!' });
});

// Routes
app.use('/api/auth', authRouter);
app.use('/api/spotify', spotifyRouter);

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Error occurred:', err.stack || err.message || err);
  res.status(err.status || 500).json({
    error: {
      message: err.message || 'Internal Server Error',
      status: err.status || 500
    }
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`=================================`);
  console.log(` Server is running on port ${PORT} `);
  console.log(` Front-end allowed origin: ${FRONTEND_URL} `);
  console.log(`=================================`);
});
