import express from 'express';
import axios from 'axios';
import querystring from 'querystring';

const router = express.Router();

// Generate random string for state parameter (CSRF protection)
const generateRandomString = (length) => {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < length; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
};

const STATE_KEY = 'spotify_auth_state';

/**
 * @route   GET /api/auth/login
 * @desc    Redirects the user to Spotify Authorization Page
 */
router.get('/login', (req, res) => {
  const state = generateRandomString(16);

  // Store the state in a cookie to verify it in the callback
  res.cookie(STATE_KEY, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 3600000 // 1 hour 
  });

  // Scopes requested from Spotify
  const scopes = [
    'user-read-private',
    'user-read-email',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-read-currently-playing',
    'playlist-read-private',
    'playlist-read-collaborative',
    'playlist-modify-public',
    'playlist-modify-private',
    'user-library-read',
    'user-library-modify',
    'user-top-read',
    'streaming'
  ].join(' ');

  const authUrl = 'https://accounts.spotify.com/authorize?' +
    querystring.stringify({
      response_type: 'code',
      client_id: process.env.SPOTIFY_CLIENT_ID,
      scope: scopes,
      redirect_uri: process.env.SPOTIFY_REDIRECT_URI,
      state: state,
      show_dialog: true // Forces approval dialog to show, helpful in development
    });

  res.redirect(authUrl);
});

/**
 * @route   GET /api/auth/callback
 * @desc    Spotify redirect URI callback. Validates state, exchanges code for tokens, redirects to FE.
 */
router.get('/callback', async (req, res, next) => {
  const error = req.query.error || null;
  const code = req.query.code || null;
  const state = req.query.state || null;
  const storedState = req.cookies ? req.cookies[STATE_KEY] : null;

  // Clear state cookie
  res.clearCookie(STATE_KEY);

  // 1. Check if Spotify returned an error in the callback
  if (error) {
    console.error('❌ Spotify Auth Error from Callback:', error);
    const frontendUrl = process.env.FRONTEND_URL || 'https://localhost:5173';
    return res.redirect(`${frontendUrl}/callback?error=${error}`);
  }

  // 2. Verify state (CSRF protection)
  if (state === null || state !== storedState) {
    console.warn('⚠️ State Mismatch! Stored state:', storedState, 'Received state:', state);
    const frontendUrl = process.env.FRONTEND_URL || 'https://localhost:5173';
    return res.redirect(`${frontendUrl}/callback?error=state_mismatch`);
  }

  // 3. Check if authorization code is missing
  if (!code) {
    console.warn('⚠️ Authorization code is missing from Spotify callback.');
    const frontendUrl = process.env.FRONTEND_URL || 'https://localhost:5173';
    return res.redirect(`${frontendUrl}/callback?error=missing_code`);
  }

  try {
    const authHeader = Buffer.from(
      `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
    ).toString('base64');

    const tokenResponse = await axios({
      method: 'post',
      url: 'https://accounts.spotify.com/api/token',
      data: querystring.stringify({
        code: code,
        redirect_uri: process.env.SPOTIFY_REDIRECT_URI,
        grant_type: 'authorization_code'
      }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${authHeader}`
      }
    });

    const { access_token, refresh_token, expires_in } = tokenResponse.data;
    const frontendUrl = process.env.FRONTEND_URL || 'https://localhost:5173';

    // Redirect to frontend with tokens as query parameters (or hash fragment)
    // FE can capture these and save in localStorage/cookies
    res.redirect(`${frontendUrl}/callback?access_token=${access_token}&refresh_token=${refresh_token}&expires_in=${expires_in}`);

  } catch (error) {
    console.error('Error during token exchange:', error.response?.data || error.message);
    const frontendUrl = process.env.FRONTEND_URL || 'https://localhost:5173';
    res.redirect(`${frontendUrl}/callback?error=auth_failed`);
  }
});

/**
 * @route   GET /api/auth/refresh
 * @desc    Refreshes the access token using refresh_token
 */
router.get('/refresh', async (req, res) => {
  const refresh_token = req.query.refresh_token;

  if (!refresh_token) {
    return res.status(400).json({ error: 'Refresh token is required' });
  }

  try {
    const authHeader = Buffer.from(
      `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
    ).toString('base64');

    const response = await axios({
      method: 'post',
      url: 'https://accounts.spotify.com/api/token',
      data: querystring.stringify({
        grant_type: 'refresh_token',
        refresh_token: refresh_token
      }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${authHeader}`
      }
    });

    res.json({
      access_token: response.data.access_token,
      expires_in: response.data.expires_in,
      refresh_token: response.data.refresh_token || refresh_token // Spotify may return a new refresh token
    });

  } catch (error) {
    console.error('Error refreshing token:', error.response?.data || error.message);
    res.status(500).json({
      error: 'Failed to refresh token',
      details: error.response?.data || error.message
    });
  }
});

export default router;
