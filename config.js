/* =====================================================================
   GrampWeb Grocery Manager — Central Configuration (config.js)
   Hostinger वर अपलोड करण्यापूर्वी फक्त खालील माहिती भरा.
   (जोवर PASTE_YOUR_... तसेच आहे, तोवर अ‍ॅप आपोआप Local Demo Mode मध्ये चालेल.)
   ===================================================================== */
window.GRAMPWEB_CONFIG = {
  // 1. Firebase Web App Config (Firebase Console -> Project Settings -> Your Apps)
  firebase: {
    apiKey: "PASTE_YOUR_FIREBASE_API_KEY",
    authDomain: "PASTE_YOUR_PROJECT.firebaseapp.com",
    projectId: "PASTE_YOUR_PROJECT_ID",
    storageBucket: "PASTE_YOUR_PROJECT.appspot.com",
    messagingSenderId: "PASTE_YOUR_SENDER_ID",
    appId: "PASTE_YOUR_APP_ID"
  },

  // 2. Cloudinary Unsigned Upload Config (Product Photos व Shop Logo साठी)
  cloudinary: {
    cloudName: "PASTE_YOUR_CLOUD_NAME",
    uploadPreset: "PASTE_YOUR_UNSIGNED_PRESET"
  },

  // 3. अधिकृत Super Admin Gmail पत्ते (admin.html साठी Google Login परवानगी)
  superAdminEmails: [
    "aniltormal@gmail.com"
  ],

  // 4. अधिकृत दुकान मालक Gmail पत्ते (store.html साठी Google Login परवानगी)
  // टीप: Super Admin पॅनलमधूनही नंतर दुकान मालकाचा Gmail बदलता येतो.
  shopOwnerEmails: [
    "owner@gmail.com"
  ]
};
