/* =====================================================================
   GrampWeb Cloud Bridge — Firebase Auth (Google) + Firestore Sync
   + Cloudinary Upload + Android Chrome-to-App Redirect + PWA Support
   ===================================================================== */
const CFG = window.GRAMPWEB_CONFIG || {};
const fbCfg = CFG.firebase || {};
const cldCfg = CFG.cloudinary || {};

const isHttp = location.protocol === "http:" || location.protocol === "https:";
const hasFirebaseKeys =
  isHttp &&
  fbCfg.apiKey &&
  !String(fbCfg.apiKey).startsWith("PASTE_YOUR_") &&
  fbCfg.projectId &&
  !String(fbCfg.projectId).startsWith("PASTE_YOUR_");

const hasCloudinaryKeys =
  isHttp &&
  cldCfg.cloudName &&
  !String(cldCfg.cloudName).startsWith("PASTE_YOUR_") &&
  cldCfg.uploadPreset &&
  !String(cldCfg.uploadPreset).startsWith("PASTE_YOUR_");

// Detect Android in-app WebViews (WhatsApp, Facebook, Instagram) where Google OAuth is blocked
function isInAppWebView() {
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|Instagram|WhatsApp|Line\/|wv\)/i.test(ua);
}

function isStandalonePWA() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true ||
    new URLSearchParams(location.search).get("source") === "pwa"
  );
}

// Opens exact current or target URL in Android Chrome browser (for smooth Google Login!)
function openUrlInChrome(targetRelativeOrFull) {
  let fullUrl = location.href;
  if (targetRelativeOrFull) {
    try {
      fullUrl = new URL(targetRelativeOrFull, location.href).href;
    } catch (e) {
      fullUrl = location.href;
    }
  }
  const isAndroid = /Android/i.test(navigator.userAgent || "");
  if (isAndroid && /^https?:\/\//i.test(fullUrl)) {
    const scheme = fullUrl.startsWith("https://") ? "https" : "http";
    const stripped = fullUrl.replace(/^https?:\/\//i, "");
    const intentUrl = `intent://${stripped}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(fullUrl)};end`;
    window.location.href = intentUrl;
    return true;
  }
  window.open(fullUrl, "_blank");
  return false;
}

// PWA Install Prompt handler
let deferredInstallPrompt = window.__gwInstallPrompt || null;
const installListeners = [];
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  window.__gwInstallPrompt = e;
  installListeners.forEach((fn) => { try { fn(true); } catch (err) {} });
});

async function promptInstallPWA() {
  if (!deferredInstallPrompt) return false;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installListeners.forEach((fn) => { try { fn(false); } catch (err) {} });
  return choice && choice.outcome === "accepted";
}

// Register Service Worker cleanly on HTTPS
if (isHttp && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}

// Cloudinary Unsigned Image Upload
async function uploadToCloudinary(fileOrDataUrl, folder = "grampweb_grocery") {
  if (!hasCloudinaryKeys) return null;
  try {
    const fd = new FormData();
    fd.append("file", fileOrDataUrl);
    fd.append("upload_preset", cldCfg.uploadPreset);
    fd.append("folder", folder);
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cldCfg.cloudName)}/image/upload`,
      { method: "POST", body: fd }
    );
    if (!res.ok) throw new Error("Cloudinary HTTP " + res.status);
    const data = await res.json();
    return data.secure_url || null;
  } catch (err) {
    console.warn("Cloudinary Upload fallback to local:", err);
    return null;
  }
}

// Firebase Cloud Engine (Dynamic Import so offline/local files never break!)
let fbAuth = null;
let fbDb = null;
let fbModules = null;
let initPromise = null;
let suppressLocalWrite = false;

async function ensureFirebase() {
  if (!hasFirebaseKeys) return false;
  if (fbAuth && fbDb) return true;
  if (!initPromise) {
    initPromise = (async () => {
      const [appMod, authMod, fsMod] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js")
      ]);
      const app = appMod.initializeApp(fbCfg);
      fbAuth = authMod.getAuth(app);
      fbDb = fsMod.getFirestore(app);
      fbModules = { appMod, authMod, fsMod };
      try {
        await authMod.setPersistence(fbAuth, authMod.browserLocalPersistence);
      } catch (e) {}
      return true;
    })();
  }
  return initPromise;
}

const SYNC_KEY_MAP = {
  gw_s5_super_admin: "super_admin",
  gw_s5_shop: "shop",
  gw_s5_staff: "staff",
  gw_s5_categories: "categories",
  gw_s5_products: "products",
  gw_s5_customers: "customers",
  gw_s5_cust_ledger: "cust_ledger",
  gw_s5_suppliers: "suppliers",
  gw_s5_sup_ledger: "sup_ledger",
  gw_s5_purchases: "purchases",
  gw_s5_expenses: "expenses",
  gw_s5_sales: "sales",
  gw_s5_stock_logs: "stock_logs",
  gw_s5_online_orders: "online_orders",
  gw_s5_cash_closings: "cash_closings"
};

async function syncKeyToCloud(storageKey, rawJsonString) {
  if (!hasFirebaseKeys || suppressLocalWrite) return;
  const docId = SYNC_KEY_MAP[storageKey];
  if (!docId) return;
  try {
    const ok = await ensureFirebase();
    if (!ok) return;
    const { doc, setDoc, serverTimestamp } = fbModules.fsMod;
    await setDoc(doc(fbDb, "portalState", docId), {
      key: storageKey,
      payload: rawJsonString,
      updatedAt: serverTimestamp(),
      updatedBy: fbAuth.currentUser ? fbAuth.currentUser.email : "public"
    }, { merge: true });
  } catch (err) {
    console.warn("Cloud sync skipped:", docId, err.code || err.message);
  }
}

async function startRealtimeSync(keysList, onRemoteChange) {
  if (!hasFirebaseKeys) return [];
  const ok = await ensureFirebase();
  if (!ok) return [];
  const { doc, onSnapshot } = fbModules.fsMod;
  const unsubs = [];
  keysList.forEach((storageKey) => {
    const docId = SYNC_KEY_MAP[storageKey];
    if (!docId) return;
    const u = onSnapshot(doc(fbDb, "portalState", docId), (snap) => {
      if (!snap.exists()) return;
      const remotePayload = snap.data()?.payload;
      if (typeof remotePayload !== "string") return;
      const curLocal = (() => { try { return localStorage.getItem(storageKey); } catch (e) { return null; } })();
      if (curLocal !== remotePayload) {
        suppressLocalWrite = true;
        try { localStorage.setItem(storageKey, remotePayload); } catch (e) {}
        suppressLocalWrite = false;
        if (typeof onRemoteChange === "function") onRemoteChange(storageKey);
      }
    }, (err) => {
      console.warn("Firestore listen warning:", docId, err.code || err.message);
    });
    unsubs.push(u);
  });
  return unsubs;
}

async function signInWithGoogle() {
  const ok = await ensureFirebase();
  if (!ok) throw new Error("FIREBASE_NOT_CONFIGURED");
  const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = fbModules.authMod;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const result = await signInWithPopup(fbAuth, provider);
    return result.user;
  } catch (err) {
    if (err && (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")) {
      await signInWithRedirect(fbAuth, provider);
      return null;
    }
    throw err;
  }
}

async function signOutGoogle() {
  if (!hasFirebaseKeys) return;
  const ok = await ensureFirebase();
  if (!ok) return;
  await fbModules.authMod.signOut(fbAuth);
}

async function watchGoogleAuth(callback) {
  if (!hasFirebaseKeys) {
    callback(null);
    return () => {};
  }
  const ok = await ensureFirebase();
  if (!ok) {
    callback(null);
    return () => {};
  }
  const { getRedirectResult, onAuthStateChanged } = fbModules.authMod;
  try {
    await getRedirectResult(fbAuth);
  } catch (e) {
    console.warn("Redirect auth check:", e.code || e.message);
  }
  return onAuthStateChanged(fbAuth, (user) => {
    callback(user ? {
      uid: user.uid,
      email: (user.email || "").toLowerCase(),
      displayName: user.displayName || "",
      photoURL: user.photoURL || ""
    } : null);
  });
}

function getAuthorizedSuperAdmins() {
  return (CFG.superAdminEmails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean);
}

function getAuthorizedShopOwners() {
  const fromCfg = (CFG.shopOwnerEmails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  try {
    const sa = JSON.parse(localStorage.getItem("gw_s5_super_admin") || "{}");
    const fromSA = (sa.ownerGoogleEmail || "").trim().toLowerCase();
    if (fromSA && !fromCfg.includes(fromSA)) fromCfg.push(fromSA);
  } catch (e) {}
  return fromCfg;
}

window.GW_CLOUD = {
  isCloudEnabled: hasFirebaseKeys,
  isCloudinaryEnabled: hasCloudinaryKeys,
  isInAppWebView,
  isStandalonePWA,
  openUrlInChrome,
  onInstallAvailable(fn) {
    installListeners.push(fn);
    if (deferredInstallPrompt) fn(true);
  },
  promptInstallPWA,
  uploadToCloudinary,
  syncKeyToCloud,
  startRealtimeSync,
  signInWithGoogle,
  signOutGoogle,
  watchGoogleAuth,
  getAuthorizedSuperAdmins,
  getAuthorizedShopOwners
};

window.dispatchEvent(new CustomEvent("gw-cloud-ready"));
