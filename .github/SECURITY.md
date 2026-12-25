# Security

Report a problem privately: "Security" tab, "Report a vulnerability". Do not open a public issue.

What protects visitors:

- the page may only load its own files (Content Security Policy), and `src/data/reading.ts` refuses any outside address;
- `npm run checks` refuses dangerous browser features, hidden characters, unreadable code, unknown packages and unpinned actions;
- packages never run a program when installed, and come from the npm registry with a checksum;
- every change is reviewed. The checks help the reviewer, they do not replace one.
