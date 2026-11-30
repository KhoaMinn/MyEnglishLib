// ==========================================================================
// MYENGLISHLIB - FIREBASE INITIALIZATION
// Firebase v12 SDK (modular) với Google Authentication + Firestore
// ==========================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDjNV-HjUH6IUe0HwH5nHaBUUCSnirVato",
  authDomain: "myuyen-344fb.firebaseapp.com",
  projectId: "myuyen-344fb",
  storageBucket: "myuyen-344fb.firebasestorage.app",
  messagingSenderId: "330160857127",
  appId: "1:330160857127:web:1fcc96cc97edad06226e02"
};

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Auth
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Firestore
export const db = getFirestore(app);

// Export auth functions
export { signInWithPopup, signOut, onAuthStateChanged };
