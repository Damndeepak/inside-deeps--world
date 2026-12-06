import {purgeDeletedCloud} from './app-cloud.js';
import {handleAppAccounts} from './app-accounts.js';
import {handleActivity, auditStatement, recordAudit, ensureActivity, purgeDeletedArchive} from './activity.js';
import { isChatAI, chatAIName, deepAIStatus, queueDeepAI } from './deep-ai.js';
import { ensureRoyalBadges } from './royal-badges.js';
import { ensureIdentitySchema, identityFor, validIdentity, linkChatIdentity } from './chat-identity.js';
import { handleDeeplist } from "./deeplist.js";
import { ensureFeatures, handleFeatures } from "./features.js";

const nicknameSchemas = new WeakMap();
const chatSchemas = new WeakMap();
const pushSchemas = new WeakMap();
const vapidKeys = new WeakMap();
const CHAT_SPAM_WINDOW_MS = 5 * 60 * 1000;
const CHAT_SPAM_LIMIT = 20;
const CHAT_SPAM_BAN_MS = 2 * 60 * 60 * 1000;
const CHAT_NAME_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CHAT_NAME_WORDS = [
  "potato", "noodle", "pickle", "waffle", "muffin", "pretzel", "biscuit", "nugget",
  "pancake", "taco", "burrito", "pudding", "cupcake", "meatball", "toaster", "walrus",
  "llama", "goblin", "gremlin", "penguin", "platypus", "hamster", "pigeon", "goose",
  "sloth", "yeti", "wombat", "narwhal", "raccoon", "cactus", "banana", "turnip",
  "spoon", "sock", "bagel", "blob", "dumpling", "wizard"
];

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(purgeDeletedArchive(env.DB));
    ctx.waitUntil(purgeDeletedCloud(env));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
        return Response.json({ success: false, error: 'Forbidden origin' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    if (['/metrolist', '/metrolist.html', '/metrolist/'].includes(url.pathname)) {
      url.pathname = '/deeplist.html';
      return Response.redirect(url.href, 302);
    }
    const appResponse = await handleAppAccounts(request, env, { isWebsiteAdmin: chatIsAdmin });
    if (appResponse) return appResponse;
    // Legacy deletion must share media/reaction cleanup with the current endpoint.
    if (request.method === 'DELETE' && /^\/api\/messages\/[A-Za-z0-9_-]{1,64}$/.test(url.pathname)) {
      url.pathname = url.pathname.replace('/api/messages/', '/api/chat/message/');
    }
    const activityResponse=await handleActivity(request,env,{getUser,getUserId,chatIsAdmin});
    if(activityResponse)return activityResponse;
    const deeplistResponse = await handleDeeplist(request, env, chatIsAdmin);
    if (deeplistResponse) return deeplistResponse;

    function getUserId(request) {
      const cookies = request.headers.get("Cookie") || "";
      const match = cookies.match(/(?:^|;\s*)deep_user=([^;]+)/);
      return match ? match[1] : null;
    }

    async function getUser(userId) {
      if (!userId || isChatAI(userId)) return null;

      return await env.DB
        .prepare("SELECT id, username FROM users WHERE id = ?")
        .bind(userId)
        .first();
    }

    async function ensureMainConversation(userId) {
      let main = await env.DB
        .prepare("SELECT id FROM conversations ORDER BY created_at ASC LIMIT 1")
        .first();

      if (!main) {
        const id = crypto.randomUUID();

        await env.DB
          .prepare(
            "INSERT INTO conversations (id, user_id, created_at) VALUES (?, ?, ?)"
          )
          .bind(id, userId, new Date().toISOString())
          .run();

        return id;
      }

      const mainId = main.id;

      return mainId;
    }

    // Timed lyrics belong to the full-song mode; iTunes preview offsets are unknown.
    if (url.pathname === "/api/lastfm/lyrics" && request.method === "GET") {
      const track = (url.searchParams.get("track") || "").trim();
      const artist = (url.searchParams.get("artist") || "").trim();
      const album = (url.searchParams.get("album") || "").trim();
      const wantedDuration = Number(url.searchParams.get("duration")) || 0;
      if (!track || !artist || track.length > 200 || artist.length > 200 || album.length > 300) {
        return Response.json({ lyrics: null }, { status: 400, headers: { "Cache-Control": "no-store" } });
      }
      const normalize = value => String(value || "").normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
      const title = value => String(value || "")
        .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s+[^)\]]*[)\]]/gi, "")
        .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, "").trim();
      const leadArtist = value => String(value || "").split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0].trim();
      if (!normalize(title(track)) || !normalize(leadArtist(artist))) {
        return Response.json({ lyrics: null }, { status: 400, headers: { "Cache-Control": "no-store" } });
      }
      try {
        const search = new URL("https://lrclib.net/api/search");
        search.searchParams.set("track_name", title(track));
        search.searchParams.set("artist_name", leadArtist(artist));
        const response = await fetch(search.toString(), {
          headers: { "User-Agent": "InsideDeepsWorld/1.0 (Last.fm lyrics card)" },
          signal: AbortSignal.timeout(6000), cf: { cacheTtl: 3600, cacheEverything: true }
        });
        if (!response.ok) throw new Error("Lyrics provider unavailable");
        const data = await response.json();
        let best = null, score = -1;
        for (const item of Array.isArray(data) ? data : []) {
          if (normalize(title(item.trackName)) !== normalize(title(track)) ||
              normalize(leadArtist(item.artistName)) !== normalize(leadArtist(artist))) continue;
          const plain = typeof item.plainLyrics === "string" ? item.plainLyrics.trim() : "";
          const timed = typeof item.syncedLyrics === "string" ? item.syncedLyrics : "";
          const text = plain || timed.split(/\r?\n/).map(line => line
            .replace(/^(?:\s*\[\d+:\d+(?:[.:]\d+)?\])+\s*/, "")
            .replace(/^\s*\[(?:ar|al|ti|by|offset|length|re|ve):[^\]]*\]\s*$/i, "")).join("\n").trim();
          if (!text && !item.instrumental) continue;
          const duration = Number(item.duration) || null;
          const value = (album && normalize(item.albumName) === normalize(album) ? 4 : 0) + (plain ? 2 : 0) +
            (wantedDuration && duration && Math.abs(duration - wantedDuration) <= 3 ? 10 : 0) + (wantedDuration && timed ? 3 : 0);
          if (value > score) { best = { lyrics: text || null, syncedLyrics: timed.trim() || null, duration, instrumental: !!item.instrumental, source: "LRCLIB" }; score = value; }
        }
        return Response.json(best || { lyrics: null, syncedLyrics: null, duration: null, instrumental: false, source: "LRCLIB" }, {
          headers: { "Cache-Control": "public, max-age=600" }
        });
      } catch {
        return Response.json({ lyrics: null, unavailable: true }, {
          status: 502, headers: { "Cache-Control": "no-store" }
        });
      }
    }

    // Full-song lookup: the API key stays server-side; cache contains public metadata only.
    if (url.pathname === "/api/lastfm/full-song" && request.method === "GET") {
      const track = (url.searchParams.get("track") || "").trim();
      const artist = (url.searchParams.get("artist") || "").trim();
      const reply = (body, status = 200, ttl = 600) => Response.json(body, {
        status, headers: { "Cache-Control": ttl ? `public, max-age=${ttl}` : "no-store" }
      });
      if (!track || !artist || track.length > 200 || artist.length > 200) return reply({ video: null }, 400, 0);
      if (!env.YOUTUBE_API_KEY) return reply({ video: null, configured: false }, 200, 0);
      const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
      const credits = s => String(s || "").replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s+[^)\]]*[)\]]/gi, "")
        .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, "").trim();
      const cleanTitle = s => credits(String(s || "").replace(/&amp;/gi, "&").replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"').replace(/\b(?:official\s+)?(?:music\s+video|audio|video|visualizer|lyric\s+video|lyrics|hd|4k)\b/gi, ""));
      const nt = norm(credits(track)), na = norm(credits(artist));
      if (!nt || !na) return reply({ video: null }, 400, 0);
      const cacheKey = new Request(`${url.origin}/__full_song_cache?v=1&track=${encodeURIComponent(nt)}&artist=${encodeURIComponent(na)}`);
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const cached = cache && await cache.match(cacheKey);
      if (cached) return cached;
      try {
        const query = new URL("https://www.googleapis.com/youtube/v3/search");
        for (const [k, v] of Object.entries({ part: "snippet", q: `${artist} ${track}`, type: "video", maxResults: "10",
          videoEmbeddable: "true", videoSyndicated: "true", key: env.YOUTUBE_API_KEY })) query.searchParams.set(k, v);
        const search = await fetch(query, { signal: AbortSignal.timeout(7000) });
        if (!search.ok) throw new Error("YouTube search unavailable");
        const data = await search.json();
        const candidates = [];
        for (const item of data.items || []) {
          const id = item.id?.videoId, s = item.snippet || {}, raw = norm(s.title), title = norm(cleanTitle(s.title));
          if (!/^[A-Za-z0-9_-]{11}$/.test(id || "")) continue;
          const versions = ["remix", "live", "cover", "karaoke", "slowed", "sped", "reverb", "reaction", "nightcore"];
          if (versions.some(word => new RegExp(`\\b${word}\\b`).test(raw) && !new RegExp(`\\b${word}\\b`).test(nt))) continue;
          const channel = norm(s.channelTitle).replace(/\s+/g, ""), artistKey = na.replace(/\s+/g, "");
          const officialChannel = [artistKey, `${artistKey}vevo`, `${artistKey}topic`, `${artistKey}official`].includes(channel);
          // Conservative matching: artist-owned/Topic channel plus an exact cleaned title.
          if (!officialChannel || ![nt, `${na} ${nt}`, `${nt} ${na}`].includes(title)) continue;
          const score = (channel.endsWith("topic") ? 8 : 0) + (/official audio/i.test(s.title) ? 6 : 0) + (/official/i.test(s.title) ? 2 : 0);
          candidates.push({ id, title: s.title, channel: s.channelTitle, score });
        }
        let video = null;
        if (candidates.length) {
          const detailsUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
          for (const [k, v] of Object.entries({ part: "contentDetails,status,snippet", id: candidates.map(x => x.id).join(","), key: env.YOUTUBE_API_KEY })) detailsUrl.searchParams.set(k, v);
          const detailsResponse = await fetch(detailsUrl, { signal: AbortSignal.timeout(7000) });
          if (!detailsResponse.ok) throw new Error("YouTube details unavailable");
          const details = await detailsResponse.json();
          const eligible = candidates.map(candidate => {
            const d = (details.items || []).find(x => x.id === candidate.id);
            const m = d?.contentDetails?.duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
            const duration = m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : 0;
            if (!duration || duration > 1800 || !d.status?.embeddable || d.status.privacyStatus !== "public" ||
                (d.snippet?.liveBroadcastContent && d.snippet.liveBroadcastContent !== "none")) return null;
            return { ...candidate, duration };
          }).filter(Boolean).sort((a, b) => b.score - a.score);
          if (eligible.length) { const { score, ...chosen } = eligible[0]; video = { ...chosen, url: `https://www.youtube.com/watch?v=${chosen.id}` }; }
        }
        const result = reply({ video, configured: true }, 200, video ? 86400 : 3600);
        if (cache) { const write = cache.put(cacheKey, result.clone()); if (ctx?.waitUntil) ctx.waitUntil(write); else await write; }
        return result;
      } catch {
        return reply({ video: null, unavailable: true }, 502, 0);
      }
    }

    // Preview lookup is independent of Last.fm credentials and all database state.
    if (url.pathname === "/api/lastfm/preview" && request.method === "GET") {
      const track = (url.searchParams.get("track") || "").trim();
      const artist = (url.searchParams.get("artist") || "").trim();
      const reply = (body, status = 200, ttl = 0) => Response.json(body, {
        status, headers: { "Cache-Control": ttl ? `public, max-age=${ttl}` : "no-store" }
      });
      if (!track || !artist || track.length > 200 || artist.length > 200) return reply({ preview: null, reason: "bad_input" }, 400);
      const normalize = value => String(value || "").normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
      // Guest credits and punctuation can differ; recording/version labels must still match.
      const titleKey = value => normalize(String(value || "")
        .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s+[^)\]]*[)\]]/gi, "")
        .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, "")).replace(/\s/g, "");
      const artistKey = value => normalize(String(value || "")
        .split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0]).replace(/^the\s+/, "").replace(/\s/g, "");
      const wantedTitle = titleKey(track), wantedArtist = artistKey(artist);
      const safeHTTPS = value => {
        try { const parsed = new URL(value); return parsed.protocol === "https:" ? parsed.href : ""; }
        catch { return ""; }
      };
      if (!wantedTitle || !wantedArtist) return reply({ preview: null, reason: "bad_input" }, 400);
      // Versioned, success-only cache. Never retain Apple errors or old negative results.
      const cache = typeof caches !== "undefined" ? caches.default : null;
      const cacheKey = new Request(`${url.origin}/__preview_cache?v=2&track=${encodeURIComponent(wantedTitle)}&artist=${encodeURIComponent(wantedArtist)}`);
      try { const hit = cache && await cache.match(cacheKey); if (hit) return hit; } catch { /* Cache failure must not prevent lookup. */ }
      const diagnostics = [];
      for (const country of ["IN", "US"]) {
        const debug = { country, status: null, resultCount: 0, rejected: { kind: 0, url: 0, title: 0, artist: 0 } };
        diagnostics.push(debug);
        try {
          const search = new URL("https://itunes.apple.com/search");
          for (const [k, v] of Object.entries({ term: track + " " + artist, media: "music", entity: "song", country, limit: "50" })) search.searchParams.set(k, v);
          const response = await fetch(search.toString(), {
            signal: AbortSignal.timeout(12000), cache: "no-store", cf: { cacheTtl: 0, cacheEverything: false }
          });
          debug.status = response.status;
          if (!response.ok) { debug.error = "provider_error"; continue; }
          const data = await response.json();
          if (!Array.isArray(data.results)) { debug.error = "provider_error"; continue; }
          debug.resultCount = data.results.length;
          let best = null, bestScore = -1;
          for (const item of data.results) {
            if (item.kind !== "song") { debug.rejected.kind++; continue; }
            if (!safeHTTPS(item.previewUrl)) { debug.rejected.url++; continue; }
            if (titleKey(item.trackName) !== wantedTitle) { debug.rejected.title++; continue; }
            if (artistKey(item.artistName) !== wantedArtist) { debug.rejected.artist++; continue; }
            const score = (normalize(item.trackName) === normalize(track) ? 4 : 0) + (normalize(item.artistName) === normalize(artist) ? 2 : 0);
            if (score > bestScore) { best = item; bestScore = score; }
          }
          if (!best) continue;
          const result = reply({ preview: {
            url: safeHTTPS(best.previewUrl), track: best.trackName, artist: best.artistName,
            album: best.collectionName || "", storeUrl: safeHTTPS(best.trackViewUrl), duration: 30
          }, reason: null, country, diagnostics }, 200, 600);
          if (cache) {
            const write = cache.put(cacheKey, result.clone()).catch(() => {});
            if (ctx?.waitUntil) ctx.waitUntil(write); else await write;
          }
          return result;
        } catch (error) {
          debug.error = error.name === "TimeoutError" || error.name === "AbortError" ? "timeout" : "provider_error";
        }
      }
      const failed = diagnostics.filter(item => item.error);
      const reason = failed.length ? (failed.every(item => item.error === "timeout") ? "timeout" : "provider_error") : "no_match";
      return reply({ preview: null, reason, unavailable: !!failed.length, diagnostics }, failed.length ? 502 : 200);
    }

    // Last.fm: public "now playing" for Deep (API key stays server-side).
    // Remembers the last detected Now Playing track in its own D1 table so it
    // can still be shown (playing: false) when nothing is playing.
    if (url.pathname === "/api/lastfm/now-playing" && request.method === "GET") {
      const headers = { "Cache-Control": "no-store" };
      const offline = { connected: false, playing: false, track: null };

      if (!env.LASTFM_API_KEY || !env.LASTFM_USERNAME) {
        return Response.json(offline, { headers });
      }

      // Isolated storage: touches only the lastfm_last_track table.
      // Failures here never break the endpoint.
      async function ensureLastfmTable() {
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS lastfm_last_track (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            name TEXT NOT NULL,
            artist TEXT NOT NULL,
            album TEXT NOT NULL,
            image TEXT NOT NULL,
            url TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        `).run();
      }

      async function saveLastTrack(track) {
        try {
          await ensureLastfmTable();
          // Only writes when the track actually changed.
          await env.DB.prepare(`
            INSERT INTO lastfm_last_track (id, name, artist, album, image, url, updated_at)
            VALUES (1, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              artist = excluded.artist,
              album = excluded.album,
              image = excluded.image,
              url = excluded.url,
              updated_at = excluded.updated_at
            WHERE lastfm_last_track.name != excluded.name
               OR lastfm_last_track.artist != excluded.artist
               OR lastfm_last_track.album != excluded.album
          `).bind(
            track.name,
            track.artist,
            track.album,
            track.image,
            track.url,
            new Date().toISOString()
          ).run();
        } catch {}
      }

      async function loadLastTrack() {
        try {
          await ensureLastfmTable();
          const row = await env.DB
            .prepare("SELECT name, artist, album, image, url FROM lastfm_last_track WHERE id = 1")
            .first();
          if (!row) return null;
          return {
            name: row.name,
            artist: row.artist,
            album: row.album,
            image: row.image,
            url: row.url
          };
        } catch {
          return null;
        }
      }

      try {
        const api = new URL("https://ws.audioscrobbler.com/2.0/");
        api.searchParams.set("method", "user.getrecenttracks");
        api.searchParams.set("user", env.LASTFM_USERNAME);
        api.searchParams.set("api_key", env.LASTFM_API_KEY);
        api.searchParams.set("format", "json");
        api.searchParams.set("limit", "1");

        const response = await fetch(api.toString(), {
          cf: { cacheTtl: 5, cacheEverything: true }
        });
        if (!response.ok) {
          return Response.json(offline, { status: 502, headers });
        }

        const data = await response.json();
        if (data?.error) {
          return Response.json(offline, { status: 502, headers });
        }

        const raw = data?.recenttracks?.track;
        const item = Array.isArray(raw) ? raw[0] : raw;

        if (!item || item["@attr"]?.nowplaying !== "true") {
          return Response.json(
            { connected: true, playing: false, track: await loadLastTrack() },
            { headers }
          );
        }

        const images = Array.isArray(item.image) ? item.image : [];
        const image =
          (images.find(i => i.size === "extralarge") ||
            images[images.length - 1] ||
            {})["#text"] || "";

        const track = {
          name: item.name || "Unknown track",
          artist: item.artist?.["#text"] || item.artist?.name || "",
          album: item.album?.["#text"] || "",
          image,
          url: item.url || ""
        };

        await saveLastTrack(track);

        return Response.json(
          { connected: true, playing: true, track },
          { headers }
        );
      } catch {
        return Response.json(offline, { status: 502, headers });
      }
    }

    // Visitor Last.fm linking was removed; owner Now Playing above stays intact.
    if (["/lastfm/login", "/lastfm/callback", "/api/lastfm/me", "/api/lastfm/disconnect", "/api/lastfm/listeners"].includes(url.pathname)) {
      return Response.json({ success: false, error: "Visitor Last.fm connections are no longer available" }, { status: 410, headers: { "Cache-Control": "no-store" } });
    }

    // Retire the removed private-corner API. Public galleries require no password.
    if (url.pathname === "/api/check-password") {
      return Response.json({ success: false, error: "Private sections have been removed. Explore /memories or /media/." }, { status: 410, headers: { "Cache-Control": "no-store" } });
    }

    if (url.pathname === '/api/chat/ai/status' && request.method === 'GET') {
      try {
        const status = await deepAIStatus(env, url.searchParams.get('message_id'));
        return Response.json(status, { status: status.success ? 200 : 400, headers: { 'Cache-Control': 'no-store' } });
      } catch {
        return Response.json({ success: false, available: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    // Chat identity: only usernames change; cookies and ownership IDs stay the same.
    function randomNameNumber(max) {
      const bytes = new Uint32Array(1);
      crypto.getRandomValues(bytes);
      return bytes[0] % max;
    }

    function* defaultNameCandidates() {
      const words = [...CHAT_NAME_WORDS];
      for (let i = 0; i < 3; i++) {
        yield "damn_" + words.splice(randomNameNumber(words.length), 1)[0];
      }
      for (let i = 0; i < 24; i++) {
        yield "damn_" + CHAT_NAME_WORDS[randomNameNumber(CHAT_NAME_WORDS.length)] + (10 + randomNameNumber(90));
      }
      for (let i = 0; i < 32; i++) {
        yield "damn_human" + (100000 + randomNameNumber(900000));
      }
    }

    async function ensureNicknameSchema() {
      await ensureIdentitySchema(env.DB);
      if (!nicknameSchemas.has(env.DB)) {
        const ready = (async () => {
          await env.DB.prepare(`CREATE TABLE IF NOT EXISTS chat_nicknames (
            user_id TEXT PRIMARY KEY,
            default_username TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0
          )`).run();
          for (const column of ["last_changed", "spam_warned_at", "spam_banned_until"]) {
            try {
              await env.DB.prepare(`ALTER TABLE chat_nicknames ADD COLUMN ${column} INTEGER`).run();
            } catch (error) {
              const columns = await env.DB.prepare("PRAGMA table_info(chat_nicknames)").all();
              if (!columns.results.some(item => item.name === column)) throw error;
            }
          }
        })().catch(error => { nicknameSchemas.delete(env.DB); throw error; });
        nicknameSchemas.set(env.DB, ready);
      }
      await nicknameSchemas.get(env.DB);
    }

    async function nicknameProfile(userId) {
      return env.DB.prepare("SELECT default_username, revision, last_changed FROM chat_nicknames WHERE user_id = ?").bind(userId).first();
    }

    // Reserve both displayed names and default names, case-insensitively.
    const availableNameSQL = `NOT EXISTS (
      SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id != ?
    ) AND NOT EXISTS (
      SELECT 1 FROM chat_nicknames WHERE default_username = ? COLLATE NOCASE AND user_id != ?
    )`;

    async function migrateDisplayName(user, username, profile) {
      const results = await env.DB.batch([
        env.DB.prepare(`UPDATE users SET username = ? WHERE id = ? AND username = ?
          AND EXISTS (SELECT 1 FROM chat_nicknames WHERE user_id = ? AND revision = ?)
          AND ${availableNameSQL}`)
          .bind(username, user.id, user.username, user.id, profile.revision, username, user.id, username, user.id),
        env.DB.prepare(`UPDATE chat_nicknames SET revision = revision + 1 WHERE user_id = ? AND revision = ?
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND username = ?)
          AND ${availableNameSQL}`)
          .bind(user.id, profile.revision, user.id, username, username, user.id, username, user.id)
      ]);
      return Boolean(results[0].meta.changes);
    }

    async function migrateChatIdentity(user) {
      await ensureActivity(env.DB);
      await ensureNicknameSchema();
      await env.DB.prepare("INSERT OR IGNORE INTO chat_nicknames (user_id, default_username) VALUES (?, ?)").bind(user.id, user.username).run();
      let profile = await nicknameProfile(user.id);
      if (await env.DB.prepare('SELECT user_id FROM chat_identity WHERE user_id=?').bind(user.id).first()) return user;
      if (!/^damn/i.test(profile.default_username)) {
        let migrated = false;
        for (const username of defaultNameCandidates()) {
          const fresh = await getUser(user.id);
          profile = await nicknameProfile(user.id);
          if (/^damn/i.test(profile.default_username)) { migrated = true; break; }
          const legacy = /^User\d+$/.test(fresh.username);
          const statements = legacy ? [
            env.DB.prepare(`UPDATE users SET username = ? WHERE id = ? AND username = ?
              AND EXISTS (SELECT 1 FROM chat_nicknames WHERE user_id = ? AND default_username = ? AND revision = ?)
              AND ${availableNameSQL}`)
              .bind(username, user.id, fresh.username, user.id, profile.default_username, profile.revision, username, user.id, username, user.id),
            env.DB.prepare(`UPDATE chat_nicknames SET default_username = ?, revision = revision + 1
              WHERE user_id = ? AND default_username = ? AND revision = ?
              AND EXISTS (SELECT 1 FROM users WHERE id = ? AND username = ?)
              AND ${availableNameSQL}`)
              .bind(username, user.id, profile.default_username, profile.revision, user.id, username, username, user.id, username, user.id)
          ] : [
            env.DB.prepare(`UPDATE chat_nicknames SET default_username = ?, revision = revision + 1
              WHERE user_id = ? AND default_username = ? AND revision = ? AND ${availableNameSQL}`)
              .bind(username, user.id, profile.default_username, profile.revision, username, user.id, username, user.id)
          ];
          const results = await env.DB.batch(statements);
          if (results[results.length - 1].meta.changes) { migrated = true; break; }
        }
        if (!migrated) throw new Error("Could not reserve a default username");
      }
      user = await getUser(user.id);
      profile = await nicknameProfile(user.id);
      if (!/^User\d+$/.test(user.username)) return user;
      if (await migrateDisplayName(user, profile.default_username, profile)) return getUser(user.id);
      return getUser(user.id);
    }

    if (url.pathname === "/api/user" && request.method === "GET") {
      try {
        const existingUser = await getUser(getUserId(request));
        if (existingUser) {
          return Response.json({ success: true, user: { ...await migrateChatIdentity(existingUser), ...await identityFor(env.DB,existingUser.id) } }, { headers: { "Cache-Control": "no-store", "Set-Cookie": `deep_user=${existingUser.id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly; Secure` } });
        }
        await ensureNicknameSchema();
        const id = crypto.randomUUID();
        for (const username of defaultNameCandidates()) {
          const results = await env.DB.batch([
            env.DB.prepare(`INSERT INTO users (id, username, created_at)
              SELECT ?, ?, ? WHERE ${availableNameSQL}`)
              .bind(id, username, new Date().toISOString(), username, id, username, id),
            env.DB.prepare(`INSERT OR IGNORE INTO chat_nicknames (user_id, default_username)
              SELECT id, username FROM users WHERE id = ?`).bind(id)
          ]);
          if (!results[0].meta.changes) continue;
          return new Response(JSON.stringify({ success: true, user: { id, username } }), {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              "Set-Cookie": `deep_user=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly; Secure`
            }
          });
        }
        throw new Error("No username available");
      } catch {
        return Response.json({ success: false, error: "Could not create user" }, { status: 500, headers: { "Cache-Control": "no-store" } });
      }
    }

    if (url.pathname === "/api/user/nickname" && ["GET", "POST"].includes(request.method)) {
      const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
      const invalidName = "Use 2–24 characters: letters, numbers, dots, underscores or hyphens.";
      const takenName = "This username is already taken.";
      try {
        let user = await getUser(getUserId(request));
        if (!user) return reply({ success: false, error: "Please reload the page before choosing a nickname." }, 401);
        let nickname;
        const previousIdentity=await identityFor(env.DB,user.id);
        let symbol=previousIdentity.symbol,color=previousIdentity.color;
        if (request.method === "POST") {
          const origin = request.headers.get("Origin");
          if ((origin && origin !== url.origin) || request.headers.get("Sec-Fetch-Site")==="cross-site" || !request.headers.get("Content-Type")?.startsWith("application/json")) {
            return reply({ success: false, error: "Invalid request." }, 403);
          }
          const raw = await request.text();
          if (raw.length > 512) return reply({ success: false, error: invalidName }, 400);
          let body; try { body = JSON.parse(raw); } catch { return reply({ success: false, error: "Invalid request." }, 400); }
          if (typeof body?.nickname !== "string") return reply({ success: false, error: "Enter a nickname or leave it blank." }, 400);
          symbol=body.symbol??symbol;color=body.color??color;
          if(!validIdentity(symbol,color))return reply({success:false,error:"Choose a symbol and colour from the available options."},400);
          nickname = body.nickname.normalize("NFKC").trim().replace(/\s+/g, " ");
          if (["deepai", "s.ai", "sai", "both"].includes(nickname.toLowerCase())) return reply({ success: false, error: "That name is reserved for the AI assistant." }, 409);
          // Keep the established allowed-character check.
          if (nickname && (Array.from(nickname).length < 2 || Array.from(nickname).length > 24 || !/^[\p{L}\p{M}\p{N} ._'-]+$/u.test(nickname))) {
            return reply({ success: false, error: invalidName }, 400);
          }
          if (Array.from(nickname).length > 24) return reply({ success: false, error: invalidName }, 400);
        }
        user = await migrateChatIdentity(user);
        let profile = await nicknameProfile(user.id);
        if (request.method === "POST") {
          const admin = await chatIsAdmin(request);
          let saved = false;
          for (let attempt = 0; attempt < 3; attempt++) {
            user = await getUser(user.id);
            profile = await nicknameProfile(user.id);
            const username = nickname || profile.default_username;
            const now = Date.now(), cutoff = now - CHAT_NAME_COOLDOWN_MS;
            const allowName=Number(admin||username===user.username);
            // Both statements repeat the eligibility and availability guards.
            // A taken-name attempt updates neither username nor last_changed.
            const results = await env.DB.batch([
              env.DB.prepare(`UPDATE users SET username = ? WHERE id = ? AND username = ?
                AND EXISTS (SELECT 1 FROM chat_nicknames WHERE user_id = ? AND revision = ?
                  AND (? = 1 OR last_changed IS NULL OR last_changed <= ?))
                AND ${availableNameSQL}`)
                .bind(username, user.id, user.username, user.id, profile.revision, allowName, cutoff, username, user.id, username, user.id),
              env.DB.prepare(`UPDATE chat_nicknames SET last_changed = CASE WHEN ?=1 THEN ? ELSE last_changed END, revision = revision + 1
                WHERE user_id = ? AND revision = ? AND (? = 1 OR last_changed IS NULL OR last_changed <= ?)
                AND EXISTS (SELECT 1 FROM users WHERE id = ? AND username = ?)
                AND ${availableNameSQL}`)
                .bind(Number(username!==user.username),now, user.id, profile.revision, allowName, cutoff, user.id, username, username, user.id, username, user.id),
              env.DB.prepare(`INSERT INTO chat_identity(user_id,symbol,color,revision)
                SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM chat_nicknames WHERE user_id=? AND revision=?)
                  AND EXISTS(SELECT 1 FROM users WHERE id=? AND username=?)
                  AND NOT EXISTS(SELECT 1 FROM chat_identity WHERE user_id=? AND revision>=?)
                ON CONFLICT(user_id) DO UPDATE SET symbol=excluded.symbol,color=excluded.color,revision=excluded.revision`)
                .bind(user.id,symbol,color,profile.revision+1,user.id,profile.revision+1,user.id,username,user.id,profile.revision+1)
            ]);
            if (results[0].meta.changes && results[1].meta.changes && results[2].meta.changes) { saved = true; break; }
            const latest = await nicknameProfile(user.id);
            if (latest.revision !== profile.revision) continue;
            if (!admin && latest.last_changed !== null && latest.last_changed > cutoff) {
              const hours = Math.max(1, Math.ceil((latest.last_changed + CHAT_NAME_COOLDOWN_MS - now) / 3600000));
              return reply({ success: false, error: `You can change your name again in ${hours} hours. Symbol and colour can still be changed.` }, 429);
            }
            return reply({ success: false, error: takenName }, 409);
          }
          if (!saved) return reply({ success: false, error: "Name changed in another tab. Reload and try again." }, 409);
          user = await getUser(user.id);
          profile = await nicknameProfile(user.id);
        }
        await linkChatIdentity(request,env.DB,{owner:request.method==='POST'&&await chatIsAdmin(request)});
        return reply({ success: true, user:{...user,...await identityFor(env.DB,user.id)}, nickname: user.username === profile.default_username ? "" : user.username,
          defaultName:profile.default_username,nextNameChangeAt:profile.last_changed?profile.last_changed+CHAT_NAME_COOLDOWN_MS:null });
      } catch {
        return reply({ success: false, error: "Could not save your nickname. Try again." }, 500);
      }
    }

    // GLOBAL GLITCH RUN LEADERBOARD
    // The table is created lazily so no separate D1 migration is required.
    if (
      url.pathname === "/api/arcade/leaderboard" &&
      (request.method === "GET" || request.method === "POST")
    ) {
      try {
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS arcade_scores (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            score INTEGER NOT NULL,
            player_key TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        `).run();

        if (request.method === "GET") {
          const result = await env.DB
            .prepare(`
              SELECT name, score
              FROM arcade_scores
              ORDER BY score DESC, updated_at ASC
              LIMIT 5
            `)
            .all();

          return Response.json({
            success: true,
            leaderboard: result.results
          });
        }

        const body = await request.json();
        const name =
          typeof body.name === "string"
            ? body.name.trim().replace(/\s+/g, " ")
            : "";
        const score = Number(body.score);

        if (!name || name.length > 32) {
          return Response.json(
            { success: false, error: "Valid name is required" },
            { status: 400 }
          );
        }

        if (!Number.isSafeInteger(score) || score < 0 || score > 100000000) {
          return Response.json(
            { success: false, error: "Invalid score" },
            { status: 400 }
          );
        }

        const now = new Date().toISOString();

        // A browser keeps one player key. If the same player submits again,
        // only their personal best is retained.
        const playerKey =
          typeof body.player_key === "string" &&
          /^[a-zA-Z0-9_-]{16,80}$/.test(body.player_key)
            ? body.player_key
            : null;

        if (playerKey) {
          const existing = await env.DB
            .prepare(
              "SELECT id, score FROM arcade_scores WHERE player_key = ? LIMIT 1"
            )
            .bind(playerKey)
            .first();

          if (existing) {
            if (score > existing.score) {
              await env.DB
                .prepare(
                  "UPDATE arcade_scores SET name = ?, score = ?, updated_at = ? WHERE id = ?"
                )
                .bind(name, score, now, existing.id)
                .run();
            }
          } else {
            await env.DB
              .prepare(
                "INSERT INTO arcade_scores (name, score, player_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
              )
              .bind(name, score, playerKey, now, now)
              .run();
          }
        } else {
          // Fallback for older clients without a player key.
          const existing = await env.DB
            .prepare(
              "SELECT id, score FROM arcade_scores WHERE name = ? ORDER BY score DESC LIMIT 1"
            )
            .bind(name)
            .first();

          if (existing) {
            if (score > existing.score) {
              await env.DB
                .prepare(
                  "UPDATE arcade_scores SET score = ?, updated_at = ? WHERE id = ?"
                )
                .bind(score, now, existing.id)
                .run();
            }
          } else {
            await env.DB
              .prepare(
                "INSERT INTO arcade_scores (name, score, player_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
              )
              .bind(name, score, null, now, now)
              .run();
          }
        }

        const result = await env.DB
          .prepare(`
            SELECT name, score
            FROM arcade_scores
            ORDER BY score DESC, updated_at ASC
            LIMIT 5
          `)
          .all();

        return Response.json({
          success: true,
          leaderboard: result.results
        });
      } catch {
        return Response.json(
          { success: false, error: "Leaderboard unavailable" },
          { status: 500 }
        );
      }
    }

    // Return shared conversation ID
    if (url.pathname === "/api/conversations" && request.method === "POST") {
      try {
        const userId = getUserId(request);
        const user = await getUser(userId);

        if (!user) {
          return Response.json(
            { success: false, error: "User not found" },
            { status: 401 }
          );
        }

        const conversationId = await ensureMainConversation(user.id);

        return Response.json({
          success: true,
          conversation_id: conversationId
        });
      } catch {
        return Response.json(
          {
            success: false,
            error: "Could not create conversation"
          },
          { status: 500 }
        );
      }
    }

    // One persistent moderation gate for legacy text, current text/images and voice.
    if (request.method === "POST" && ["/api/messages", "/api/chat/send", "/api/chat/voice"].includes(url.pathname)) {
      try {
        const origin = request.headers.get("Origin");
        if (origin && origin !== url.origin) {
          return Response.json({ success: false, error: "Forbidden origin" }, { status: 403 });
        }
        const user = await getUser(getUserId(request));
        if (user) {
          await ensureNicknameSchema();
          await env.DB.prepare("INSERT OR IGNORE INTO chat_nicknames (user_id, default_username) VALUES (?, ?)")
            .bind(user.id, user.username).run();
          const now = Date.now();
          const state = await env.DB.prepare("SELECT spam_banned_until FROM chat_nicknames WHERE user_id = ?").bind(user.id).first();
          const blocked = until => Response.json({ success: false,
            error: "Spam detected. You're banned from chat for 2 hours.", banned_until: until
          }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil((until - now) / 1000))) } });
          if (Number(state?.spam_banned_until || 0) > now) return blocked(state.spam_banned_until);
          const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE sender_id = ? AND created_at > ?")
            .bind(user.id, new Date(now - CHAT_SPAM_WINDOW_MS).toISOString()).first();
          if (Number(count?.n || 0) >= CHAT_SPAM_LIMIT) {
            // A single statement serializes warning -> ban, without extending an active ban.
            const result = await env.DB.prepare(`UPDATE chat_nicknames SET
              spam_banned_until = CASE
                WHEN spam_banned_until > ? THEN spam_banned_until
                WHEN spam_warned_at > ? THEN ? ELSE NULL END,
              spam_warned_at = CASE
                WHEN spam_banned_until > ? THEN spam_warned_at
                WHEN spam_warned_at > ? THEN NULL ELSE ? END
              WHERE user_id = ? RETURNING spam_warned_at, spam_banned_until`)
              .bind(now, now - CHAT_SPAM_BAN_MS, now + CHAT_SPAM_BAN_MS,
                now, now - CHAT_SPAM_BAN_MS, now, user.id).first();
            if (Number(result?.spam_banned_until || 0) > now) return blocked(result.spam_banned_until);
            return Response.json({ success: false, error: "Spam detected",
              warning: "Wait before sending again. Repeat spam within 2 hours causes a 2-hour chat ban."
            }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });
          }
        }
      } catch {
        return Response.json({ success: false, error: "Could not check chat limits" }, { status: 503 });
      }
    }

    // Send new message or reply
    if (url.pathname === "/api/messages" && request.method === "POST") {
      try {
        const userId = getUserId(request);
        const user = await getUser(userId);

        if (!user) {
          return Response.json(
            { success: false, error: "User not found" },
            { status: 401 }
          );
        }

        const body = await request.json();

        const message =
          typeof body.message === "string"
            ? body.message.trim()
            : "";

        const parentId = body.parent_id || null;

        if (message.length > 1000) return Response.json({ success: false, error: "Message is too long" }, { status: 400 });
        if (!message) {
          return Response.json(
            { success: false, error: "Message is required" },
            { status: 400 }
          );
        }

        const conversationId = await ensureMainConversation(user.id);

        if (parentId) {
          const parent = await env.DB
            .prepare(
              "SELECT id FROM messages WHERE id = ? AND conversation_id = ?"
            )
            .bind(parentId, conversationId)
            .first();

          if (!parent) {
            return Response.json(
              {
                success: false,
                error: "Parent message not found"
              },
              { status: 400 }
            );
          }
        }

        const messageId = crypto.randomUUID();

        await env.DB
          .prepare(
            `INSERT INTO messages
            (id, conversation_id, sender_id, message, parent_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(
            messageId,
            conversationId,
            user.id,
            message,
            parentId,
            new Date().toISOString()
          )
          .run();
        await recordAudit(env.DB,user,'message_sent',messageId,{type:'text'});
        const ai = await queueDeepAI(env, ctx, { id: messageId, sender_id: user.id, message, parent_id: parentId }, request);
        return Response.json({
          success: true,
          message_id: messageId,
          ai,
          conversation_id: conversationId
        });
      } catch {
        return Response.json(
          {
            success: false,
            error: "Could not send message"
          },
          { status: 500 }
        );
      }
    }

    // Conversations list
    if (url.pathname === "/api/conversations" && request.method === "GET") {
      try {
        const userId = getUserId(request);

        if (!userId) {
          return Response.json({
            success: true,
            conversations: []
          });
        }

        const user = await getUser(userId);

        if (!user) {
          return Response.json({
            success: true,
            conversations: []
          });
        }

        const mainId = await ensureMainConversation(user.id);

        const result = await env.DB
          .prepare(
            `SELECT
              c.id,
              'All conversations' AS username,
              c.created_at,
              (
                SELECT m.message
                FROM messages m
                ORDER BY m.created_at DESC
                LIMIT 1
              ) AS last_message,
              (
                SELECT m.created_at
                FROM messages m
                ORDER BY m.created_at DESC
                LIMIT 1
              ) AS last_message_time,
              (
                SELECT COUNT(*)
                FROM messages m
              ) AS message_count
            FROM conversations c
            WHERE c.id = ?`
          )
          .bind(mainId)
          .all();

        return Response.json({
          success: true,
          conversations: result.results
        });
      } catch {
        return Response.json(
          {
            success: false,
            error: "Could not load conversations"
          },
          { status: 500 }
        );
      }
    }

    // Load shared conversation
    const conversationMatch =
      url.pathname.match(/^\/api\/conversations\/([^/]+)$/);

    if (conversationMatch && request.method === "GET") {
      try {
        const userId = getUserId(request);
        const user = await getUser(userId);

        if (!user) {
          return Response.json(
            {
              success: false,
              error: "User not found"
            },
            { status: 401 }
          );
        }

        const mainId = await ensureMainConversation(user.id);

        const result = await env.DB
          .prepare(
            `SELECT
              m.id,
              m.message,
              m.parent_id,
              m.created_at,
              m.sender_id,
              u.username,
              pu.username AS parent_username
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            LEFT JOIN messages pm ON pm.id = m.parent_id
            LEFT JOIN users pu ON pu.id = pm.sender_id
            ORDER BY m.created_at ASC, m.id ASC`
          )
          .all();

        return Response.json({
          success: true,
          conversation_id: mainId,
          messages: result.results.map(({ sender_id, ...message }) => ({ ...message, ai: isChatAI(sender_id), mine: sender_id === user.id }))
        }, { headers: { 'Cache-Control': 'no-store' } });
      } catch {
        return Response.json(
          {
            success: false,
            error: "Could not load messages"
          },
          { status: 500 }
        );
      }
    }

    // ---------------------------------------------------------------
    // Chat v2 (additive): read-only feed, polling state, image sharing
    // (R2), inline delete, admin delete. Never alters or drops existing
    // message data. Legacy routes use the same ownership and deletion rules.
    // ---------------------------------------------------------------
    const CHAT_MAX_TEXT = 1000;
    const CHAT_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
    const CHAT_MAX_UPLOAD_BYTES = 8.5 * 1024 * 1024;
    const CHAT_IMG_LIMIT = { count: 10, windowMs: 60 * 60 * 1000 };
    const chatHeaders = { "Cache-Control": "no-store" };

    async function ensureChatSchema() {
      if (chatSchemas.has(env.DB)) return chatSchemas.get(env.DB);
      const ready = env.DB.batch([
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS message_images (
            message_id TEXT PRIMARY KEY,
            r2_key TEXT NOT NULL,
            content_type TEXT NOT NULL,
            size INTEGER NOT NULL,
            created_at TEXT NOT NULL
          )
        `),
        env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at)"),
        env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_messages_sender_created ON messages(sender_id, created_at)")
      ]);
      chatSchemas.set(env.DB, ready);
      try { await ready; } catch (error) { chatSchemas.delete(env.DB); throw error; }
    }

    function chatSniffImage(bytes) {
      const b = bytes;
      if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
      if (b.length > 7 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
          b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
      if (b.length > 5 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 &&
          (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "image/gif";
      if (b.length > 11 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
          b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
      return null;
    }

    async function chatIsAdmin(request) {
      const given = request.headers.get("X-Admin-Key") || "";
      const real = env.ADMIN_KEY || "";
      if (real.length < 12 || !given) return false;
      const enc = new TextEncoder();
      const [a, b] = await Promise.all([
        crypto.subtle.digest("SHA-256", enc.encode(given)),
        crypto.subtle.digest("SHA-256", enc.encode(real))
      ]);
      const x = new Uint8Array(a), y = new Uint8Array(b);
      let diff = 0;
      for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
      return diff === 0;
    }


    // ---------------------------------------------------------------
    // Push notifications (additive). Payload-less Web Push signed with
    // VAPID; the service worker fetches the newest message itself.
    // Keys are generated once and kept in D1 (no secrets to paste).
    // ---------------------------------------------------------------
    const b64u = (buf) => {
      let s = "";
      const u = new Uint8Array(buf);
      for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
      return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    const b64uToBytes = (str) => {
      const p = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
      const bin = atob(p);
      return Uint8Array.from(bin, c => c.charCodeAt(0));
    };

    async function ensurePushSchema() {
      if (pushSchemas.has(env.DB)) return pushSchemas.get(env.DB);
      const ready = (async () => { await env.DB.batch([
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS push_subscriptions (
            endpoint TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            created_at TEXT NOT NULL
          )
        `),
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS push_config (
            k TEXT PRIMARY KEY,
            v TEXT NOT NULL
          )
        `)
      ]);
      await env.DB
        .prepare("CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id)")
        .run();
      })();
      pushSchemas.set(env.DB, ready);
      try { await ready; } catch (error) { pushSchemas.delete(env.DB); throw error; }
    }

    async function getVapid() {
      if (vapidKeys.has(env.DB)) return vapidKeys.get(env.DB);
      await ensurePushSchema();
      let row = await env.DB.prepare("SELECT v FROM push_config WHERE k = 'vapid'").first();
      let jwk;
      if (row) {
        jwk = JSON.parse(row.v);
      } else {
        const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
        jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
        await env.DB
          .prepare("INSERT OR IGNORE INTO push_config (k, v) VALUES ('vapid', ?)")
          .bind(JSON.stringify(jwk))
          .run();
        row = await env.DB.prepare("SELECT v FROM push_config WHERE k = 'vapid'").first();
        jwk = JSON.parse(row.v);
      }
      const key = await crypto.subtle.importKey(
        "jwk",
        { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d, ext: true },
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign"]
      );
      const x = b64uToBytes(jwk.x), y = b64uToBytes(jwk.y);
      const raw = new Uint8Array(65);
      raw[0] = 4; raw.set(x, 1); raw.set(y, 33);
      const vapid = { key, publicKey: b64u(raw) };
      vapidKeys.set(env.DB, vapid);
      return vapid;
    }

    async function sendPush(endpoint, vapid) {
      const aud = new URL(endpoint).origin;
      const enc = new TextEncoder();
      const header = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
      const claims = b64u(enc.encode(JSON.stringify({
        aud,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: url.origin
      })));
      const sig = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        vapid.key,
        enc.encode(header + "." + claims)
      );
      const jwt = header + "." + claims + "." + b64u(sig);
      return fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: "vapid t=" + jwt + ", k=" + vapid.publicKey,
          TTL: "86400",
          Urgency: "high",
          "Content-Length": "0"
        }
      });
    }

    async function notifyChat(senderId) {
      try {
        await ensurePushSchema();
        const rows = await env.DB
          .prepare("SELECT endpoint FROM push_subscriptions WHERE user_id != ? LIMIT 200")
          .bind(senderId)
          .all();
        const subs = rows.results || [];
        if (!subs.length) return;
        const vapid = await getVapid();
        await Promise.all(subs.map(async (s) => {
          try {
            const r = await sendPush(s.endpoint, vapid);
            if (r.status === 404 || r.status === 410) {
              await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(s.endpoint).run();
            }
          } catch {}
        }));
      } catch {}
    }

    if (url.pathname === "/api/push/key" && request.method === "GET") {
      try {
        const v = await getVapid();
        return Response.json({ success: true, key: v.publicKey }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false }, { status: 500, headers: chatHeaders });
      }
    }

    if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
      try {
        const user = await getUser(getUserId(request));
        if (!user) return Response.json({ success: false, error: "Not signed in" }, { status: 401, headers: chatHeaders });
        const body = await request.json();
        const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
        let ok = false;
        try { ok = new URL(endpoint).protocol === "https:" && endpoint.length < 1000; } catch {}
        if (!ok) return Response.json({ success: false, error: "Bad subscription" }, { status: 400, headers: chatHeaders });
        await ensurePushSchema();
        const count = await env.DB
          .prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?")
          .bind(user.id)
          .first();
        if (Number(count?.n || 0) >= 5) {
          return Response.json({ success: false, error: "Too many devices" }, { status: 429, headers: chatHeaders });
        }
        await env.DB
          .prepare("INSERT OR REPLACE INTO push_subscriptions (endpoint, user_id, created_at) VALUES (?, ?, ?)")
          .bind(endpoint, user.id, new Date().toISOString())
          .run();
        return Response.json({ success: true }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false }, { status: 500, headers: chatHeaders });
      }
    }

    if (url.pathname === "/api/push/unsubscribe" && request.method === "POST") {
      try {
        const user = await getUser(getUserId(request));
        if (!user) return Response.json({ success: false }, { status: 401, headers: chatHeaders });
        const body = await request.json();
        await ensurePushSchema();
        await env.DB
          .prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
          .bind(String(body.endpoint || ""), user.id)
          .run();
        return Response.json({ success: true }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false }, { status: 500, headers: chatHeaders });
      }
    }

    // Read receipts: isolated from all existing message tables.
    async function ensureReadSchema() {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS chat_reads (
        user_id TEXT PRIMARY KEY, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`).run();
    }

    if (url.pathname === "/api/chat/seen" && request.method === "POST") {
      try {
        const origin = request.headers.get("Origin");
        if (origin && origin !== url.origin) return Response.json({ success: false }, { status: 403, headers: chatHeaders });
        const user = await getUser(getUserId(request));
        if (!user) return Response.json({ success: false }, { status: 401, headers: chatHeaders });
        const { upto } = await request.json();
        const time = typeof upto === "string" ? Date.parse(upto) : NaN;
        if (!Number.isFinite(time) || new Date(time).toISOString() !== upto || time > Date.now()) {
          return Response.json({ success: false, error: "Invalid seen timestamp" }, { status: 400, headers: chatHeaders });
        }
        const exists = await env.DB.prepare("SELECT id FROM messages WHERE created_at = ? LIMIT 1").bind(upto).first();
        if (!exists) return Response.json({ success: false, error: "Message not found" }, { status: 400, headers: chatHeaders });
        await ensureReadSchema();
        const now = new Date().toISOString();
        const result = await env.DB.prepare(`INSERT INTO chat_reads (user_id, last_seen_at, updated_at)
          VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
          last_seen_at = MAX(chat_reads.last_seen_at, excluded.last_seen_at),
          updated_at = excluded.updated_at
          WHERE chat_reads.updated_at <= ?`)
          .bind(user.id, upto, now, new Date(Date.now() - 3000).toISOString()).run();
        if (!result.meta.changes) return Response.json({ success: false }, {
          status: 429, headers: { ...chatHeaders, "Retry-After": "3" }
        });
        return Response.json({ success: true }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false }, { status: 400, headers: chatHeaders });
      }
    }

    if (url.pathname === "/api/chat/admin/seen" && request.method === "GET") {
      if (!await chatIsAdmin(request)) return Response.json({ success: false }, { status: 403, headers: chatHeaders });
      try {
        await ensureReadSchema();
        const rows = await env.DB.prepare(`SELECT u.username, r.last_seen_at
          FROM chat_reads r JOIN users u ON u.id = r.user_id ORDER BY r.last_seen_at DESC`).all();
        return Response.json({ success: true, readers: rows.results }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false }, { status: 500, headers: chatHeaders });
      }
    }

    // Light check used by the page to know when something changed
    if (url.pathname === "/api/chat/state" && request.method === "GET") {
      try {
        await ensureChatSchema();
        await ensureNicknameSchema();
        await ensureRoyalBadges(env.DB);
        const badges = await env.DB.prepare("SELECT GROUP_CONCAT(channel_id || '=' || badge) AS version FROM (SELECT channel_id,badge FROM deeplist_badges ORDER BY channel_id)").first();
        const admins = await env.DB.prepare("SELECT COUNT(*) AS count FROM chat_admin_authors").first();
        const row = await env.DB
          .prepare("SELECT COUNT(*) AS n, MAX(created_at) AS latest FROM messages")
          .first();
        const names = await env.DB.prepare("SELECT COALESCE(SUM(revision), 0) AS version FROM chat_nicknames").first();
        return Response.json(
          { success: true, count: Number(row?.n || 0), latest: row?.latest || null, names_version: Number(names?.version || 0), badges_version: badges?.version || "", admins_version: admins?.count || 0 },
          { headers: chatHeaders }
        );
      } catch {
        return Response.json({ success: false }, { status: 500, headers: chatHeaders });
      }
    }

    // Search the same public, undeleted messages as the Common Room feed.
    if (url.pathname === "/api/chat/search" && request.method === "GET") {
      const q = (url.searchParams.get("q") || "").trim();
      const before = url.searchParams.get("before");
      const beforeId = url.searchParams.get("before_id");
      if (!q || q.length > 120 || (before === null) !== (beforeId === null)
          || (before !== null && (!before || before.length > 40 || !beforeId || beforeId.length > 64))) {
        return Response.json({ success: false, error: "Enter a search of 1–120 characters." }, { status: 400, headers: chatHeaders });
      }
      try {
        const pageSize = 24;
        const rows = await env.DB.prepare(`
          SELECT m.id, m.message, m.created_at, m.sender_id, COALESCE(u.username, 'Unknown') AS username
          FROM messages m LEFT JOIN users u ON u.id = m.sender_id
          WHERE instr(lower(m.message), lower(?)) > 0
            ${before === null ? "" : "AND (m.created_at, m.id) < (?, ?)"}
          ORDER BY m.created_at DESC, m.id DESC LIMIT ?
        `).bind(q, ...(before === null ? [] : [before, beforeId]), pageSize + 1).all();
        const found = rows.results || [];
        const messages = found.slice(0, pageSize).map(m => ({
          id: m.id, message: m.message, created_at: m.created_at,
          username: isChatAI(m.sender_id) ? chatAIName(m.sender_id) : m.username
        }));
        const last = messages.at(-1);
        return Response.json({
          success: true, messages,
          next: found.length > pageSize ? { before: last.created_at, before_id: last.id } : null
        }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false, error: "Could not search chat." }, { status: 500, headers: chatHeaders });
      }
    }

    // Public timeline window around a search hit (never reads deleted or private archives).
    if (url.pathname === "/api/chat/context" && request.method === "GET") {
      const id = url.searchParams.get("id") || "";
      const direction = url.searchParams.get("direction") || "around";
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !["around", "older", "newer"].includes(direction)) {
        return Response.json({ success: false, error: "Invalid message." }, { status: 400, headers: chatHeaders });
      }
      try {
        await ensureChatSchema();
        await ensureFeatures(env.DB);
        const anchor = await env.DB.prepare("SELECT created_at FROM messages WHERE id = ?").bind(id).first();
        if (!anchor) return Response.json({ success: false, error: "That message is no longer available." },
          { status: 404, headers: chatHeaders });
        const read = async (op, order, cap) => {
          const d = await env.DB.prepare(`
            WITH nearby AS (
              SELECT id, sender_id, message, created_at FROM messages
              WHERE (created_at, id) ${op} (?, ?)
              ORDER BY created_at ${order}, id ${order} LIMIT ?
            )
            SELECT m.*, COALESCE(u.username, 'Unknown') AS username,
              EXISTS (SELECT 1 FROM message_images WHERE message_id=m.id) AS image,
              EXISTS (SELECT 1 FROM message_audio WHERE message_id=m.id) AS audio
            FROM nearby m LEFT JOIN users u ON u.id=m.sender_id
            ORDER BY m.created_at ${order}, m.id ${order}
          `).bind(anchor.created_at, id, cap).all();
          return d.results || [];
        };
        // message_audio already belongs to the normal public chat feed.
        let rows, older, newer;
        if (direction === "around") {
          const [left, right] = await Promise.all([read("<=", "DESC", 14), read(">", "ASC", 13)]);
          if (left[0]?.id !== id) return Response.json({ success: false, error: "That message is no longer available." },
            { status: 404, headers: chatHeaders });
          rows = left.slice(0, 13).reverse().concat(right.slice(0, 12));
          older = left.length > 13;
          newer = right.length > 12;
        } else {
          const previous = direction === "older";
          const page = previous ? await read("<", "DESC", 25) : await read(">", "ASC", 25);
          rows = page.slice(0, 24);
          if (previous) rows.reverse();
          older = previous ? page.length > 24 : true;
          newer = previous ? true : page.length > 24;
        }
        return Response.json({ success: true, older, newer, messages: rows.map(m => ({
          id: m.id, message: m.message || "", created_at: m.created_at,
          username: isChatAI(m.sender_id) ? chatAIName(m.sender_id) : m.username,
          image: Boolean(m.image), audio: Boolean(m.audio)
        })) }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false, error: "Could not load the chat timeline." }, { status: 500, headers: chatHeaders });
      }
    }

    // Read-only feed: no writes, no merging. Shows every message in the table.
    if (url.pathname === "/api/chat" && request.method === "GET") {
      try {
        await ensureChatSchema();
        await ensureFeatures(env.DB);
        const userId = getUserId(request);
        const me = userId ? await getUser(userId) : null;
        await ensureIdentitySchema(env.DB);
        await ensureRoyalBadges(env.DB);

        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "100", 10) || 100, 1), 200);
        const before = url.searchParams.get("before");
        const beforeId = url.searchParams.get("before_id");

        const result = await env.DB
          .prepare(`
            SELECT
              m.id,
              m.message,
              m.parent_id,
              m.created_at,
              m.sender_id,
              (aa.user_id IS NOT NULL OR owner.user_id=m.sender_id) AS admin_author,
              (SELECT b.badge FROM deeplist_identity_links l JOIN deeplist_badges b ON b.channel_id=l.channel_id
               WHERE l.user_id=m.sender_id AND b.badge<>'' ORDER BY (l.channel_id='owner') DESC,l.channel_id LIMIT 1) AS royal_badge,
              COALESCE(u.username, 'Unknown') AS username, ci.symbol AS identity_symbol,ci.color AS identity_color,
              (mi.message_id IS NOT NULL) AS has_image,
              (ma.message_id IS NOT NULL) AS has_audio,
              pm.id AS p_id,
              pm.sender_id AS p_sender_id,
              COALESCE(pu.username, 'Unknown') AS p_username,
              SUBSTR(pm.message, 1, 80) AS p_snippet,
              (pmi.message_id IS NOT NULL) AS p_has_image
            FROM messages m
            LEFT JOIN users u ON u.id = m.sender_id
            LEFT JOIN chat_identity ci ON ci.user_id=m.sender_id
            LEFT JOIN chat_admin_authors aa ON aa.user_id=m.sender_id
            LEFT JOIN deeplist_identity_links owner ON owner.channel_id='owner'
            LEFT JOIN message_images mi ON mi.message_id = m.id
            LEFT JOIN message_audio ma ON ma.message_id = m.id
            LEFT JOIN messages pm ON pm.id = m.parent_id
            LEFT JOIN users pu ON pu.id = pm.sender_id
            LEFT JOIN message_images pmi ON pmi.message_id = pm.id
            ${before ? (beforeId ? "WHERE (m.created_at < ? OR (m.created_at = ? AND m.id < ?))" : "WHERE m.created_at < ?") : ""}
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT ?
          `)
          .bind(...(before ? (beforeId ? [before, before, beforeId, limit + 1] : [before, limit + 1]) : [limit + 1]))
          .all();

        const rows = result.results || [];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit).reverse();

        const messages = page.map(r => ({
          id: r.id,
          message: r.message || "",
          created_at: r.created_at,
          username: isChatAI(r.sender_id) ? chatAIName(r.sender_id) : r.username,symbol:r.identity_symbol||"",color:r.identity_color||null,
          ai: isChatAI(r.sender_id),
          adminAuthor: Boolean(r.admin_author),
          badge: r.royal_badge || null,
          mine: Boolean(me) && r.sender_id === me.id,
          image: Boolean(r.has_image),
          audio: Boolean(r.has_audio),
          parent: r.parent_id
            ? (r.p_id
                ? {
                    id: r.p_id,
                    username: isChatAI(r.p_sender_id) ? chatAIName(r.p_sender_id) : r.p_username,
                    ai: isChatAI(r.p_sender_id),
                    snippet: r.p_snippet || "",
                    image: Boolean(r.p_has_image)
                  }
                : { id: r.parent_id, deleted: true })
            : null
        }));

        return Response.json({
          success: true,
          me: me ? { username: me.username,...await identityFor(env.DB,me.id) } : null,
          has_more: hasMore,
          messages
        }, { headers: chatHeaders });
      } catch {
        return Response.json(
          { success: false, error: "Could not load chat" },
          { status: 500, headers: chatHeaders }
        );
      }
    }

    // Send a message (text and/or one image)
    if (url.pathname === "/api/chat/send" && request.method === "POST") {
      let storedKey = null;
      try {
        const userId = getUserId(request);
        const user = await getUser(userId);
        if (!user) {
          return Response.json({ success: false, error: "User not found" }, { status: 401, headers: chatHeaders });
        }

        await ensureChatSchema();

        const declared = Number(request.headers.get("Content-Length") || 0);
        if (declared > CHAT_MAX_UPLOAD_BYTES) {
          return Response.json({ success: false, error: "Image is too large" }, { status: 413, headers: chatHeaders });
        }

        let text = "";
        let parentId = null;
        let file = null;

        const ctype = request.headers.get("Content-Type") || "";
        if (ctype.includes("multipart/form-data")) {
          const form = await request.formData();
          text = typeof form.get("message") === "string" ? form.get("message").trim() : "";
          parentId = typeof form.get("parent_id") === "string" && form.get("parent_id") ? form.get("parent_id") : null;
          const f = form.get("image");
          if (f && typeof f === "object" && typeof f.arrayBuffer === "function" && f.size > 0) file = f;
        } else {
          const body = await request.json();
          text = typeof body.message === "string" ? body.message.trim() : "";
          parentId = body.parent_id || null;
        }

        if (text.length > CHAT_MAX_TEXT) {
          return Response.json({ success: false, error: "Message is too long" }, { status: 400, headers: chatHeaders });
        }
        if (!text && !file) {
          return Response.json({ success: false, error: "Message is required" }, { status: 400, headers: chatHeaders });
        }

        // Spam limits
        const now = Date.now();

        let bytes = null;
        let imageType = null;
        if (file) {
          if (!env.CHAT_IMAGES) {
            return Response.json({ success: false, error: "Images are not enabled yet" }, { status: 503, headers: chatHeaders });
          }
          if (file.size > CHAT_MAX_IMAGE_BYTES) {
            return Response.json({ success: false, error: "Image is too large" }, { status: 413, headers: chatHeaders });
          }
          bytes = new Uint8Array(await file.arrayBuffer());
          imageType = chatSniffImage(bytes);
          if (!imageType) {
            return Response.json({ success: false, error: "Only JPG, PNG, WebP or GIF images" }, { status: 415, headers: chatHeaders });
          }

          const imgCount = await env.DB
            .prepare(`
              SELECT COUNT(*) AS n
              FROM message_images mi
              JOIN messages m ON m.id = mi.message_id
              WHERE m.sender_id = ? AND mi.created_at > ?
            `)
            .bind(user.id, new Date(now - CHAT_IMG_LIMIT.windowMs).toISOString())
            .first();
          if (Number(imgCount?.n || 0) >= CHAT_IMG_LIMIT.count) {
            return Response.json({ success: false, error: "Image limit reached, try later" }, { status: 429, headers: chatHeaders });
          }
        }

        if (parentId) {
          const parent = await env.DB
            .prepare("SELECT id FROM messages WHERE id = ?")
            .bind(parentId)
            .first();
          if (!parent) {
            return Response.json({ success: false, error: "Parent message not found" }, { status: 400, headers: chatHeaders });
          }
        }

        // Main conversation (read-only lookup; created only if none exists)
        let main = await env.DB
          .prepare("SELECT id FROM conversations ORDER BY created_at ASC LIMIT 1")
          .first();
        let conversationId = main?.id;
        if (!conversationId) {
          conversationId = crypto.randomUUID();
          await env.DB
            .prepare("INSERT INTO conversations (id, user_id, created_at) VALUES (?, ?, ?)")
            .bind(conversationId, user.id, new Date().toISOString())
            .run();
        }

        const messageId = crypto.randomUUID();
        const createdAt = new Date().toISOString();

        const statements = [
          env.DB
            .prepare(`
              INSERT INTO messages (id, conversation_id, sender_id, message, parent_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(messageId, conversationId, user.id, text, parentId, createdAt)
        ];

        if (file) {
          storedKey = `chat/${messageId}`;
          await env.CHAT_IMAGES.put(storedKey, bytes, { httpMetadata: { contentType: imageType } });
          statements.push(
            env.DB
              .prepare(`
                INSERT INTO message_images (message_id, r2_key, content_type, size, created_at)
                VALUES (?, ?, ?, ?, ?)
              `)
              .bind(messageId, storedKey, imageType, bytes.length, createdAt)
          );
        }

        await env.DB.batch(statements);
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(notifyChat(user.id));
        await recordAudit(env.DB,user,'message_sent',messageId,{type:file?'image':'text'});
        const ai = await queueDeepAI(env, ctx, { id: messageId, sender_id: user.id, message: text, parent_id: parentId, image: Boolean(file) }, request);

        return Response.json({
          success: true,
          message_id: messageId,
          ai,
          created_at: createdAt,
          image: Boolean(file)
        }, { headers: chatHeaders });
      } catch {
        if (storedKey && env.CHAT_IMAGES) {
          try { await env.CHAT_IMAGES.delete(storedKey); } catch {}
        }
        return Response.json(
          { success: false, error: "Could not send message" },
          { status: 500, headers: chatHeaders }
        );
      }
    }

    // Serve a message's image
    const chatImageMatch = url.pathname.match(/^\/api\/chat\/image\/([A-Za-z0-9_-]{1,64})$/);
    if (chatImageMatch && request.method === "GET") {
      try {
        if (!env.CHAT_IMAGES) return new Response("Not found", { status: 404 });
        await ensureChatSchema();

        const row = await env.DB
          .prepare("SELECT r2_key, content_type FROM message_images WHERE message_id = ?")
          .bind(chatImageMatch[1])
          .first();
        if (!row) return new Response("Not found", { status: 404 });

        const object = await env.CHAT_IMAGES.get(row.r2_key);
        if (!object) return new Response("Not found", { status: 404 });

        return new Response(object.body, {
          headers: {
            "Content-Type": row.content_type,
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox"
          }
        });
      } catch {
        return new Response("Not found", { status: 404 });
      }
    }

    // Is this browser an admin? (page shows delete buttons on every message)
    if (url.pathname === "/api/chat/admin/check" && request.method === "GET") {
      const admin = await chatIsAdmin(request);
      const userId = admin ? getUserId(request) : null;
      if (userId && await getUser(userId)) {
        await ensureRoyalBadges(env.DB);
        await env.DB.prepare('INSERT OR IGNORE INTO chat_admin_authors(user_id) VALUES(?)').bind(userId).run();
      }
      return Response.json({ admin }, { headers: chatHeaders });
    }

    // Delete a message (+ its image). Owner or admin only.
    const chatDeleteMatch = url.pathname.match(/^\/api\/chat\/message\/([A-Za-z0-9_-]{1,64})$/);
    if (chatDeleteMatch && request.method === "DELETE") {
      try {
        const userId = getUserId(request);
        const admin = await chatIsAdmin(request);
        if (!userId && !admin) {
          return Response.json({ success: false, error: "User not found" }, { status: 401, headers: chatHeaders });
        }

        await ensureChatSchema();

        const messageId = chatDeleteMatch[1];
        const msg = await env.DB
          .prepare("SELECT id, sender_id FROM messages WHERE id = ?")
          .bind(messageId)
          .first();
        if (!msg) {
          return Response.json({ success: false, error: "Message not found" }, { status: 404, headers: chatHeaders });
        }
        if (!admin && msg.sender_id !== userId) {
          return Response.json({ success: false, error: "Not allowed" }, { status: 403, headers: chatHeaders });
        }

        const img = await env.DB
          .prepare("SELECT r2_key FROM message_images WHERE message_id = ?")
          .bind(messageId)
          .first();
        if (img && env.CHAT_IMAGES) {
          try { await env.CHAT_IMAGES.delete(img.r2_key); } catch {}
        }

        await ensureFeatures(env.DB);
        const audio = await env.DB.prepare("SELECT r2_key FROM message_audio WHERE message_id = ?").bind(messageId).first();
        if (audio && env.CHAT_IMAGES) await env.CHAT_IMAGES.delete(audio.r2_key);
        await ensureActivity(env.DB);
        const deletedAt=Date.now(),deletedBy=admin?'Admin':(await getUser(userId))?.username||'Unknown';
        await env.DB.batch([
          env.DB.prepare(`INSERT OR IGNORE INTO deleted_chat_archive(message_id,author_name,message,created_at,deleted_at,deleted_by,type)
            SELECT m.id,COALESCE(u.username,'Unknown'),COALESCE(m.message,''),COALESCE(m.created_at,''),?,?,? FROM messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.id=?`)
            .bind(deletedAt,deletedBy,audio?'voice':img?'image':'text',messageId),
          await auditStatement(env.DB,admin?{username:'Admin'}:await getUser(userId),'message_deleted',messageId,{author:(await getUser(msg.sender_id))?.username||(isChatAI(msg.sender_id)?chatAIName(msg.sender_id):'Unknown'),type:audio?'voice':img?'image':'text',by_admin:admin}),
          env.DB.prepare("DELETE FROM message_audio WHERE message_id = ?").bind(messageId),
          env.DB.prepare("DELETE FROM message_reactions WHERE message_id = ?").bind(messageId),
          env.DB.prepare("DELETE FROM message_images WHERE message_id = ?").bind(messageId),
          env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(messageId)
        ]);

        return Response.json({ success: true }, { headers: chatHeaders });
      } catch {
        return Response.json({ success: false, error: "Could not delete message" }, { status: 500, headers: chatHeaders });
      }
    }

    const featureResponse = await handleFeatures(request, env, ctx, { getUser, getUserId, chatIsAdmin, ensureChatSchema, notifyChat, chatSniffImage });
    if (featureResponse) return featureResponse;

    return env.ASSETS.fetch(request);
  }
};









