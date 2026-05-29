# GhostSeal

**The invisible trust layer for the synthetic internet.**

GhostSeal is a document authenticity and provenance platform. It lets a creator or issuer seal a file with an invisible, tamper-evident provenance layer, then lets another user verify that file later by checking whether the sealed provenance can be recovered and whether the current file still matches the original sealed hash.

GhostSeal is not an AI detector. It does not guess whether a file looks AI-generated. Instead, it verifies a declared provenance and tamper-evident origin record that was attached to the file at sealing time.

## Overview

Modern digital files can be edited, copied, generated, and redistributed with very little visible evidence of where they came from. GhostSeal addresses that gap by binding a file to a cryptographic provenance record.

The system supports a document-first workflow:

1. A file is uploaded for sealing.
2. GhostSeal computes the file hash.
3. Provenance metadata is created and encrypted through the Jlyn Cipher bridge.
4. The encrypted provenance payload is embedded as an invisible layer.
5. The sealed file can be downloaded in the same file format.
6. A later upload can be verified against the embedded layer or registry record.
7. The verifier shows the original sealed hash, current uploaded hash, seal recovery status, and final verdict.

## Key Features

- **Invisible provenance layer**: Adds creator, timestamp, file type, disclosure status, hash, and event metadata to the file.
- **Tamper-evident verification**: Compares the current uploaded file hash against the hash captured when the file was sealed.
- **AI disclosure support**: Records whether AI assistance was declared by the creator or issuer.
- **Side-by-side proof view**: Displays original sealed hash, current uploaded hash, seal recovery, and final verdict.
- **Searchable registry**: Stores sealed records, summaries, fingerprints, verification history, and provenance timelines.
- **Downloadable sealed file**: Returns the uploaded file with an embedded GhostSeal layer instead of only returning metadata.
- **Verification report**: Generates a downloadable JSON report for audit and record keeping.
- **PWA shell**: Includes a manifest and service worker for a more app-like browser experience.

## Verification Verdicts

| Verdict | Meaning |
| --- | --- |
| `Authentic` | Provenance was recovered and the uploaded file hash matches the sealed hash. |
| `Tampered` | A provenance seal exists, but the uploaded file no longer matches the sealed hash. |
| `AI-Assisted Declared` | The file is intact and its provenance record declares AI assistance. |
| `Provenance Missing` | No trusted GhostSeal layer or registry match was found. |
| `Origin Unverified` | A seal claim exists, but the origin could not be validated. |

## System Flow

```mermaid
flowchart TD
  A[Upload file] --> B{Choose action}

  B -->|Seal| C[Compute SHA-256 hash]
  C --> D[Create provenance payload]
  D --> E[Encrypt payload with Jlyn Cipher bridge]
  E --> F[Bind payload to file hash and document ID]
  F --> G[Append invisible GhostSeal layer]
  G --> H[Save registry record]
  H --> I[Download sealed file]

  B -->|Verify| J[Read uploaded bytes]
  J --> K{Embedded layer found?}
  K -->|Yes| L[Extract GhostSeal layer]
  K -->|No| M[Lookup registry by claim or hash]
  L --> N[Recover Jlyn payload]
  M --> N
  N --> O[Compare original hash with current hash]
  O --> P{Hash matches?}
  P -->|Yes| Q[Authentic or AI-Assisted Declared]
  P -->|No| R[Tampered]
  N -->|No recoverable provenance| S[Provenance Missing or Origin Unverified]
```

## Architecture

GhostSeal is split into a React frontend, a Node.js API, and a Python bridge for the Jlyn Cipher.

```text
Browser UI
  |
  |  REST requests
  v
Node.js API
  |
  |  child process bridge
  v
Python Jlyn bridge
  |
  v
JlynStarAlgo.py
```

### Frontend

The frontend is a Vite + React application. It provides:

- Command dashboard
- Seal creation flow
- Verification flow
- Registry search
- History view
- Cipher settings panel
- Terminal-style startup screen
- Sealing and scanning animations

### Backend

The backend is a Node.js TypeScript server built with native HTTP primitives. It handles:

- File upload parsing
- SHA-256 hashing
- Seal creation
- Embedded layer generation
- Verification and verdict resolution
- Registry persistence
- Settings persistence
- Static dist serving when enabled

### Jlyn Cipher Bridge

The Node API calls `server/jlyn_bridge.py`, which imports and executes functions from `JlynStarAlgo.py`:

- `jlyn_star_encrypt()`
- `jlyn_star_decrypt()`
- `hash_password()`
- `verify_password()`

The bridge allows the TypeScript API to use the existing Python cipher implementation without rewriting the algorithm in JavaScript.

## Project Structure

```text
.
|-- data/
|   `-- ghostseal_registry_node.json
|-- public/
|   |-- icons/
|   |-- manifest.webmanifest
|   `-- sw.js
|-- scripts/
|   `-- dev.mjs
|-- server/
|   |-- index.ts
|   `-- jlyn_bridge.py
|-- src/
|   |-- api.ts
|   |-- App.tsx
|   |-- main.tsx
|   |-- styles.css
|   `-- types.ts
|-- JlynStarAlgo.py
|-- index.html
|-- package.json
|-- tsconfig.json
`-- vite.config.ts
```

## Sealing Process

When a file is sealed, GhostSeal:

1. Reads the uploaded file bytes.
2. Computes a SHA-256 hash of the original file.
3. Builds a provenance payload containing:
   - Document ID
   - Title
   - Creator or issuer
   - Filename
   - File type
   - MIME type
   - Original file hash
   - AI disclosure status
   - Creation timestamp
   - Provenance events
4. Encrypts the payload through the Jlyn Cipher bridge.
5. Creates a fingerprint and hash binding for the seal.
6. Appends an encoded GhostSeal layer to the original file bytes.
7. Saves a public registry record.
8. Returns the sealed file for download.

## Verification Process

When a file is verified, GhostSeal:

1. Checks whether the uploaded file contains an embedded GhostSeal layer.
2. If an embedded layer is not found, tries to match a claimed document ID or known file hash.
3. Verifies the supplied passphrase against the seal password hash.
4. Decrypts the Jlyn provenance payload.
5. Computes the current uploaded content hash.
6. Compares the original sealed hash with the current hash.
7. Resolves the trust verdict.
8. Displays the proof summary and provenance timeline.

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns API and cipher bridge status. |
| `GET` | `/api/registry` | Lists public registry records. |
| `GET` | `/api/history` | Lists verification and seal activity. |
| `GET` | `/api/settings` | Returns current workspace settings. |
| `GET` | `/api/document?id=...` | Returns one public document record. |
| `POST` | `/api/seal` | Uploads a file and creates a GhostSeal layer. |
| `POST` | `/api/verify` | Uploads a file and resolves a verification verdict. |
| `POST` | `/api/settings` | Updates configurable workspace settings. |

## Local Development

Install dependencies:

```powershell
npm install
```

Start the client and API together:

```powershell
npm run dev
```

Open the app:

```text
http://127.0.0.1:5177
```

The API runs at:

```text
http://127.0.0.1:8787
```

Default local passphrase:

```text
ghostseal-demo
```

## Commands

Typecheck the project:

```powershell
npm run typecheck
```

Create a production build:

```powershell
npm run build
```

Run the API only:

```powershell
npm run dev:api
```

Run the Vite client only:

```powershell
npm run dev:client
```

Preview the production build:

```powershell
npm run preview
```

## C2PA Inspiration

GhostSeal is inspired by the broader direction of content provenance systems such as C2PA and Content Credentials, especially the idea that digital content should carry tamper-evident metadata about its creation and modification history.

GhostSeal is not a replacement for C2PA. It is a lightweight, document-first implementation focused on sealing and verifying files through a compact provenance workflow.

## Security Notes

GhostSeal is designed as an application prototype and local development project. The Jlyn Cipher is used as the project-specific sealing mechanism, and SHA-256 hashing is used for integrity comparison.

Before any production use, the system would need:

- Independent cryptographic review
- Strong issuer identity management
- Signature-backed trust anchors
- Hardened file parsing
- Secure storage and access controls
- Clear compatibility decisions for standard provenance formats

## License

No license has been specified yet.
