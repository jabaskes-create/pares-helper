import { getApps, initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

export function db() {
  if (!getApps().length) {
    initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  }
  return getFirestore();
}

// Single-user prototype: one shared secret in the x-app-secret header.
// (Swap for Firebase Auth like your other apps when this leaves prototype stage.)
export function requireSecret(req, res) {
  if (!process.env.APP_SECRET || req.headers["x-app-secret"] !== process.env.APP_SECRET) {
    res.status(401).json({ error: "unauthorized" });
    return false;
  }
  return true;
}
