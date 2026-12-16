const CHANNEL_TITLE = "Tele2Drive";
const CHANNEL_MARK = "#teledisco-v1"; // keep compatibility with desktop app channel marker

let TelegramClient, Api, StringSession;

async function loadTelegramLib() {
  // Browser polyfills GramJS expects
  if (!globalThis.Buffer) {
    const bufMod = await import("https://esm.sh/buffer@6.0.3?target=es2020");
    globalThis.Buffer = bufMod.Buffer || bufMod.default?.Buffer || bufMod.default;
  }
  globalThis.global = globalThis.global || globalThis;
  globalThis.process = globalThis.process || { env: { DEBUG: undefined }, version: "", browser: true, nextTick: (fn, ...a) => queueMicrotask(() => fn(...a)) };

  // Load GramJS from a single CDN source to avoid duplicate module instances.
  const base = "https://esm.sh/telegram@2.26.22";
  const tg = await withTimeout(import(base + "?target=es2020"), 45000, "Loading Telegram library");
  TelegramClient = tg.TelegramClient;
  Api = tg.Api;

  // Resolve StringSession from same package
  if (typeof tg.StringSession === "function") {
    StringSession = tg.StringSession;
  } else if (tg.sessions && typeof tg.sessions.StringSession === "function") {
    StringSession = tg.sessions.StringSession;
  } else {
    const sess = await withTimeout(import(base + "/sessions?target=es2020"), 30000, "Loading Telegram sessions");
    StringSession = sess.StringSession || (sess.default && sess.default.StringSession);
    if (typeof StringSession !== "function" && typeof sess.default === "function") StringSession = sess.default;
  }

  if (typeof TelegramClient !== "function") throw new Error("TelegramClient not found");
  if (!Api) throw new Error("Telegram Api not found");
  if (typeof StringSession !== "function") {
    throw new Error("StringSession not found. telegram exports: " + Object.keys(tg).slice(0, 25).join(", "));
  }
}

const els = {
  viewLoading: document.getElementById("viewLoading"),
  viewSetup: document.getElementById("viewSetup"),
  viewLogin: document.getElementById("viewLogin"),
  viewMain: document.getElementById("viewMain"),
  subtitle: document.getElementById("subtitle"),
  btnLogout: document.getElementById("btnLogout"),
  apiId: document.getElementById("apiId"),
  apiHash: document.getElementById("apiHash"),
  btnSaveApi: document.getElementById("btnSaveApi"),
  setupMsg: document.getElementById("setupMsg"),
  phone: document.getElementById("phone"),
  code: document.getElementById("code"),
  password: document.getElementById("password"),
  btnSendCode: document.getElementById("btnSendCode"),
  btnSignIn: document.getElementById("btnSignIn"),
  btnPassword: document.getElementById("btnPassword"),
  loginStepPhone: document.getElementById("loginStepPhone"),
  loginStepCode: document.getElementById("loginStepCode"),
  loginStepPassword: document.getElementById("loginStepPassword"),
  loginMsg: document.getElementById("loginMsg"),
  userLabel: document.getElementById("userLabel"),
  channelLabel: document.getElementById("channelLabel"),
  btnRefresh: document.getElementById("btnRefresh"),
  fileInput: document.getElementById("fileInput"),
  fileList: document.getElementById("fileList"),
  uploadBox: document.getElementById("uploadBox"),
  uploadName: document.getElementById("uploadName"),
  uploadPct: document.getElementById("uploadPct"),
  uploadBar: document.getElementById("uploadBar"),
};

const store = {
  get apiId() { return localStorage.getItem("t2d_api_id") || ""; },
  set apiId(v) { localStorage.setItem("t2d_api_id", String(v || "").trim()); },
  get apiHash() { return localStorage.getItem("t2d_api_hash") || ""; },
  set apiHash(v) { localStorage.setItem("t2d_api_hash", String(v || "").trim()); },
  get session() { return localStorage.getItem("t2d_session") || ""; },
  set session(v) { localStorage.setItem("t2d_session", v || ""); },
  clearSession() { localStorage.removeItem("t2d_session"); },
  clearAll() { localStorage.removeItem("t2d_api_id"); localStorage.removeItem("t2d_api_hash"); localStorage.removeItem("t2d_session"); },
};

let client = null;
let channel = null; // { id, accessHash, title }
let phoneCodeHash = null;
let currentPhone = "";

function show(view) {
  for (const v of [els.viewLoading, els.viewSetup, els.viewLogin, els.viewMain]) v.classList.add("hidden");
  view.classList.remove("hidden");
}

function setMsg(el, text, type = "") {
  el.textContent = text || "";
  el.className = "msg" + (type ? " " + type : "");
}

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  if (label) btn.textContent = label;
}

function fmtBytes(n) {
  if (!Number.isFinite(n) || n < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (i === 0 ? String(v) : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)) + " " + units[i];
}

function fmtDate(ts) {
  try { return new Date(ts * 1000).toLocaleString(); } catch { return ""; }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}

function fileIcon(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (["jpg","jpeg","png","gif","webp","heic"].includes(ext)) return "🖼️";
  if (["mp4","mov","mkv","avi","webm"].includes(ext)) return "🎬";
  if (["mp3","wav","flac","m4a","ogg"].includes(ext)) return "🎵";
  if (["zip","rar","7z","tar","gz"].includes(ext)) return "📦";
  if (["pdf"].includes(ext)) return "📄";
  if (["apk"].includes(ext)) return "🤖";
  return "📁";
}

function getApi() {
  const apiId = parseInt(store.apiId, 10);
  const apiHash = store.apiHash;
  if (!apiId || !apiHash) return null;
  return { apiId, apiHash };
}

async function makeClient() {
  const api = getApi();
  if (!api) throw new Error("Missing API ID / API Hash");
  const session = new StringSession(store.session);
  const c = new TelegramClient(session, api.apiId, api.apiHash, {
    connectionRetries: 5,
    useWSS: true,
  });
  c.setLogLevel("none");
  await c.connect();
  return c;
}

async function ensureAuthorized() {
  const me = await client.getMe();
  if (!me) throw new Error("Not signed in");
  return me;
}

async function findOrCreateChannel() {
  // Try to find an existing Tele2Drive channel (prefer one with the marker in description)
  const dialogs = await client.getDialogs({ limit: 100 });
  let found = null;
  for (const d of dialogs) {
    const ent = d.entity;
    if (!ent || !ent.className) continue;
    if (ent.className !== "Channel") continue;
    if (!ent.megagroup && ent.title === CHANNEL_TITLE) {
      // Check description for marker
      try {
        const full = await client.invoke(new Api.channels.GetFullChannel({ channel: ent }));
        const about = (full.fullChat && full.fullChat.about) || "";
        if (about.includes(CHANNEL_MARK)) { found = ent; break; }
        if (!found) found = ent; // fallback to title match
      } catch {
        if (!found) found = ent;
      }
    }
  }
  if (found) return found;

  // Create a new private channel
  const res = await client.invoke(new Api.channels.CreateChannel({
    title: CHANNEL_TITLE,
    about: `Tele2Drive mobile storage ${CHANNEL_MARK}`,
    megagroup: false,
  }));
  const ch = res.chats && res.chats.find(c => c.className === "Channel");
  if (!ch) throw new Error("Could not create storage channel");
  return ch;
}

function channelToInput(ch) {
  return new Api.InputChannel({ channelId: ch.id, accessHash: ch.accessHash });
}

async function loadFiles() {
  els.fileList.innerHTML = '<p class="muted">Loading files…</p>';
  const input = channelToInput(channel);
  const msgs = await client.getMessages(input, { limit: 100 });
  const files = [];
  for (const m of msgs) {
    if (!m || !m.media) continue;
    const doc = m.document || (m.media && m.media.document);
    if (!doc) continue;
    let name = "file";
    let size = Number(doc.size || 0);
    const attrs = doc.attributes || [];
    for (const a of attrs) {
      if (a.className === "DocumentAttributeFilename" && a.fileName) name = a.fileName;
    }
    files.push({ id: m.id, name, size, date: m.date, msg: m });
  }

  if (!files.length) {
    els.fileList.innerHTML = '<div class="empty">No files yet.<br><span class="muted">Tap Upload to add one.</span></div>';
    return;
  }

  els.fileList.innerHTML = files.map(f => `
    <div class="file-item" data-id="${f.id}">
      <div class="file-icon">${fileIcon(f.name)}</div>
      <div class="file-body">
        <div class="file-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</div>
        <div class="file-meta">${fmtBytes(f.size)} · ${fmtDate(f.date)}</div>
      </div>
      <div class="file-actions">
        <button class="icon-btn" data-action="download" data-id="${f.id}" title="Download" aria-label="Download">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12m0 0l4-4m-4 4l-4-4M5 19h14" stroke-linecap="round"/></svg>
        </button>
        <button class="icon-btn danger" data-action="delete" data-id="${f.id}" title="Delete" aria-label="Delete">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 7h12l-1 12H7L6 7zm3-3h6l1 3H8l1-3z" stroke-linecap="round"/></svg>
        </button>
      </div>
    </div>
  `).join("");

  // Store message refs for actions
  window.__t2dFiles = new Map(files.map(f => [String(f.id), f]));
}

async function downloadFile(id) {
  const entry = window.__t2dFiles && window.__t2dFiles.get(String(id));
  if (!entry) return;
  const btn = els.fileList.querySelector(`[data-action="download"][data-id="${CSS.escape(String(id))}"]`);
  if (btn) btn.disabled = true;
  try {
    els.subtitle.textContent = `Downloading ${entry.name}…`;
    const buffer = await client.downloadMedia(entry.msg, {
      progressCallback: (downloaded, total) => {
        const t = Number(total) || entry.size || 0;
        if (t > 0) els.subtitle.textContent = `Downloading ${entry.name}… ${Math.floor(Number(downloaded) * 100 / t)}%`;
      },
    });
    const blob = new Blob([buffer], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = entry.name || "file";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    els.subtitle.textContent = "Download complete";
  } catch (e) {
    alert("Download failed: " + (e.message || e));
    els.subtitle.textContent = "Download failed";
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteFile(id) {
  const entry = window.__t2dFiles && window.__t2dFiles.get(String(id));
  if (!entry) return;
  if (!confirm(`Delete "${entry.name}" from Telegram channel?`)) return;
  try {
    await client.deleteMessages(channelToInput(channel), [Number(id)], { revoke: true });
    await loadFiles();
  } catch (e) {
    alert("Delete failed: " + (e.message || e));
  }
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  els.uploadBox.classList.remove("hidden");
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      els.uploadName.textContent = files.length > 1 ? `(${i + 1}/${files.length}) ${file.name}` : file.name;
      els.uploadPct.textContent = "0%";
      els.uploadBar.style.width = "0%";
      await client.sendFile(channelToInput(channel), {
        file,
        caption: "",
        forceDocument: true,
        workers: 1,
        progressCallback: (done, total) => {
          const t = Number(total) || file.size || 1;
          const pct = Math.max(0, Math.min(100, Math.floor(Number(done) * 100 / t)));
          els.uploadPct.textContent = pct + "%";
          els.uploadBar.style.width = pct + "%";
        },
      });
    }
    els.uploadName.textContent = "Upload complete";
    els.uploadPct.textContent = "100%";
    els.uploadBar.style.width = "100%";
    await loadFiles();
  } catch (e) {
    alert("Upload failed: " + (e.message || e));
  } finally {
    setTimeout(() => els.uploadBox.classList.add("hidden"), 1200);
    els.fileInput.value = "";
  }
}

async function showMain() {
  const me = await ensureAuthorized();
  const name = [me.firstName, me.lastName].filter(Boolean).join(" ") || me.username || "Signed in";
  els.userLabel.textContent = name;
  els.btnLogout.classList.remove("hidden");
  show(els.viewMain);
  els.subtitle.textContent = "Connected";

  if (!channel) {
    els.channelLabel.textContent = "Setting up…";
    channel = await findOrCreateChannel();
  }
  els.channelLabel.textContent = channel.title || CHANNEL_TITLE;
  await loadFiles();
}

function showLogin() {
  show(els.viewLogin);
  els.btnLogout.classList.add("hidden");
  els.subtitle.textContent = "Sign in to Telegram";
  els.loginStepPhone.classList.remove("hidden");
  els.loginStepCode.classList.add("hidden");
  els.loginStepPassword.classList.add("hidden");
  setMsg(els.loginMsg, "");
}

function showSetup() {
  show(els.viewSetup);
  els.btnLogout.classList.add("hidden");
  els.subtitle.textContent = "Setup";
  els.apiId.value = store.apiId;
  els.apiHash.value = store.apiHash;
  setMsg(els.setupMsg, "");
}

// ---- Events ----

els.btnSaveApi.addEventListener("click", async () => {
  const apiId = (els.apiId.value || "").trim();
  const apiHash = (els.apiHash.value || "").trim();
  if (!/^\d+$/.test(apiId) || !apiHash) {
    setMsg(els.setupMsg, "Enter a valid numeric API ID and API hash.", "error");
    return;
  }
  store.apiId = apiId;
  store.apiHash = apiHash;
  setMsg(els.setupMsg, "Saved.", "ok");
  try {
    setBusy(els.btnSaveApi, true, "Connecting…");
    if (client) { try { await client.disconnect(); } catch {} }
    client = await makeClient();
    const authorized = await client.checkAuthorization();
    if (authorized) {
      await showMain();
    } else {
      showLogin();
    }
  } catch (e) {
    setMsg(els.setupMsg, "Connection failed: " + (e.message || e), "error");
  } finally {
    setBusy(els.btnSaveApi, false, "Save & continue");
  }
});

els.btnSendCode.addEventListener("click", async () => {
  const phone = (els.phone.value || "").trim();
  if (!phone) { setMsg(els.loginMsg, "Enter your phone number with country code.", "error"); return; }
  try {
    setBusy(els.btnSendCode, true, "Sending…");
    setMsg(els.loginMsg, "Sending code…");
    const api = getApi();
    const result = await client.sendCode({ apiId: api.apiId, apiHash: api.apiHash }, phone);
    phoneCodeHash = result.phoneCodeHash;
    currentPhone = phone;
    els.loginStepPhone.classList.add("hidden");
    els.loginStepCode.classList.remove("hidden");
    setMsg(els.loginMsg, "Code sent. Check your Telegram app.", "ok");
  } catch (e) {
    setMsg(els.loginMsg, "Failed to send code: " + (e.message || e), "error");
  } finally {
    setBusy(els.btnSendCode, false, "Send code");
  }
});

els.btnSignIn.addEventListener("click", async () => {
  const code = (els.code.value || "").trim();
  if (!code) { setMsg(els.loginMsg, "Enter the code you received.", "error"); return; }
  try {
    setBusy(els.btnSignIn, true, "Signing in…");
    await client.invoke(new Api.auth.SignIn({
      phoneNumber: currentPhone,
      phoneCodeHash,
      phoneCode: code,
    }));
    store.session = client.session.save();
    await showMain();
  } catch (e) {
    const msg = String(e.message || e);
    if (msg.includes("SESSION_PASSWORD_NEEDED")) {
      els.loginStepCode.classList.add("hidden");
      els.loginStepPassword.classList.remove("hidden");
      setMsg(els.loginMsg, "Two-step verification password required.", "");
    } else {
      setMsg(els.loginMsg, "Sign-in failed: " + msg, "error");
    }
  } finally {
    setBusy(els.btnSignIn, false, "Sign in");
  }
});

els.btnPassword.addEventListener("click", async () => {
  const pwd = els.password.value || "";
  if (!pwd) { setMsg(els.loginMsg, "Enter your 2FA password.", "error"); return; }
  try {
    setBusy(els.btnPassword, true, "Checking…");
    // GramJS 2.x: compute SRP check for 2FA password
    let computeCheck;
    try {
      ({ computeCheck } = await import("https://esm.sh/telegram@2.26.22/Password?target=es2020"));
    } catch {
      ({ computeCheck } = await import("https://esm.sh/telegram@2.26.22/extensions/Password?target=es2020"));
    }
    const srpResult = await client.invoke(new Api.account.GetPassword());
    const srpCheck = await computeCheck(srpResult, pwd);
    await client.invoke(new Api.auth.CheckPassword({ password: srpCheck }));
    store.session = client.session.save();
    await showMain();
  } catch (e) {
    setMsg(els.loginMsg, "Password failed: " + (e.message || e), "error");
  } finally {
    setBusy(els.btnPassword, false, "Confirm");
  }
});

els.btnRefresh.addEventListener("click", async () => {
  try {
    setBusy(els.btnRefresh, true, "…");
    await loadFiles();
  } catch (e) {
    alert("Refresh failed: " + (e.message || e));
  } finally {
    setBusy(els.btnRefresh, false, "Refresh");
  }
});

els.fileInput.addEventListener("change", (e) => uploadFiles(e.target.files));

els.fileList.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const id = btn.getAttribute("data-id");
  const action = btn.getAttribute("data-action");
  if (action === "download") downloadFile(id);
  if (action === "delete") deleteFile(id);
});

els.btnLogout.addEventListener("click", async () => {
  if (!confirm("Log out from this device?")) return;
  try { await client.invoke(new Api.auth.LogOut()); } catch {}
  store.clearSession();
  channel = null;
  try { if (client) await client.disconnect(); } catch {}
  client = null;
  showLogin();
});

// ---- Boot ----

function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label + " timed out after " + Math.round(ms/1000) + "s")), ms); }),
  ]).finally(() => clearTimeout(t));
}

async function boot() {
  try {
    els.subtitle.textContent = "Loading Telegram library…";
    await withTimeout(loadTelegramLib(), 45000, "Loading Telegram library");
  } catch (e) {
    console.error(e);
    showSetup();
    setMsg(els.setupMsg, "Failed to load Telegram library. Check your internet connection and reopen the app.\n\n" + (e.message || e), "error");
    return;
  }

  try {
    const api = getApi();
    if (!api) { showSetup(); return; }
    client = await makeClient();
    const authorized = await client.checkAuthorization().catch(() => false);
    if (authorized) {
      store.session = client.session.save();
      await showMain();
    } else {
      showLogin();
    }
  } catch (e) {
    console.error(e);
    showSetup();
    setMsg(els.setupMsg, "Could not connect: " + (e.message || e) + ". Check your API ID/hash and internet.", "error");
  }
}

boot();
