# COMSATS Internship Portal

React and Vite client with Firebase Authentication, Firestore, Storage and a callable Node.js function. Students submit documents. The assigned supervisor, campus internship incharge and campus HOD review them in order. A reviewer can request corrections. Resubmitting archives the previous version and starts a new review.

## Local development

Use Node 22 and Java 21. From a fresh checkout run these commands.

```sh
npm ci
npm ci --prefix functions
npm run dev
```

Open [localhost:5173](http://localhost:5173/). The dev command starts the Firebase demo emulators with a pinned CLI or reuses an existing demo suite. The first launch downloads the CLI and emulator binaries. Vite reports a busy port instead of silently starting a second portal. No local environment file is needed.

Use `npm run dev:live` only when intentionally connecting to the configured Firebase project. Production builds also use that project. Set `VITE_FIREBASE_CONFIG` to a complete Firebase web config to override the default. Never put service account credentials in Vite variables.

## Staff signup in the browser

Open the URL Vite prints and select **Create Account**. Choose **Supervisor**, **Incharge** or **HOD**, select a campus, and enter a test name, employee ID, unique email and password. The sign-in form keeps the selected role and campus. Staff test accounts can sign in immediately without an email. Student signup still uses the verification link printed by the Auth emulator.

Test accounts and records are isolated from the configured Firebase project and disappear when the emulators stop. Use fake credentials. The normal hosted site keeps student-only signup. The staff endpoint requires the demo project plus local Auth, Firestore and Functions emulators. It cannot promote an existing profile.

## Checks

```sh
npm run lint
npm test
npm run build
npx --yes firebase-tools@14.27.0 emulators:exec --project demo-portal --only firestore,storage "npm run test:rules"
```

Run the last command with other emulators stopped. Tests clear the demo Firestore and Storage emulators. They exercise rules and invoke the callable handler directly with test identities. They do not contact the deployed service. CI runs these checks on pushes and pull requests.

## Rollout checklist

1. Back up the existing Firestore and Storage data and rehearse on a separate project. Enable email/password sign-in, email verification, Firestore, Storage and Cloud Functions. Configure Storage CORS for GET requests from the portal origin for DOCX previews. Enable cross-service access for Storage rules to read Firestore profiles.
2. Review existing accounts against university records. A verified personal email proves mailbox ownership only. Review legacy approvals and download links before relying on them. Existing tokenized file URLs can still grant access to anyone holding them. Revoke or rotate previously exposed tokens and update affected references.
3. Check each user document ID matches its uid field. Normalize campusId to one of isb, lhr, abt, wah, atk, swl or vhr. Resolve legacy assignments to assignedSupervisorUid before switching. Review old templates and submissions for missing IDs or duplicate template submissions. All active campus templates currently require all four stamps, including HOD. New campus requirements affect live clearance. Historical academic sessions are not frozen.
4. Provision staff using the process below. Staff access requires a matching role claim. Prepare a maintenance window for the change. Older clients cannot write approval arrays once the new rules take effect.
5. Build with the target web configuration. Deploy the callable function, Firestore and Storage rules, then Hosting to the same explicit project. Review the CLI project and billing configuration before deployment. Never deploy the demo project.
6. Verify sign-in and refresh for all four roles, cross-campus denial, assignment, upload, remote preview, correction, approval, notification and logout on a shared device. Check each step in a second browser. Preserve any unsynced work before clearing legacy browser data. The updated app ignores old account caches. A prior installation may still contain cui_portal_* localStorage entries and the cui_internship_portal IndexedDB database.

## Staff access

Create a verified Firebase Auth account using the personal login email. Verify the staff member and campus independently. Use Application Default Credentials on a trusted admin machine. The first command previews the selected account and the second applies the role. The utility refuses conflicting profiles. It supports supervisor, incharge and hod.

```sh
node functions/provision-staff.js PROJECT UID supervisor isb "Full Name"
node functions/provision-staff.js PROJECT UID supervisor isb "Full Name" --apply
```

Sign out and sign back in after provisioning. Department is profile metadata. Authorization is campus-wide for incharge and HOD, assignment-specific for supervisors. Each approved review records the signer UID and server time. The visible stamp is a graphic.

## Operations

Student workflow actions use Firestore transactions. Student documents and notifications remain embedded for compatibility. Archived corrections live in users/{uid}/versions and the server writes auditLogs. Monitor Firestore document sizes, upload failures and orphaned files. Configure institutional retention and cleanup before handling real records.

Account deletion removes the active profile, then the Auth account. Self-deletion requires recent sign-in. If the Auth step fails, the server leaves a pendingDeletions record. An operator should reconcile that UID with Auth and remove the marker only after confirming deletion. Storage files, archived versions and audit logs are retained for separate review. Template removal deletes the record first and reports file cleanup errors separately.
