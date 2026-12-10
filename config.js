// Nastavitve klubskega zidu (Firebase). Vrednosti prekopiraš iz Firebase konzole:
// Project settings → General → Your apps → Web app → "SDK setup and configuration" → Config.
// Ti podatki niso skrivnost: dostop varujejo pravila v firestore.rules.
window.NTK_FIREBASE = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};
// Project settings → Cloud Messaging → Web Push certificates → "Key pair" (javni ključ).
window.NTK_VAPID_KEY = "";
