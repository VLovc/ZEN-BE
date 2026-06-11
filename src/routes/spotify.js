import express from 'express';
import axios from 'axios';

const router = express.Router();

// Memory cache for Client Credentials Token (Server-to-Server)
let clientCredentialsToken = null;
let tokenExpirationTime = 0;

/**
 * Gets or refreshes the client credentials token for general public API requests.
 */
const getClientCredentialsToken = async () => {
  const now = Date.now();
  // If token exists and has more than 1 minute before expiration, return it
  if (clientCredentialsToken && now < tokenExpirationTime - 60000) {
    return clientCredentialsToken;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;

  if (!clientId || !clientSecret || clientId === 'your_spotify_client_id' || clientSecret === 'your_spotify_client_secret') {
    throw new Error('Spotify Client ID or Secret is not configured in .env file');
  }

  try {
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const response = await axios({
      method: 'post',
      url: 'https://accounts.spotify.com/api/token',
      data: 'grant_type=client_credentials',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${authHeader}`
      }
    });

    clientCredentialsToken = response.data.access_token;
    tokenExpirationTime = now + (response.data.expires_in * 1000);
    return clientCredentialsToken;
  } catch (error) {
    console.error('Error fetching Client Credentials Token:', error.response?.data || error.message);
    throw new Error('Failed to retrieve Spotify access token from server credentials');
  }
};

/**
 * Resolves which access token to use:
 * 1. User token passed in Request Headers (Authorization: Bearer <token>)
 * 2. Or fallback to Server-side Client Credentials token
 */
const getAccessToken = async (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  return await getClientCredentialsToken();
};

/**
 * Helper to build axios config with Authorization header
 */
const getSpotifyHeaders = (token) => {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  };
};

/**
 * @route   GET /api/spotify/search
 * @desc    Search tracks, artists, albums, or playlists
 * @query   q, type (comma-separated, default: track,artist), limit (default: 20), offset (default: 0)
 */
router.get('/search', async (req, res, next) => {
  const { q, type = 'track,artist', limit = 5, offset = 0 } = req.query;

  if (!q) {
    return res.status(400).json({ error: 'Search query parameter "q" is required' });
  }

  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=${type}&limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/track/:id
 * @desc    Get detailed information about a single track
 */
router.get('/track/:id', async (req, res, next) => {
  const { id } = req.params;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/tracks/${id}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/recommendations
 * @desc    Get recommendations based on artists, genres, or tracks seeds
 */
router.get('/recommendations', async (req, res, next) => {
  const { seed_artists, seed_genres, seed_tracks, limit = 5 } = req.query;

  if (!seed_artists && !seed_genres && !seed_tracks) {
    return res.status(400).json({
      error: 'At least one of seed_artists, seed_genres, or seed_tracks is required'
    });
  }

  try {
    const token = await getAccessToken(req);

    // Build query params dynamically
    const params = new URLSearchParams({ limit });
    if (seed_artists) params.append('seed_artists', seed_artists);
    if (seed_genres) params.append('seed_genres', seed_genres);
    if (seed_tracks) params.append('seed_tracks', seed_tracks);

    const response = await axios.get(
      `https://api.spotify.com/v1/recommendations?${params.toString()}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/me
 * @desc    Get current user profile (requires user authentication)
 */
router.get('/me', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'This endpoint requires an active user access token in the Authorization header'
    });
  }

  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      'https://api.spotify.com/v1/me',
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/me/top/artists
 * @desc    Get user's top artists (requires user auth)
 */
router.get('/me/top/artists', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }
  const { limit = 12 } = req.query;
  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      `https://api.spotify.com/v1/me/top/artists?limit=${limit}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/new-releases
 * @desc    Get a list of new album releases
 */
router.get('/new-releases', async (req, res, next) => {
  const { limit = 5, offset = 0 } = req.query;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/browse/new-releases?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

// Memory cache for Featured Playlists
let featuredPlaylistsCache = null;
let featuredPlaylistsExpiration = 0;

/**
 * @route   GET /api/spotify/featured-playlists
 * @desc    Get a list of featured playlists
 */
router.get('/featured-playlists', async (req, res, next) => {
  const { limit = 15, offset = 0 } = req.query;
  const now = Date.now();
  
  // Return cached data if valid (5 minutes)
  if (featuredPlaylistsCache && now < featuredPlaylistsExpiration) {
    return res.json(featuredPlaylistsCache);
  }

  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/browse/featured-playlists?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    
    // Update cache
    featuredPlaylistsCache = response.data;
    featuredPlaylistsExpiration = now + 5 * 60 * 1000; // 5 minutes

    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

// ==========================================
// 🎵 USER PLAYLISTS ENDPOINTS
// ==========================================

/**
 * @route   GET /api/spotify/playlists/me
 * @desc    Get current logged-in user's playlists (requires user auth)
 */
router.get('/playlists/me', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { limit = 5, offset = 0 } = req.query;
  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      `https://api.spotify.com/v1/me/playlists?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/playlists/:playlistId
 * @desc    Get specific playlist details
 */
router.get('/playlists/:playlistId', async (req, res, next) => {
  const { playlistId } = req.params;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/playlists/${playlistId}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/playlists/:playlistId/tracks
 * @desc    Get tracks of a specific playlist
 */
router.get('/playlists/:playlistId/tracks', async (req, res, next) => {
  const { playlistId } = req.params;
  const { limit = 5, offset = 0 } = req.query;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/playlists/${playlistId}/tracks?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   POST /api/spotify/playlists/create
 * @desc    Create a new playlist for the logged-in user
 * @body    name (required), description, public (boolean)
 */
router.post('/playlists/create', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { name, description = '', public: isPublic = true } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Playlist name is required' });
  }

  try {
    const token = authHeader.split(' ')[1];

    // 1. Get user profile to retrieve user ID
    const meResponse = await axios.get('https://api.spotify.com/v1/me', getSpotifyHeaders(token));
    const userId = meResponse.data.id;

    // 2. Create playlist for that user
    const response = await axios.post(
      `https://api.spotify.com/v1/users/${userId}/playlists`,
      { name, description, public: isPublic },
      getSpotifyHeaders(token)
    );
    res.status(201).json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   POST /api/spotify/playlists/:playlistId/tracks
 * @desc    Add tracks to a playlist
 * @body    uris (array of Spotify track URIs, e.g. ["spotify:track:xxxx"])
 */
router.post('/playlists/:playlistId/tracks', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { playlistId } = req.params;
  const { uris } = req.body;

  if (!uris || !Array.isArray(uris) || uris.length === 0) {
    return res.status(400).json({ error: 'An array of track URIs is required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.post(
      `https://api.spotify.com/v1/playlists/${playlistId}/tracks`,
      { uris },
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});


// ==========================================
// 📂 USER LIBRARY (SAVED SONGS) ENDPOINTS
// ==========================================

/**
 * @route   GET /api/spotify/library/tracks
 * @desc    Get user's saved/liked tracks
 */
router.get('/library/tracks', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { limit = 5, offset = 0 } = req.query;
  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      `https://api.spotify.com/v1/me/tracks?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/library/tracks/contains
 * @desc    Check if one or more tracks are saved in the user's library
 * @query   ids (comma-separated Spotify track IDs)
 */
router.get('/library/tracks/contains', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { ids } = req.query;
  if (!ids) {
    return res.status(400).json({ error: 'Query parameter "ids" (comma-separated) is required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      `https://api.spotify.com/v1/me/tracks/contains?ids=${ids}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   PUT /api/spotify/library/tracks
 * @desc    Save (like) tracks in user's library
 * @body    ids (array of Spotify track IDs)
 */
router.put('/library/tracks', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { ids } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'An array of track IDs is required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    await axios.put(
      `https://api.spotify.com/v1/me/tracks?ids=${ids.join(',')}`,
      {},
      getSpotifyHeaders(token)
    );
    res.json({ success: true, message: 'Tracks saved successfully' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   DELETE /api/spotify/library/tracks
 * @desc    Remove (unlike) tracks from user's library
 * @body    ids (array of Spotify track IDs)
 */
router.delete('/library/tracks', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { ids } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'An array of track IDs is required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    await axios.delete(
      `https://api.spotify.com/v1/me/tracks?ids=${ids.join(',')}`,
      getSpotifyHeaders(token)
    );
    res.json({ success: true, message: 'Tracks removed successfully' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});


// ==========================================
// 🎨 ARTISTS & ALBUMS ENDPOINTS
// ==========================================

/**
 * @route   GET /api/spotify/artist/:id
 * @desc    Get detailed info of an artist
 */
router.get('/artist/:id', async (req, res, next) => {
  const { id } = req.params;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/artists/${id}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/artist/:id/top-tracks
 * @desc    Get an artist's top tracks (market: US by default)
 */
router.get('/artist/:id/top-tracks', async (req, res, next) => {
  const { id } = req.params;
  const { market = 'US' } = req.query;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/artists/${id}/top-tracks?market=${market}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/artist/:id/albums
 * @desc    Get an artist's albums
 */
router.get('/artist/:id/albums', async (req, res, next) => {
  const { id } = req.params;
  const { limit = 8, offset = 0 } = req.query;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/artists/${id}/albums?limit=${limit}&offset=${offset}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/album/:id
 * @desc    Get detailed info of an album
 */
router.get('/album/:id', async (req, res, next) => {
  const { id } = req.params;
  try {
    const token = await getAccessToken(req);
    const response = await axios.get(
      `https://api.spotify.com/v1/albums/${id}`,
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});


// ==========================================
// 🎛️ PLAYER PLAYBACK CONTROL ENDPOINTS
// ==========================================
// (Note: Spotify requires Premium for Player Web APIs)

/**
 * @route   GET /api/spotify/player/state
 * @desc    Get current playback state
 */
router.get('/player/state', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      'https://api.spotify.com/v1/me/player',
      getSpotifyHeaders(token)
    );
    res.json(response.data || { message: 'No active playback found' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   PUT /api/spotify/player/play
 * @desc    Start/resume user's playback
 * @body    context_uri, uris, offset, position_ms (optional Spotify player controls)
 */
router.put('/player/play', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { device_id } = req.query;
  const token = authHeader.split(' ')[1];

  try {
    const url = device_id
      ? `https://api.spotify.com/v1/me/player/play?device_id=${device_id}`
      : 'https://api.spotify.com/v1/me/player/play';

    // If body is empty, we must send empty object, not empty string
    const requestData = Object.keys(req.body).length > 0 ? req.body : undefined;

    await axios({
      method: 'put',
      url,
      data: requestData,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });

    res.json({ success: true, message: 'Playback started/resumed' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   PUT /api/spotify/player/pause
 * @desc    Pause user's playback
 */
router.put('/player/pause', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { device_id } = req.query;
  const token = authHeader.split(' ')[1];

  try {
    const url = device_id
      ? `https://api.spotify.com/v1/me/player/pause?device_id=${device_id}`
      : 'https://api.spotify.com/v1/me/player/pause';

    await axios({
      method: 'put',
      url,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    res.json({ success: true, message: 'Playback paused' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   POST /api/spotify/player/next
 * @desc    Skip to next track
 */
router.post('/player/next', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { device_id } = req.query;
  const token = authHeader.split(' ')[1];

  try {
    const url = device_id
      ? `https://api.spotify.com/v1/me/player/next?device_id=${device_id}`
      : 'https://api.spotify.com/v1/me/player/next';

    await axios({
      method: 'post',
      url,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    res.json({ success: true, message: 'Skipped to next track' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   POST /api/spotify/player/previous
 * @desc    Skip to previous track
 */
router.post('/player/previous', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { device_id } = req.query;
  const token = authHeader.split(' ')[1];

  try {
    const url = device_id
      ? `https://api.spotify.com/v1/me/player/previous?device_id=${device_id}`
      : 'https://api.spotify.com/v1/me/player/previous';

    await axios({
      method: 'post',
      url,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    res.json({ success: true, message: 'Skipped to previous track' });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   PUT /api/spotify/player/volume
 * @desc    Set volume percent
 * @query   volume_percent (0 to 100)
 */
router.put('/player/volume', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { volume_percent, device_id } = req.query;
  const token = authHeader.split(' ')[1];

  if (volume_percent === undefined) {
    return res.status(400).json({ error: 'Query parameter "volume_percent" is required' });
  }

  try {
    let url = `https://api.spotify.com/v1/me/player/volume?volume_percent=${volume_percent}`;
    if (device_id) url += `&device_id=${device_id}`;

    await axios({
      method: 'put',
      url,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    res.json({ success: true, message: `Volume set to ${volume_percent}%` });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   PUT /api/spotify/player/seek
 * @desc    Seek to position in currently playing track
 * @query   position_ms (milliseconds to seek to)
 */
router.put('/player/seek', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  const { position_ms, device_id } = req.query;
  const token = authHeader.split(' ')[1];

  if (position_ms === undefined) {
    return res.status(400).json({ error: 'Query parameter "position_ms" is required' });
  }

  try {
    let url = `https://api.spotify.com/v1/me/player/seek?position_ms=${position_ms}`;
    if (device_id) url += `&device_id=${device_id}`;

    await axios({
      method: 'put',
      url,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    res.json({ success: true, message: `Seeked to position ${position_ms}ms` });
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

/**
 * @route   GET /api/spotify/player/devices
 * @desc    Get user's available active/inactive devices
 */
router.get('/player/devices', async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'User access token required' });
  }

  try {
    const token = authHeader.split(' ')[1];
    const response = await axios.get(
      'https://api.spotify.com/v1/me/player/devices',
      getSpotifyHeaders(token)
    );
    res.json(response.data);
  } catch (error) {
    next(error.response?.data?.error || error);
  }
});

export default router;
