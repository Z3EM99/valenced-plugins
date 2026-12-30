(function(){var VRStatusModule = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // js/index.tsx
  var index_exports = {};
  __export(index_exports, {
    default: () => index_default
  });

  // js/crypto.ts
  var K = new Uint32Array([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  function rotr(value, bits) {
    return value >>> bits | value << 32 - bits;
  }
  function sha256(bytes) {
    const h = new Uint32Array([
      1779033703,
      3144134277,
      1013904242,
      2773480762,
      1359893119,
      2600822924,
      528734635,
      1541459225
    ]);
    const length = bytes.length;
    const padded = new Uint8Array(length + 9 + 63 >> 6 << 6);
    padded.set(bytes);
    padded[length] = 128;
    const view = new DataView(padded.buffer);
    const bits = length * 8;
    view.setUint32(padded.length - 8, Math.floor(bits / 4294967296));
    view.setUint32(padded.length - 4, bits >>> 0);
    const w = new Uint32Array(64);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let t = 0; t < 16; t++) w[t] = view.getUint32(offset + t * 4);
      for (let t = 16; t < 64; t++) {
        const a2 = w[t - 15];
        const b2 = w[t - 2];
        const s0 = rotr(a2, 7) ^ rotr(a2, 18) ^ a2 >>> 3;
        const s1 = rotr(b2, 17) ^ rotr(b2, 19) ^ b2 >>> 10;
        w[t] = w[t - 16] + s0 + w[t - 7] + s1 >>> 0;
      }
      let a = h[0];
      let b = h[1];
      let c = h[2];
      let d = h[3];
      let e = h[4];
      let f = h[5];
      let g = h[6];
      let hh = h[7];
      for (let t = 0; t < 64; t++) {
        const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = e & f ^ ~e & g;
        const t1 = hh + s1 + ch + K[t] + w[t] >>> 0;
        const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = a & b ^ a & c ^ b & c;
        const t2 = s0 + maj >>> 0;
        hh = g;
        g = f;
        f = e;
        e = d + t1 >>> 0;
        d = c;
        c = b;
        b = a;
        a = t1 + t2 >>> 0;
      }
      h[0] = h[0] + a >>> 0;
      h[1] = h[1] + b >>> 0;
      h[2] = h[2] + c >>> 0;
      h[3] = h[3] + d >>> 0;
      h[4] = h[4] + e >>> 0;
      h[5] = h[5] + f >>> 0;
      h[6] = h[6] + g >>> 0;
      h[7] = h[7] + hh >>> 0;
    }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]);
    return out;
  }
  var ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function base64url(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i];
      const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
      const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += ALPHABET[b0 >> 2];
      out += ALPHABET[(b0 & 3) << 4 | b1 >> 4];
      if (i + 1 < bytes.length) out += ALPHABET[(b1 & 15) << 2 | b2 >> 6];
      if (i + 2 < bytes.length) out += ALPHABET[b2 & 63];
    }
    return out;
  }
  function randomBytes(count) {
    const out = new Uint8Array(count);
    const source = globalThis.crypto;
    try {
      if (source && typeof source.getRandomValues === "function") {
        source.getRandomValues(out);
        return out;
      }
    } catch {
    }
    let seed = (Date.now() ^ Math.floor(Math.random() * 4294967295)) >>> 0;
    for (let i = 0; i < count; i++) {
      seed = seed * 1664525 + 1013904223 + Math.floor(Math.random() * 4294967295) >>> 0;
      out[i] = seed >>> 24 & 255;
    }
    return out;
  }
  function ascii(text2) {
    const out = new Uint8Array(text2.length);
    for (let i = 0; i < text2.length; i++) out[i] = text2.charCodeAt(i) & 255;
    return out;
  }
  function pkce() {
    const verifier = base64url(randomBytes(32));
    const challenge = base64url(sha256(ascii(verifier)));
    return { verifier, challenge };
  }
  function randomState() {
    return base64url(randomBytes(16));
  }

  // js/api.ts
  var CLIENT_ID = "1417273808645259344";
  var REDIRECT_URI = "https://oculus.com/oauth_account_linking/login_redirect";
  var SCOPES = "identify activities.read activities.write";
  var API = "https://discord.com/api/v10";
  var AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
  var TOKEN_URL = `${API}/oauth2/token`;
  var SESSION_URL = `${API}/users/@me/headless-sessions`;
  var DELETE_URL = `${SESSION_URL}/delete`;
  var TIMEOUT_MS = 1e4;
  function activity(platform) {
    return {
      application_id: CLIENT_ID,
      name: "~~",
      // HANG, so the session does not replace a custom status.
      type: 6,
      platform
    };
  }
  var ApiError = class extends Error {
    constructor(message, status = 0, code = null) {
      super(message);
      __publicField(this, "status");
      __publicField(this, "code");
      this.status = status;
      this.code = code;
    }
    /** The token is gone for good and only a new login fixes it. */
    get revoked() {
      return this.code === "invalid_grant" || this.status === 401;
    }
  };
  function form(fields) {
    return Object.keys(fields).map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(fields[key])}`).join("&");
  }
  function describe(error) {
    try {
      if (error instanceof Error) return error.message || error.name || "Error";
      if (typeof error === "string") return error;
      if (error === null || error === void 0) return String(error);
      if (typeof error === "object") {
        const any = error;
        if (typeof any.message === "string" && any.message) return any.message;
        const json = JSON.stringify(error);
        if (typeof json === "string") return json.slice(0, 200);
      }
      return String(error);
    } catch {
      return "an error that could not be described";
    }
  }
  async function request(url, init, label) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer2 = null;
    const timeout = new Promise((_, reject) => {
      timer2 = setTimeout(() => {
        try {
          controller?.abort();
        } catch {
        }
        reject(new ApiError(`${label}: timed out`, 0, "timeout"));
      }, TIMEOUT_MS);
    });
    try {
      const response = await Promise.race([
        fetch(url, {
          ...init,
          signal: controller ? controller.signal : void 0
        }),
        timeout
      ]);
      const text2 = await response.text();
      let body = null;
      try {
        body = text2 ? JSON.parse(text2) : null;
      } catch {
        body = null;
      }
      if (!response.ok) {
        const detail = body?.error_description ?? body?.message ?? (text2 ? text2.slice(0, 160) : String(response.status));
        throw new ApiError(`${label}: ${detail}`, response.status, body?.code ?? body?.error ?? null);
      }
      return body;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const message = describe(error);
      if (/abort/i.test(message)) throw new ApiError(`${label}: timed out`, 0, "timeout");
      throw new ApiError(`${label}: ${message}`, 0, "network");
    } finally {
      if (timer2 != null) clearTimeout(timer2);
    }
  }
  function authorizeUrl(state2, challenge) {
    const query = form({
      client_id: CLIENT_ID,
      response_type: "code",
      redirect_uri: REDIRECT_URI,
      scope: SCOPES,
      state: state2,
      code_challenge: challenge,
      code_challenge_method: "S256"
    });
    return `${AUTHORIZE_URL}?${query}`;
  }
  function param(query, key) {
    for (const part of query.split("&")) {
      const at = part.indexOf("=");
      if (at < 0) continue;
      if (part.slice(0, at) === key) {
        try {
          return decodeURIComponent(part.slice(at + 1).replace(/\+/g, " "));
        } catch {
          return part.slice(at + 1);
        }
      }
    }
    return null;
  }
  function parseRedirect(pasted) {
    const value = (pasted ?? "").trim().replace(/^["']|["']$/g, "");
    if (!value) throw new ApiError("Nothing was pasted.");
    const at = value.indexOf("?");
    const query = at >= 0 ? value.slice(at + 1).split("#")[0] : "";
    const failure = param(query, "error");
    if (failure) {
      const description = param(query, "error_description") ?? failure;
      throw new ApiError(`Discord refused it: ${description}`);
    }
    const code = param(query, "code");
    if (code) return { code, state: param(query, "state") };
    if (!/^https?:/i.test(value) && value.length <= 200 && !/\s/.test(value)) {
      return { code: value, state: null };
    }
    throw new ApiError("That link has no code. Copy the whole address bar URL.");
  }
  async function exchangeCode(code, verifier) {
    const body = await request(
      TOKEN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json"
        },
        body: form({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: CLIENT_ID,
          code_verifier: verifier
        })
      },
      "login"
    );
    if (!body?.access_token) throw new ApiError("Discord returned no token.", 0, "no_token");
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? "",
      expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1e3,
      scope: body.scope ?? ""
    };
  }
  async function refreshToken(current) {
    if (!current.refreshToken) {
      throw new ApiError("The login expired. Tap Log in again.", 401, "invalid_grant");
    }
    const body = await request(
      TOKEN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json"
        },
        body: form({
          grant_type: "refresh_token",
          refresh_token: current.refreshToken,
          client_id: CLIENT_ID
        })
      },
      "refresh"
    );
    if (!body?.access_token) {
      throw new ApiError("The login expired. Tap Log in again.", 401, "invalid_grant");
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? current.refreshToken,
      expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1e3,
      scope: body.scope ?? ""
    };
  }
  async function createSession(accessToken, sessionToken, platform) {
    const payload = { activities: [activity(platform)] };
    if (sessionToken) payload.token = sessionToken;
    const body = await request(
      SESSION_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify(payload)
      },
      "session"
    );
    const token = body?.token;
    return typeof token === "string" && token ? token : sessionToken;
  }
  async function deleteSession(accessToken, sessionToken) {
    await request(
      DELETE_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ token: sessionToken })
      },
      "stop"
    );
  }

  // js/runtime.ts
  function read(path) {
    try {
      let current = globalThis.valenced;
      for (const key of path) {
        if (current == null) return void 0;
        current = current[key];
      }
      return current;
    } catch {
      return void 0;
    }
  }
  function react() {
    return read(["react", "React"]);
  }
  function linking() {
    return read(["react", "ReactNative", "Linking"]);
  }
  function appState() {
    return read(["react", "ReactNative", "AppState"]);
  }
  function design() {
    return read(["discord", "design", "Design"]);
  }
  function component(name) {
    return read(["components", name]);
  }
  function flux() {
    return read(["discord", "flux"]);
  }
  function clipboard() {
    return read(["externals", "ReactNativeClipboard", "Clipboard"]);
  }
  function toasts() {
    return read(["discord", "actions", "ToastActionCreators"]);
  }

  // js/log.ts
  var MAX_LINES = 200;
  var lines = [];
  function log(line) {
    const at = (/* @__PURE__ */ new Date()).toISOString().slice(11, 19);
    lines.push(`${at} ${line}`);
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  }
  function logText() {
    return lines.length > 0 ? lines.join("\n") : "VR Status: nothing logged yet.";
  }
  function noteError(where, error) {
    log(`${where} failed: ${describe(error)}`);
  }
  function copyLog() {
    try {
      const board = clipboard();
      board?.setString?.(logText());
      toasts()?.open?.("com.z3em99.vr-status.log", { text: "Log copied" });
      log("log: copied");
    } catch {
    }
  }
  async function readClipboard() {
    try {
      const board = clipboard();
      if (!board || typeof board.getString !== "function") return "";
      const value = await Promise.resolve(board.getString());
      return typeof value === "string" ? value.trim() : "";
    } catch {
      return "";
    }
  }

  // js/diagnose.ts
  function stores() {
    try {
      return flux()?.Stores ?? null;
    } catch {
      return null;
    }
  }
  function sessionLine() {
    const all = stores();
    if (!all) return "sessions: this client does not expose its stores";
    let sessions = null;
    try {
      sessions = all.SessionsStore?.getSessions?.();
    } catch (error) {
      return `sessions: could not be read, ${describe(error)}`;
    }
    if (!sessions || typeof sessions !== "object") {
      return "sessions: this client does not expose its session list";
    }
    const parts = [];
    for (const id of Object.keys(sessions)) {
      const session = sessions[id];
      const client = session?.clientInfo?.client ?? "unknown";
      const status = session?.status ?? "?";
      parts.push(`${String(id).startsWith("h:") ? "headless" : client}:${status}`);
    }
    return `sessions: ${parts.length > 0 ? parts.join(", ") : "none"}`;
  }
  function presenceLine() {
    const all = stores();
    if (!all) return "own presence: this client does not expose its stores";
    try {
      const me = all.UserStore?.getCurrentUser?.();
      const id = me?.id;
      if (!id) return "own presence: not signed in yet";
      const status = all.PresenceStore?.getClientStatus?.(id);
      if (!status || typeof status !== "object") return "own presence: not held by this client";
      const platforms = Object.keys(status);
      return `own presence: ${platforms.length > 0 ? platforms.join(", ") : "none"}`;
    } catch (error) {
      return `own presence: could not be read, ${describe(error)}`;
    }
  }

  // js/store.ts
  var DEFAULTS = {
    accessToken: "",
    refreshToken: "",
    expiresAt: 0,
    scope: "",
    sessionToken: "",
    verifier: "",
    state: "",
    pendingAt: 0,
    paused: false,
    usedCode: "",
    platform: "vr",
    probeDone: false
  };
  var KEYS = Object.keys(DEFAULTS);
  var storage = null;
  var state = { ...DEFAULTS };
  var written = false;
  var listeners = /* @__PURE__ */ new Set();
  function merge(source) {
    const next = { ...state };
    if (source && typeof source === "object") {
      for (const key of KEYS) {
        const value = source[key];
        if (value !== void 0 && value !== null) next[key] = value;
      }
    }
    return next;
  }
  function sameState(a, b) {
    for (const key of KEYS) if (a[key] !== b[key]) return false;
    return true;
  }
  function notify() {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
      }
    }
  }
  function adopt(value) {
    const next = merge(value);
    if (sameState(state, next)) return;
    state = next;
    notify();
  }
  function bind(next) {
    if (next === storage) return;
    storage = next;
    if (!storage) return;
    if (storage.cache) adopt(storage.cache);
    try {
      storage.subscribe?.((value) => {
        if (!value) return;
        adopt(value);
      });
    } catch {
    }
    if (!storage.cache && typeof storage.get === "function") {
      Promise.resolve(storage.get()).then((value) => {
        if (written) return;
        adopt(value);
      }).catch(() => {
      });
    }
  }
  function settings() {
    const copy = { ...state };
    if (typeof copy.platform !== "string" || copy.platform.length === 0) {
      copy.platform = DEFAULTS.platform;
    }
    copy.probeDone = copy.probeDone === true;
    copy.paused = copy.paused === true;
    copy.expiresAt = Number.isFinite(copy.expiresAt) ? copy.expiresAt : 0;
    copy.pendingAt = Number.isFinite(copy.pendingAt) ? copy.pendingAt : 0;
    return copy;
  }
  function useSettings() {
    const React = react();
    const [, bump] = React.useState(0);
    React.useEffect(() => {
      const listener = () => bump((value) => value + 1);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }, []);
    return settings();
  }
  function update(patch) {
    state = { ...state, ...patch };
    written = true;
    notify();
    try {
      const write = storage?.set?.(state, true);
      if (write && typeof write.catch === "function") {
        write.catch((error) => log(`storage: the write failed, ${describe(error)}`));
      }
    } catch (error) {
      log(`storage: the write failed, ${describe(error)}`);
    }
  }

  // js/session.ts
  var DEFAULT_PLATFORM = "vr";
  var PLATFORM_CANDIDATES = ["vr", "meta_quest", "quest"];
  var PROBE_WAIT_MS = 3e3;
  var KEEPALIVE_MS = 6e4;
  var REFRESH_SKEW_MS = 5 * 6e4;
  var PENDING_TTL_MS = 10 * 6e4;
  var DOUBLE_TAP_MS = 3e3;
  var phase = "off";
  var text = "Not connected";
  var liveSince = 0;
  var listeners2 = /* @__PURE__ */ new Set();
  function publish(next, message) {
    phase = next;
    text = message;
    if (next === "live") {
      if (!liveSince) liveSince = Date.now();
    } else {
      liveSince = 0;
    }
    for (const listener of listeners2) {
      try {
        listener();
      } catch {
      }
    }
  }
  function useRuntime() {
    const React = react();
    const [, bump] = React.useState(0);
    React.useEffect(() => {
      const listener = () => bump((value) => value + 1);
      listeners2.add(listener);
      return () => {
        listeners2.delete(listener);
      };
    }, []);
    return { phase, text, liveSince };
  }
  var timer = null;
  var busy = false;
  var lastOpen = 0;
  function stopTimer() {
    if (timer != null) clearInterval(timer);
    timer = null;
  }
  function short(failure) {
    const message = describe(failure);
    if (failure?.code === "network") return "Can't reach Discord. Retrying.";
    if (failure?.code === "timeout") return "Discord did not answer. Retrying.";
    return message.length > 90 ? `${message.slice(0, 87)}...` : message;
  }
  var disposed = false;
  var timers = /* @__PURE__ */ new Set();
  function wait(ms) {
    return new Promise((resolve) => {
      const id = setTimeout(() => {
        timers.delete(id);
        resolve();
      }, ms);
      timers.add(id);
    });
  }
  function dispose() {
    disposed = true;
    stopTimer();
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }
  function showsVr() {
    try {
      return /(^|[^a-z])vr([^a-z]|$)/i.test(presenceLine()) || /(^|[^a-z])vr([^a-z]|$)/i.test(sessionLine());
    } catch {
      return false;
    }
  }
  async function probePlatforms(accessToken) {
    let previous = "";
    let winner = "";
    for (const candidate of PLATFORM_CANDIDATES) {
      if (disposed) return "";
      if (previous) {
        try {
          await deleteSession(accessToken, previous);
        } catch (error) {
          noteError(`probe: could not clear ${previous.slice(0, 4)}...`, error);
        }
        previous = "";
      }
      try {
        log(`probe: sending platform ${candidate}`);
        const token = await createSession(accessToken, "", candidate);
        previous = token;
        if (token) update({ sessionToken: token });
        await wait(PROBE_WAIT_MS);
        log(`probe ${candidate}: ${sessionLine()}`);
        log(`probe ${candidate}: ${presenceLine()}`);
        if (showsVr()) {
          winner = candidate;
          break;
        }
      } catch (error) {
        log(`probe ${candidate}: failed, ${describe(error)}`);
      }
    }
    const chosen = winner || DEFAULT_PLATFORM;
    if (!winner) {
      try {
        if (previous) await deleteSession(accessToken, previous);
        const token = await createSession(accessToken, "", chosen);
        if (token) update({ sessionToken: token });
      } catch (error) {
        noteError("probe: could not leave one on the kept value", error);
      }
    }
    update({ platform: chosen, probeDone: true });
    log(`probe: keeping ${chosen}`);
    return chosen;
  }
  async function tick() {
    if (disposed) return false;
    if (busy) return phase === "live";
    busy = true;
    const watch = setTimeout(() => {
      if (busy) log("session: still waiting for Discord");
    }, 2e4);
    try {
      let saved = settings();
      if (!saved.accessToken) {
        stopTimer();
        publish("off", "Not connected");
        log("session: no login stored, nothing to do");
        return false;
      }
      if (Date.now() > saved.expiresAt - REFRESH_SKEW_MS) {
        log("token: refreshing");
        const tokens = await refreshToken(saved);
        update({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
          scope: tokens.scope
        });
        saved = settings();
        log("token: refreshed");
      }
      if (!saved.probeDone) {
        await probePlatforms(saved.accessToken);
        if (disposed) return false;
        saved = settings();
      }
      const platform = saved.platform || DEFAULT_PLATFORM;
      const first = phase !== "live";
      if (first) {
        log("session: creating");
        log(`session: platform ${platform}`);
      }
      let token;
      try {
        token = await createSession(saved.accessToken, saved.sessionToken, platform);
      } catch (error) {
        if (!saved.sessionToken) throw error;
        log(`session: the stored one failed (${describe(error)}), making a new one`);
        if (disposed) return false;
        token = await createSession(saved.accessToken, "", platform);
        log("session: the new one answered");
      }
      if (token && token !== saved.sessionToken) update({ sessionToken: token });
      if (first) {
        log("session: live");
        log(sessionLine());
        log(presenceLine());
      }
      publish("live", "Live");
      return true;
    } catch (error) {
      try {
        const failure = error;
        if (failure?.revoked) {
          stopTimer();
          update({ accessToken: "", refreshToken: "", expiresAt: 0, sessionToken: "" });
          publish("error", "Login expired. Tap Log in again.");
          log(`session: stopped, ${describe(error)}`);
        } else {
          publish("error", short(failure));
          log(`session: failed, ${describe(error)}`);
        }
      } catch {
      }
      return false;
    } finally {
      clearTimeout(watch);
      busy = false;
    }
  }
  function begin() {
    const saved = settings();
    if (!saved.accessToken) {
      publish("off", "Not connected");
      log("session: no login stored");
      return Promise.resolve(false);
    }
    if (timer == null) {
      timer = setInterval(() => {
        void tick();
      }, KEEPALIVE_MS);
    }
    if (phase !== "live") publish("connecting", "Connecting");
    return tick();
  }
  function resume() {
    const saved = settings();
    if (saved.paused) {
      publish("off", "Stopped");
      log("start: stopped last time, so nothing was started");
      return;
    }
    if (!saved.accessToken) {
      publish("off", "Not connected");
      log(`start: no login yet${saved.verifier ? ", a login is pending" : ""}`);
      return;
    }
    log("start: resuming with the stored login");
    void begin();
  }
  function startSession() {
    update({ paused: false });
    return begin();
  }
  function shutdown() {
    const saved = settings();
    stopTimer();
    if (saved.sessionToken && saved.accessToken) {
      deleteSession(saved.accessToken, saved.sessionToken).then(() => log("session: deleted")).catch((error) => noteError("stop", error));
    }
    if (saved.sessionToken) update({ sessionToken: "" });
  }
  function stop() {
    update({ paused: true });
    shutdown();
    publish("off", "Stopped");
    log("stop: the session was ended");
  }
  function stopForGood() {
    shutdown();
    dispose();
  }
  function beginLogin() {
    if (Date.now() - lastOpen < DOUBLE_TAP_MS) {
      log("login: a second tap was ignored");
      return;
    }
    lastOpen = Date.now();
    const { verifier, challenge } = pkce();
    const state2 = randomState();
    update({ verifier, state: state2, pendingAt: Date.now(), usedCode: "" });
    const url = authorizeUrl(state2, challenge);
    log("login: opening the authorize page");
    publish("waiting", "Waiting for the link");
    try {
      const opened = linking()?.openURL?.(url);
      if (opened && typeof opened.catch === "function") {
        opened.then(() => log("login: the browser took it")).catch((error) => {
          noteError("open", error);
          publish("error", "Could not open the browser.");
        });
      }
    } catch (error) {
      noteError("open", error);
      publish("error", "Could not open the browser.");
    }
  }
  var picking = false;
  async function resumeFromClipboard() {
    if (picking) return false;
    const saved = settings();
    if (!saved.verifier || !saved.state) return false;
    if (phase !== "waiting" && phase !== "error") return false;
    if (Date.now() - saved.pendingAt > PENDING_TTL_MS) return false;
    picking = true;
    try {
      const clipboard2 = await readClipboard();
      if (!clipboard2.includes("code=")) return false;
      if (!clipboard2.includes(saved.state)) return false;
      log("login: the copied link is the one we were waiting for");
      return await completeLogin(clipboard2);
    } finally {
      picking = false;
    }
  }
  async function completeLogin(pasted) {
    const saved = settings();
    try {
      const parsed = parseRedirect(pasted);
      if (saved.usedCode && parsed.code === saved.usedCode && saved.accessToken) {
        log("login: that link was already used, so the session is what is retried");
        return await startSession();
      }
      if (!saved.verifier || !saved.state) {
        throw new ApiError("Tap Log in first.");
      }
      if (Date.now() - saved.pendingAt > PENDING_TTL_MS) {
        throw new ApiError("That login expired. Tap Log in again.");
      }
      if (parsed.state && parsed.state !== saved.state) {
        throw new ApiError("That link is from an older login. Tap Log in again.");
      }
      publish("connecting", "Connecting");
      log("login: exchanging the code");
      const tokens = await exchangeCode(parsed.code, saved.verifier);
      log("login: token received");
      update({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
        scope: tokens.scope,
        usedCode: parsed.code
      });
      const live = await begin();
      if (live) {
        update({ verifier: "", state: "", pendingAt: 0 });
        log("login: done, the session is live");
      } else {
        log("login: the session did not come up; Connect retries it");
      }
      return live;
    } catch (error) {
      log(`login: ${describe(error)}`);
      publish("error", short(error));
      return false;
    }
  }
  async function connect(pasted) {
    const typed = (pasted ?? "").trim();
    const candidate = typed || await readClipboard();
    if (candidate.includes("code=")) {
      return await completeLogin(candidate);
    }
    if (settings().accessToken) {
      log("connect: no link, so the session is what is retried");
      return await startSession();
    }
    log("connect: no link and no login");
    publish("error", "Tap Log in first.");
    return false;
  }

  // js/settings.tsx
  function SettingsComponent({ api }) {
    const React = react();
    const Design = design() ?? {};
    const Page = component("Page");
    const TableRowAssetIcon = component("TableRowAssetIcon");
    const { Button, Stack, TableRow, TableRowGroup, TextField } = Design;
    React.useEffect(() => {
      if (api?.jsonStorage) bind(api.jsonStorage);
    }, [api]);
    const saved = useSettings();
    const runtime = useRuntime();
    const [link, setLink] = React.useState("");
    const [busy2, setBusy] = React.useState(false);
    const onConnect = async () => {
      if (busy2) return;
      setBusy(true);
      try {
        if (await connect(link)) setLink("");
      } finally {
        setBusy(false);
      }
    };
    return /* @__PURE__ */ React.createElement(Page, null, /* @__PURE__ */ React.createElement(Stack, { spacing: 24 }, /* @__PURE__ */ React.createElement(TableRowGroup, null, /* @__PURE__ */ React.createElement(
      TableRow,
      {
        icon: /* @__PURE__ */ React.createElement(TableRowAssetIcon, { name: "EyeIcon" }),
        label: "Log in",
        subLabel: "Opens Discord's authorize page",
        onPress: beginLogin
      }
    )), /* @__PURE__ */ React.createElement(Stack, { spacing: 12 }, /* @__PURE__ */ React.createElement(
      TextField,
      {
        value: link,
        onChange: setLink,
        placeholder: "Paste the link from the address bar"
      }
    ), /* @__PURE__ */ React.createElement(
      Button,
      {
        text: "Connect",
        size: "md",
        variant: "primary",
        disabled: busy2,
        loading: busy2,
        onPress: onConnect
      }
    )), /* @__PURE__ */ React.createElement(TableRowGroup, null, /* @__PURE__ */ React.createElement(TableRow, { label: "Status", subLabel: runtime.text }), /* @__PURE__ */ React.createElement(
      TableRow,
      {
        label: saved.paused || !saved.sessionToken ? "Start" : "Stop",
        variant: saved.paused || !saved.sessionToken ? "default" : "danger",
        disabled: !saved.accessToken,
        onPress: saved.paused || !saved.sessionToken ? startSession : stop
      }
    )), /* @__PURE__ */ React.createElement(TableRowGroup, null, /* @__PURE__ */ React.createElement(
      TableRow,
      {
        icon: /* @__PURE__ */ React.createElement(TableRowAssetIcon, { name: "CopyIcon" }),
        label: "Copy log",
        onPress: copyLog
      }
    ))));
  }

  // js/index.tsx
  var index_default = plugin({
    jsonStorage: {
      load: true,
      default: DEFAULTS
    },
    start({ cleanup, jsonStorage }) {
      try {
        begin2(jsonStorage, cleanup);
      } catch (error) {
        noteError("start", error);
      }
    },
    SettingsComponent
  });
  function begin2(jsonStorage, cleanup) {
    {
      bind(jsonStorage);
      log(`VR Status ${"1.1.6"} started`);
      const storage2 = jsonStorage;
      const start = () => {
        const saved = settings();
        log(
          `storage: ${storage2?.loaded ? "loaded" : "not loaded"}, ${saved.accessToken ? "a login is stored" : "no login stored"}`
        );
        resume();
      };
      if (storage2 && storage2.loaded === false && typeof storage2.get === "function") {
        Promise.resolve(storage2.get()).then(start).catch((error) => {
          log(`storage: could not be read, ${String(error)}`);
          start();
        });
      } else {
        start();
      }
      let subscription = null;
      try {
        subscription = appState()?.addEventListener?.("change", (state2) => {
          if (state2 === "active") void resumeFromClipboard();
        });
      } catch (error) {
        noteError("clipboard watch", error);
      }
      cleanup(() => {
        try {
          subscription?.remove?.();
        } catch {
        }
        stopForGood();
        bind(null);
      });
    }
  }
  return __toCommonJS(index_exports);
})();

return VRStatusModule})()