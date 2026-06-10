
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function testPermission() {
    try {
        const testDocRef = doc(db, 'documents', 'test_doc');
        console.log('Attempting to read test_doc...');
        const snap = await getDoc(testDocRef);
        console.log('Read success:', snap.exists());
    } catch (e) {
        console.error('Read failed:', e);
    }
}

testPermission();
