import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-storage.js';
import { getAnalytics } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-analytics.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js';

const firebaseConfig = {

  apiKey: "AIzaSyCsRJa2pAdQY-0enY2uOqV-M-VahoDD-Xk",

  authDomain: "repdimarcol.firebaseapp.com",

  projectId: "repdimarcol",

  storageBucket: "repdimarcol.firebasestorage.app",

  messagingSenderId: "304585060744",

  appId: "1:304585060744:web:8b6b333969321809cd4a3d"

};


const app = initializeApp(firebaseConfig);

const db = getFirestore(app);
const storage = getStorage(app);
const analytics = getAnalytics(app);
const auth = getAuth(app);

export { db, storage, analytics, auth };

document.getElementById("submit").addEventListener('click', function(e){
    e.preventDefault();
    set(ref(db, 'user/' +document.getElementById("username").value), 
    {
        username: document.getElementById("username").value,
        email: document.getElementById("email").value,
        phone: document.getElementById("phone").value,
        password: document.getElementById("password").value
    });
    alert("Datos guardados correctamente.");
});

console.log("Conexión a Firebase establecida correctamente.");