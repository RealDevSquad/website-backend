const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const config = require("config");

// Firestore config needs to contain the credentials as a string instead of JS object,
// because we will be setting it as an environment variable during deployment
const credentialsObject = JSON.parse(config.firestore);

// config/default.js ships a placeholder instead of a live service-account key,
// because a key committed to the repository is readable by everyone who can read
// the repository. admin.cert() rejects that placeholder while this module loads,
// which used to stop the server before it could listen at all. Without a real
// key, fall back to application-default credentials: the Firestore emulator and a
// deployment that exports FIRESTORE_CONFIG both work, and a missing credential
// surfaces on the first query that needs Google instead of on import.
const privateKey = credentialsObject.private_key;
const hasServiceAccountKey =
  typeof privateKey === "string" && privateKey.includes("BEGIN PRIVATE KEY");

admin.initializeApp(
  hasServiceAccountKey
    ? { credential: admin.cert(credentialsObject) }
    : { projectId: credentialsObject.project_id }
);

const db = getFirestore();

module.exports = db;
