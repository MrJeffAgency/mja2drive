import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";

const CHANNEL_TITLE = "Tele2Drive";
const CHANNEL_MARK = "#teledisco-v1"; // keep compatibility with desktop app channel marker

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
  scanBox: document.getElementById("scanBox"),
  scanStatus: document.getElementById("scanStatus"),
  scanResult: document.getElementById("scanResult"),
};

const AI_SCAN_URL = "https://luckyai-blush.vercel.app/api/chat?message=";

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
  if (["mp4","mov","mkv","avi","webm","3gp"].includes(ext)) return "🎬";
  if (["mp3","wav","flac","m4a","ogg","aac"].includes(ext)) return "🎵";
  if (["zip","rar","7z","tar","gz"].includes(ext)) return "📦";
  if (["pdf"].includes(ext)) return "📄";
  if (["apk"].includes(ext)) return "🤖";
  return "📁";
}

function isMediaFile(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return ["mp4","mov","mkv","avi","webm","3gp","mp3","wav","flac","m4a","ogg","aac","jpg","jpeg","png","gif","webp","pdf"].includes(ext);
}

function getApi() {
  const apiId = parseInt(store.apiId, 10);
  const apiHash = store.apiHash;
  if (!apiId || !apiHash) return null;
  return { apiId, apiHash };
}

function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error((label || "Operation") + " timed out")), ms); }),
  ]).finally(() => clearTimeout(t));
}

async function makeClient() {
  const api = getApi();
  if (!api) throw new Error("Missing API ID / API Hash");
  const session = new StringSession(store.session);
  const c = new TelegramClient(session, api.apiId, api.apiHash, {
    connectionRetries: 3,
    useWSS: true,
  });
  c.setLogLevel("none");
  await withTimeout(c.connect(), 20000, "Connecting to Telegram");
  return c;
}

async function ensureClient() {
  if (client && client.connected) return client;
  if (client) {
    try { await withTimeout(client.connect(), 20000, "Connecting to Telegram"); return client; } catch {}
  }
  client = await makeClient();
  return client;
}

async function ensureAuthorized() {
  const me = await client.getMe();
  if (!me) throw new Error("Not signed in");
  return me;
}

async function findOrCreateChannel() {
  const dialogs = await client.getDialogs({ limit: 100 });
  let found = null;
  for (const d of dialogs) {
    const ent = d.entity;
    if (!ent || !ent.className) continue;
    if (ent.className !== "Channel") continue;
    if (!ent.megagroup && ent.title === CHANNEL_TITLE) {
      try {
        const full = await client.invoke(new Api.channels.GetFullChannel({ channel: ent }));
        const about = (full.fullChat && full.fullChat.about) || "";
        if (about.includes(CHANNEL_MARK)) { found = ent; break; }
        if (!found) found = ent;
      } catch {
        if (!found) found = ent;
      }
    }
  }
  if (found) return found;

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
        ${isMediaFile(f.name) ? `<button class="icon-btn" data-action="open" data-id="${f.id}" title="Open" aria-label="Open">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 5l10 7-10 7V5z" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>` : ""}
        <button class="icon-btn" data-action="download" data-id="${f.id}" title="Download" aria-label="Download">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12m0 0l4-4m-4 4l-4-4M5 19h14" stroke-linecap="round"/></svg>
        </button>
        <button class="icon-btn danger" data-action="delete" data-id="${f.id}" title="Delete" aria-label="Delete">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 7h12l-1 12H7L6 7zm3-3h6l1 3H8l1-3z" stroke-linecap="round"/></svg>
        </button>
      </div>
    </div>
  `).join("");

  window.__t2dFiles = new Map(files.map(f => [String(f.id), f]));
}

async function fetchFileBlob(entry, purpose = "Downloading") {
  els.subtitle.textContent = `${purpose} ${entry.name}…`;
  const buffer = await client.downloadMedia(entry.msg, {
    progressCallback: (downloaded, total) => {
      const t = Number(total) || entry.size || 0;
      if (t > 0) els.subtitle.textContent = `${purpose} ${entry.name}… ${Math.floor(Number(downloaded) * 100 / t)}%`;
    },
  });
  const type = mimeFor(entry.name);
  return new Blob([buffer], { type });
}

async function downloadFile(id) {
  const entry = window.__t2dFiles && window.__t2dFiles.get(String(id));
  if (!entry) return;
  const btn = els.fileList.querySelector(`[data-action="download"][data-id="${CSS.escape(String(id))}"]`);
  if (btn) btn.disabled = true;
  try {
    const blob = await fetchFileBlob(entry, "Downloading");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = entry.name || "file";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    els.subtitle.textContent = "Download complete";
  } catch (e) {
    alert("Download failed: " + (e.message || e));
    els.subtitle.textContent = "Download failed";
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openPlayer(name, url, mime) {
  const modal = document.getElementById('playerModal');
  const video = document.getElementById('playerVideo');
  const title = document.getElementById('playerTitle');
  const ext = document.getElementById('playerExternal');
  title.textContent = name;
  ext.href = url;
  ext.download = name;
  // For video/audio playback in-page
  video.src = url;
  video.style.display = '';
  modal.classList.remove('hidden');
  video.play().catch(() => {});
}

function closePlayer() {
  const modal = document.getElementById('playerModal');
  const video = document.getElementById('playerVideo');
  video.pause();
  video.removeAttribute('src');
  video.load();
  modal.classList.add('hidden');
}

document.getElementById('playerClose').addEventListener('click', closePlayer);
document.getElementById('playerModal').addEventListener('click', (e) => {
  if (e.target.id === 'playerModal') closePlayer();
});

async function openFile(id) {
  const entry = window.__t2dFiles && window.__t2dFiles.get(String(id));
  if (!entry) return;
  const btn = els.fileList.querySelector(`[data-action="open"][data-id="${CSS.escape(String(id))}"]`);
  if (btn) btn.disabled = true;
  try {
    const blob = await fetchFileBlob(entry, "Opening");
    const url = URL.createObjectURL(blob);
    const mime = mimeFor(entry.name);
    if (mime.startsWith('video/') || mime.startsWith('audio/')) {
      openPlayer(entry.name, url, mime);
      els.subtitle.textContent = "Ready to play";
    } else {
      // Open in a new context so Android can hand it to an external app.
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      els.subtitle.textContent = "Opened";
    }
  } catch (e) {
    alert("Open failed: " + (e.message || e));
    els.subtitle.textContent = "Open failed";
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

function randomBigInt() {
  const rnd = crypto.getRandomValues(new Uint8Array(8));
  let n = 0n;
  for (const b of rnd) n = (n << 8n) + BigInt(b);
  return n & 0x7fffffffffffffffn;
}

async function uploadLargeFile(file, onProgress) {
  // Chunked upload that does NOT load the whole file into memory.
  const size = file.size;
  const name = file.name;
  const isLarge = size > 10 * 1024 * 1024;
  const partSize = 512 * 1024; // 512KB (Telegram-safe)
  const partCount = Math.ceil(size / partSize);
  const fileId = randomBigInt();
  const workers = Math.min(4, partCount);
  let doneParts = 0;

  const toBuf = (u8) => (globalThis.Buffer ? globalThis.Buffer.from(u8) : u8);
  const uploadPart = async (i) => {
    const start = i * partSize;
    const end = Math.min(start + partSize, size);
    const bytes = toBuf(new Uint8Array(await file.slice(start, end).arrayBuffer()));
    while (true) {
      try {
        await client.invoke(isLarge
          ? new Api.upload.SaveBigFilePart({ fileId, filePart: i, fileTotalParts: partCount, bytes })
          : new Api.upload.SaveFilePart({ fileId, filePart: i, bytes })
        );
        break;
      } catch (err) {
        const msg = String(err && (err.message || err));
        const wait = msg.match(/FLOOD_WAIT_(\d+)/);
        if (wait) {
          await new Promise(r => setTimeout(r, (parseInt(wait[1], 10) + 1) * 1000));
          continue;
        }
        throw err;
      }
    }
    doneParts++;
    if (onProgress) onProgress(doneParts / partCount);
  };

  // Run with limited concurrency
  let next = 0;
  const runners = Array.from({ length: workers }, async () => {
    while (next < partCount) {
      const i = next++;
      await uploadPart(i);
    }
  });
  await Promise.all(runners);

  const inputFile = isLarge
    ? new Api.InputFileBig({ id: fileId, parts: partCount, name })
    : new Api.InputFile({ id: fileId, parts: partCount, name, md5Checksum: "" });

  return { inputFile, isLarge };
}

function mimeFor(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const map = {
    jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp',
    mp4:'video/mp4', mov:'video/quicktime', mkv:'video/x-matroska', webm:'video/webm', avi:'video/x-msvideo',
    mp3:'audio/mpeg', wav:'audio/wav', flac:'audio/flac', m4a:'audio/mp4', ogg:'audio/ogg',
    pdf:'application/pdf', zip:'application/zip', txt:'text/plain', json:'application/json',
    apk:'application/vnd.android.package-archive',
  };
  return map[ext] || 'application/octet-stream';
}

async function aiScanFile(file) {
  try {
    els.scanBox.classList.remove("hidden");
    els.scanStatus.textContent = "Scanning…";
    els.scanResult.textContent = "";
    const msg = `Scan this uploaded file and give a short safety/summary report. File name: ${file.name}. Size: ${file.size} bytes. Type: ${file.type || mimeFor(file.name)}.`;
    const res = await fetch(AI_SCAN_URL + encodeURIComponent(msg));
    const raw = await res.text();
    let out = raw;
    try {
      const j = JSON.parse(raw);
      out = j.reply || j.response || j.message || j.answer || j.text || raw;
      if (typeof out !== "string") out = JSON.stringify(out, null, 2);
    } catch {}
    els.scanStatus.textContent = "Done";
    els.scanResult.textContent = out || "(No response)";
  } catch (e) {
    els.scanStatus.textContent = "Failed";
    els.scanResult.textContent = "AI scan failed: " + (e && (e.message || e));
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

      const { inputFile } = await uploadLargeFile(file, (p) => {
        const pct = Math.max(0, Math.min(100, Math.floor(p * 100)));
        els.uploadPct.textContent = pct + "%";
        els.uploadBar.style.width = pct + "%";
      });

      await client.invoke(new Api.messages.SendMedia({
        peer: channelToInput(channel),
        media: new Api.InputMediaUploadedDocument({
          file: inputFile,
          mimeType: mimeFor(file.name),
          attributes: [new Api.DocumentAttributeFilename({ fileName: file.name })],
          forceFile: true,
        }),
        message: '',
        randomId: randomBigInt(),
      }));

      // AI scan after upload (non-blocking for next file selection, but awaited so user sees result)
      await aiScanFile(file);
    }
    els.uploadName.textContent = "Upload complete";
    els.uploadPct.textContent = "100%";
    els.uploadBar.style.width = "100%";
    await loadFiles();
  } catch (e) {
    console.error("Upload failed", e);
    alert("Upload failed: " + (e && (e.message || e)));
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
    setMsg(els.loginMsg, "Connecting to Telegram…");
    await ensureClient();
    setMsg(els.loginMsg, "Sending code…");
    const api = getApi();
    const result = await withTimeout(
      client.sendCode({ apiId: api.apiId, apiHash: api.apiHash }, phone),
      30000,
      "Sending code"
    );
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
    await ensureClient();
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
    await ensureClient();
    const { computeCheck } = await import("telegram/Password");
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
  if (action === "open") openFile(id);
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

async function boot() {
  try {
    const api = getApi();
    if (!api) { showSetup(); return; }

    // If we have no saved session, don't hang on connect at startup; go to login.
    if (!store.session) {
      showLogin();
      // Pre-create client in background for faster login.
      makeClient().then(c => { client = c; }).catch((e) => {
        console.warn("Background connect failed:", e);
      });
      return;
    }

    els.subtitle.textContent = "Connecting to Telegram…";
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
