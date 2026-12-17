# OpenLearn Admin

For a local-only demo, run npm run demo in the built main project and npm run demo in this repository instead of npm start. Open http://localhost:3200 and click Sign in with both fields empty. This fixed demo administrator uses only the shared sample database on port 3102. Never expose or port-forward either demo server. Restart this app with npm start to return to normal authenticated access.

A separate, dependency-free Node application for reviewing lecturer registrations and course submissions. Requires the updated OpenLearn API with the requests, approve and decline actions.

1. Run the main application at http://127.0.0.1:3101 and open its home page once to initialize storage.
2. If no administrator exists, run the main application's scripts/create-admin.ps1 locally with PowerShell. Choose an unused email and a unique password. It never upgrades an existing user.
3. In this repository run npm start with a supported Node LTS. Open http://localhost:3200 and sign in. Use localhost for the admin app and 127.0.0.1 for the main app to separate host-only cookies.
4. Review pending requests, verify identity and request ID independently and choose Approve or Decline. Decisions are final in this UI. Approval enables lecturer login. Course assignment remains a separate administrator API operation.

5. Select Course reviews and open a pending submission. Expand individual lessons to inspect their content, quiz answers and file links. Request changes with written feedback or confirm Approve & publish. The lecturer sees the feedback on reopening the builder. Refresh the queue after resubmission. Approval publishes only the selected revision. If it changed while open, close the review and refresh.

The review queue uses POST /api/review-queue and /api/review-course from the main OpenLearn application. The admin proxy streams authorized attachments via GET /api/media?id=<uuid> and local numeric JPEG covers. Treat uploaded files and external links as untrusted. Use isolated inspection and malware scanning before opening production uploads. Regular and demo reviews use separate databases.

The admin backend in dashboard.mjs handles POST /api/dashboard through server.mjs. It uses the admin session to fetch the initial pending lecturer page and a pending course count. The course service returns five items per page without a total, so the dashboard displays 5+ for a full page and omits the count if the queue is unavailable. Course drafts stay out of the overview response. The shared OpenLearn API remains required for authentication and persistence.

Run npm test for the proxy boundary tests. For an end-to-end test, build the main app first, install Chrome and run node integration.mjs from this directory. OPENLEARN_PROJECT defaults to ../learnora. The test uses the main project's Playwright install, two temporary loopback servers on ports 32331 and 32332, and a fresh database under the OS temporary directory. No database or credentials belong in this repository.

Configuration uses PORT (3200), ADMIN_ORIGIN (http://localhost:3200) and OPENLEARN_API_ORIGIN (http://127.0.0.1:3101). The latter must match the backend's configured external origin. Use distinct HTTPS hosts behind a trusted reverse proxy preserving Host in production. Bind the Node service to loopback, restrict administrative network access, and implement privileged MFA before public deployment. The proxy accepts only a fixed list of actions, forwards a single session token, and never reads the database. The main backend remains responsible for role checks and final decisions.
