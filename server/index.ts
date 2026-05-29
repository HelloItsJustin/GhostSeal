import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync, inflateSync } from "node:zlib";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_PATH = join(ROOT, "data", "ghostseal_registry_node.json");
const BRIDGE_PATH = join(ROOT, "server", "jlyn_bridge.py");
const DIST_DIR = join(ROOT, "dist");
const DEFAULT_PASSWORD = "ghostseal-demo";
const MAX_UPLOAD_BYTES = 48 * 1024 * 1024;
const MAX_EXTRACTED_TEXT_CHARS = 6000;
const MAX_SUMMARY_CHARS = 190;
const SEAL_START = Buffer.from("\n\n--GHOSTSEAL-INVISIBLE-LAYER-V2--\n", "utf8");
const SEAL_END = Buffer.from("\n--END-GHOSTSEAL-LAYER--\n", "utf8");

const VERDICTS = {
  authentic: "Authentic",
  tampered: "Tampered",
  aiDeclared: "AI-Assisted Declared",
  missing: "Provenance Missing",
  unverified: "Origin Unverified"
} as const;

type Verdict = (typeof VERDICTS)[keyof typeof VERDICTS];

type JlynEncryptedData = {
  key: string;
  ciphertext: string;
};

type ProvenanceEvent = {
  action: string;
  timestamp: string;
  actor: string;
  status: string;
  description: string;
};

type DocumentRecord = {
  id: string;
  title: string;
  summary: string;
  creator: string;
  filename: string;
  fileType: string;
  mimeType: string;
  uploadDate: string;
  lastVerifiedDate: string | null;
  verdict: Verdict;
  trustScore: number;
  sealStatus: string;
  hiddenLayerStatus: string;
  aiDisclosure: "declared" | "none";
  hash: string;
  hashPrefix: string;
  size: number;
  jlynCipher: {
    algorithm: string;
    encryptedData: JlynEncryptedData;
    passwordHash: string;
    fingerprint: string;
    hashBinding: string;
  };
  provenanceEvents: ProvenanceEvent[];
  versionHistory: Array<{
    version: string;
    timestamp: string;
    hash: string;
    note: string;
  }>;
};

type PublicDocument = Omit<DocumentRecord, "jlynCipher"> & {
  jlynCipher: {
    algorithm: string;
    fingerprint: string;
    hashBinding: string;
    ciphertextPreview: string;
  };
};

type HistoryItem = {
  id: string;
  timestamp: string;
  action: "verification" | "seal-created" | "export";
  title: string;
  filename: string;
  documentId: string | null;
  verdict: Verdict;
  trustScore: number;
  summary: string;
};

type Settings = {
  cipherMode: string;
  defaultSealBehavior: string;
  trustThreshold: number;
  requireAiDisclosure: boolean;
  preserveVersionHistory: boolean;
  workspaceMode: string;
  verificationStrictness: string;
  sealPasswordHint: string;
};

type AppState = {
  documents: DocumentRecord[];
  history: HistoryItem[];
  settings: Settings;
};

type MultipartFile = {
  filename: string;
  contentType: string;
  data: Buffer;
};

type MultipartResult = {
  fields: Record<string, string>;
  files: Record<string, MultipartFile>;
};

type EmbeddedSealLayer = {
  schema: string;
  documentId: string;
  fingerprint: string;
  hashBinding: string;
  originalHash: string;
  originalSize: number;
  encryptedData: JlynEncryptedData;
  passwordHash: string;
};

type EmbeddedSeal = {
  contentBytes: Buffer;
  layer: EmbeddedSealLayer;
  trailingBytes: Buffer;
};

type VerificationResult = {
  id: string;
  timestamp: string;
  filename: string;
  documentId: string | null;
  detectionMode: "hash" | "claimed-seal" | "embedded-layer";
  verdict: Verdict;
  trustScore: number;
  hash: string;
  hashPrefix: string;
  expectedHash?: string;
  expectedHashPrefix?: string;
  contentHash?: string;
  uploadedHash?: string;
  payloadRecovered: boolean;
  hashMatched: boolean;
  document: PublicDocument | null;
  metadata: Record<string, string | number | null>;
  timeline: ProvenanceEvent[];
};

class GhostSealNodeEngine {
  private state: AppState = this.emptyState();

  async initialize() {
    this.state = await this.load();
    if (this.state.documents.length === 0) {
      await this.seed();
      await this.save();
    }
  }

  registry() {
    return this.state.documents.map((document) => this.publicDocument(document));
  }

  history() {
    return this.state.history;
  }

  settings() {
    return this.state.settings;
  }

  documentDetail(documentId: string) {
    const record = this.findDocument(documentId);
    return record ? this.publicDocument(record) : null;
  }

  async createSeal(input: {
    fileBytes: Buffer;
    filename: string;
    mimeType: string;
    title: string;
    creator: string;
    aiDeclared: boolean;
    password?: string;
  }) {
    const record = await this.buildSealRecord({
      ...input,
      password: input.password || DEFAULT_PASSWORD,
      source: "user"
    });

    this.state.documents.unshift(record);
    this.state.history.unshift({
      id: historyId(),
      timestamp: now(),
      action: "seal-created",
      title: record.title,
      filename: record.filename,
      documentId: record.id,
      verdict: record.verdict,
      trustScore: record.trustScore,
      summary: "Jlyn encrypted provenance payload was bound to the file hash."
    });
    this.trimHistory();
    await this.save();

    return {
      status: "sealed",
      document: this.publicDocument(record),
      sealManifest: this.publicManifest(record),
      sealedFile: this.buildSealedFile(input.fileBytes, record)
    };
  }

  async verifyUpload(input: {
    fileBytes: Buffer;
    filename: string;
    mimeType: string;
    documentId?: string;
    password?: string;
  }): Promise<VerificationResult> {
    const embedded = extractEmbeddedSeal(input.fileBytes);
    const verificationBytes = embedded?.contentBytes || input.fileBytes;
    const contentHash = sha256(verificationBytes);
    const uploadedHash = sha256(input.fileBytes);
    const claimedDocumentId = input.documentId?.trim() || "";
    const embeddedDocumentId = embedded?.layer.documentId || "";
    const detectionMode = claimedDocumentId ? "claimed-seal" : embedded ? "embedded-layer" : "hash";
    let record = claimedDocumentId
      ? this.findDocument(claimedDocumentId)
      : embeddedDocumentId
        ? this.findDocument(embeddedDocumentId)
        : this.findByHash(contentHash);

    if (!record && claimedDocumentId) {
      const result = this.unverifiedClaim(input.filename, contentHash, claimedDocumentId);
      await this.appendHistory(result);
      return result;
    }

    if (!record) {
      const result = this.provenanceMissing(input.filename, input.mimeType, contentHash);
      await this.appendHistory(result);
      return result;
    }

    const layerIssues = embedded ? embeddedLayerIssues(embedded.layer, record) : [];
    const password = input.password || DEFAULT_PASSWORD;
    const encryptedData = record.jlynCipher.encryptedData;
    const passwordHash = record.jlynCipher.passwordHash;
    const passwordCheck = await runJlyn<{ ok: boolean }>("verify_password", {
      password,
      storedHash: passwordHash
    });

    if (!passwordCheck.ok) {
      const result = this.lockedSeal(input.filename, contentHash, record, "Seal passphrase rejected recovery.");
      await this.appendHistory(result);
      return result;
    }

    let payload: Record<string, unknown>;
    try {
      const recovered = await runJlyn<{ plaintext: string }>("decrypt", {
        encryptedData
      });
      payload = JSON.parse(recovered.plaintext) as Record<string, unknown>;
    } catch {
      const result = this.lockedSeal(input.filename, contentHash, record, "Jlyn ciphertext could not be decrypted.");
      await this.appendHistory(result);
      return result;
    }

    const expectedHash = String(payload.fileHash || record.hash);
    const aiDeclared = payload.aiDisclosure === "declared";
    const sealTrailerClean = embedded ? embedded.trailingBytes.length === 0 : true;
    const containerTampered = Boolean(embedded && (!sealTrailerClean || layerIssues.length > 0));
    const hashMatched = expectedHash === contentHash && sealTrailerClean && layerIssues.length === 0;
    const comparisonHash = !hashMatched && expectedHash === contentHash && uploadedHash !== contentHash
      ? uploadedHash
      : contentHash;
    const verdict: Verdict = hashMatched
      ? aiDeclared
        ? VERDICTS.aiDeclared
        : VERDICTS.authentic
      : VERDICTS.tampered;
    const trustScoreValue = trustScore(verdict, aiDeclared);
    const scannedAt = now();
    const verificationEvent = event(
      hashMatched ? "Verified" : "Modified",
      "GhostSeal Trust Engine",
      hashMatched ? "verified" : "failed",
      hashMatched
        ? "Embedded Jlyn payload recovered and the sealed content hash matched."
        : tamperDescription(containerTampered, layerIssues, sealTrailerClean),
      scannedAt
    );
    const finalEvent = event(
      "Final Verdict",
      "Trust Policy",
      hashMatched ? "sealed" : "tampered",
      `Verdict resolved as ${verdict}.`,
      scannedAt
    );

    if (hashMatched) {
      const scannedSummary = summarizeContent(
        extractDocumentText(verificationBytes, record.filename, record.mimeType),
        record.fileType
      );
      if (shouldRefreshRegistrySummary(record, scannedSummary)) {
        record.summary = scannedSummary;
      }
      record.lastVerifiedDate = scannedAt;
      record.verdict = verdict;
      record.trustScore = trustScoreValue;
      await this.save();
    }

    const timeline = [...readEvents(payload.provenanceEvents), verificationEvent, finalEvent];
    const result: VerificationResult = {
      id: scanId(),
      timestamp: scannedAt,
      filename: input.filename,
      documentId: record.id,
      detectionMode,
      verdict,
      trustScore: trustScoreValue,
      hash: comparisonHash,
      hashPrefix: comparisonHash.slice(0, 16),
      expectedHash,
      expectedHashPrefix: expectedHash.slice(0, 16),
      contentHash,
      uploadedHash,
      payloadRecovered: true,
      hashMatched,
      document: this.publicDocument(record),
      metadata: {
        creator: String(payload.creator || record.creator),
        issuer: record.creator,
        timestamp: String(payload.createdAt || record.uploadDate),
        fileIntegrity: hashMatched ? "Intact" : integrityLabel(layerIssues, sealTrailerClean),
        hiddenLayerStatus: embedded ? hiddenLayerLabel(layerIssues, sealTrailerClean) : "Registry Jlyn payload recovered",
        aiAssistance: aiDeclared ? "Declared" : "None declared",
        sealStatus: hashMatched ? "Recovered and validated" : "Recovered but binding failed",
        confidence: trustScoreValue,
        cipherFingerprint: record.jlynCipher.fingerprint,
        hashBinding: record.jlynCipher.hashBinding.slice(0, 24),
        originalHash: expectedHash,
        contentHash,
        uploadedHash,
        trailingBytes: embedded?.trailingBytes.length || 0,
        layerIntegrity: layerIssues.length ? layerIssues.join("; ") : "Matches registry anchor"
      },
      timeline
    };

    await this.appendHistory(result);
    return result;
  }

  async updateSettings(incoming: Partial<Settings>) {
    this.state.settings = {
      ...this.state.settings,
      ...pickSettings(incoming)
    };
    await this.save();
    return this.settings();
  }

  private async buildSealRecord(input: {
    fileBytes: Buffer;
    filename: string;
    mimeType: string;
    title: string;
    summary?: string;
    creator: string;
    aiDeclared: boolean;
    password: string;
    source: "user" | "seed";
  }): Promise<DocumentRecord> {
    const createdAt = now();
    const documentId = `GS-${new Date().getUTCFullYear().toString().slice(2)}${String(new Date().getUTCMonth() + 1).padStart(2, "0")}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const fileHash = sha256(input.fileBytes);
    const title = input.title.trim() || input.filename || "Untitled document";
    const creator = input.creator.trim() || "Unknown creator";
    const filename = input.filename || `${documentId}.bin`;
    const mimeType = input.mimeType || "application/octet-stream";
    const fileType = fileTypeFor(filename, mimeType);
    const aiDisclosure = input.aiDeclared ? "declared" : "none";
    const contentText = extractDocumentText(input.fileBytes, filename, mimeType);
    const summary = summarizeDocument({
      title,
      creator,
      filename,
      fileType,
      aiDisclosure,
      contentText,
      summary: input.summary
    });

    const events = [
      event("Created", creator, "created", "Creator metadata was captured before distribution.", createdAt),
      event(
        "Content Read",
        "GhostSeal Scanner",
        contentText ? "summarized" : "metadata-only",
        contentText
          ? "Readable document text was scanned into a one-line registry summary."
          : "No reliable readable text was found, so the registry summary uses declared metadata.",
        createdAt
      ),
      event(
        "Hashed",
        "GhostSeal Hash Gate",
        "verified",
        `SHA-256 binding minted with prefix ${fileHash.slice(0, 12)}.`,
        createdAt
      ),
      event(
        "Sealed",
        "Jlyn Cipher",
        "sealed",
        "Provenance metadata was encrypted into the invisible authenticity layer.",
        createdAt
      ),
      event(
        "Registry Anchor",
        "GhostSeal Registry",
        "anchored",
        "Document ID and cipher fingerprint were committed to the trust registry.",
        createdAt
      )
    ];

    const payload = {
      schema: "ghostseal.jlyn.provenance.v2",
      documentId,
      title,
      summary,
      creator,
      filename,
      fileType,
      mimeType,
      fileHash,
      aiDisclosure,
      createdAt,
      sealVersion: "JLYN-STAR-1",
      source: input.source,
      provenanceEvents: events
    };

    const encrypted = await runJlyn<{ encryptedData: JlynEncryptedData }>("encrypt", {
      plaintext: JSON.stringify(payload)
    });
    const passwordHash = await runJlyn<{ hash: string }>("hash_password", { password: input.password });
    const fingerprint = sha256(Buffer.from(`${documentId}:${fileHash}:${encrypted.encryptedData.ciphertext}`))
      .slice(0, 18)
      .toUpperCase();
    const hashBinding = sha256(Buffer.from(`${fileHash}:${fingerprint}:${documentId}`));
    const verdict: Verdict = input.aiDeclared ? VERDICTS.aiDeclared : VERDICTS.authentic;

    return {
      id: documentId,
      title,
      summary,
      creator,
      filename,
      fileType,
      mimeType,
      uploadDate: createdAt,
      lastVerifiedDate: null,
      verdict,
      trustScore: trustScore(verdict, input.aiDeclared),
      sealStatus: "Jlyn Cipher Active",
      hiddenLayerStatus: "Encrypted provenance layer present",
      aiDisclosure,
      hash: fileHash,
      hashPrefix: fileHash.slice(0, 16),
      size: input.fileBytes.length,
      jlynCipher: {
        algorithm: "Jlyn Star Cipher",
        encryptedData: encrypted.encryptedData,
        passwordHash: passwordHash.hash,
        fingerprint,
        hashBinding
      },
      provenanceEvents: events,
      versionHistory: [
        {
          version: "1.0",
          timestamp: createdAt,
          hash: fileHash,
          note: "Creation-time seal minted by GhostSeal."
        }
      ]
    };
  }

  private async seed() {
    const samples = [
      {
        title: "Executive Provenance Charter",
        summary: "A sealed charter describing the provenance policy and trust anchor for executive review.",
        creator: "Jlyn Labs",
        filename: "executive-provenance-charter.pdf",
        mimeType: "application/pdf",
        body: "GhostSeal seeded charter. Integrity anchor alpha.",
        aiDeclared: false
      },
      {
        title: "Synthetic Media Disclosure Memo",
        summary: "A disclosure memo that declares AI-assisted drafting and preserves that declaration in the seal.",
        creator: "Jlyn Council",
        filename: "synthetic-media-disclosure.docx",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        body: "AI assisted disclosure memo. Model-assisted drafting declared.",
        aiDeclared: true
      },
      {
        title: "Vault Transfer Receipt",
        summary: "A registry sample for a sealed image-style vault receipt with an intact provenance trail.",
        creator: "Nexus Trust Desk",
        filename: "vault-transfer-receipt.png",
        mimeType: "image/png",
        body: "PNG receipt placeholder for trusted vault transfer.",
        aiDeclared: false
      }
    ];

    for (const sample of samples) {
      const record = await this.buildSealRecord({
        fileBytes: Buffer.from(sample.body),
        filename: sample.filename,
        mimeType: sample.mimeType,
        title: sample.title,
        summary: sample.summary,
        creator: sample.creator,
        aiDeclared: sample.aiDeclared,
        password: DEFAULT_PASSWORD,
        source: "seed"
      });
      record.lastVerifiedDate = now();
      record.provenanceEvents.push(
        event(
          "Verified",
          "GhostSeal Trust Engine",
          "verified",
          "Seed registry integrity verified against the encrypted Jlyn payload."
        )
      );
      this.state.documents.push(record);
    }

    this.state.history = [
      {
        id: historyId(),
        timestamp: now(),
        action: "verification",
        title: "Unsealed Market Brief",
        filename: "market-brief-unknown.pdf",
        documentId: null,
        verdict: VERDICTS.missing,
        trustScore: trustScore(VERDICTS.missing),
        summary: "No Jlyn provenance seal was found for the submitted hash."
      },
      {
        id: historyId(),
        timestamp: now(),
        action: "verification",
        title: "Claimed Court Exhibit",
        filename: "court-exhibit-edited.pdf",
        documentId: this.state.documents[0]?.id || null,
        verdict: VERDICTS.tampered,
        trustScore: trustScore(VERDICTS.tampered),
        summary: "Claimed seal decrypted successfully, but the uploaded hash diverged."
      }
    ];
  }

  private provenanceMissing(filename: string, mimeType: string, actualHash: string): VerificationResult {
    const timestamp = now();
    const score = trustScore(VERDICTS.missing);
    return {
      id: scanId(),
      timestamp,
      filename,
      documentId: null,
      detectionMode: "hash",
      verdict: VERDICTS.missing,
      trustScore: score,
      hash: actualHash,
      hashPrefix: actualHash.slice(0, 16),
      payloadRecovered: false,
      hashMatched: false,
      document: null,
      metadata: {
        creator: "Unknown",
        issuer: "No registry anchor",
        timestamp: null,
        fileIntegrity: "Unbound",
        hiddenLayerStatus: "No Jlyn seal detected",
        aiAssistance: "Unknown",
        sealStatus: "Missing",
        confidence: score,
        cipherFingerprint: "None",
        fileType: fileTypeFor(filename, mimeType)
      },
      timeline: [
        event("Uploaded", "Session", "created", "File was received by the verification intake.", timestamp),
        event(
          "Provenance Scan",
          "GhostSeal Trust Engine",
          "failed",
          "No encrypted Jlyn provenance layer matched the submitted hash.",
          timestamp
        ),
        event(
          "Final Verdict",
          "Trust Policy",
          "missing",
          "File cannot be treated as authentic without a recoverable seal.",
          timestamp
        )
      ]
    };
  }

  private unverifiedClaim(filename: string, actualHash: string, documentId: string): VerificationResult {
    const timestamp = now();
    const score = trustScore(VERDICTS.unverified);
    return {
      id: scanId(),
      timestamp,
      filename,
      documentId,
      detectionMode: "claimed-seal",
      verdict: VERDICTS.unverified,
      trustScore: score,
      hash: actualHash,
      hashPrefix: actualHash.slice(0, 16),
      payloadRecovered: false,
      hashMatched: false,
      document: null,
      metadata: {
        creator: "Unknown",
        issuer: "Unknown seal claim",
        timestamp: null,
        fileIntegrity: "Not validated",
        hiddenLayerStatus: "Claimed Jlyn seal was not found",
        aiAssistance: "Unknown",
        sealStatus: "Unverified",
        confidence: score,
        cipherFingerprint: "Unknown"
      },
      timeline: [
        event("Uploaded", "Session", "created", "File was received by verification intake.", timestamp),
        event(
          "Seal Lookup",
          "GhostSeal Registry",
          "failed",
          `Claimed document ID ${documentId} has no registry anchor.`,
          timestamp
        ),
        event("Final Verdict", "Trust Policy", "unverified", "Origin could not be verified.", timestamp)
      ]
    };
  }

  private lockedSeal(filename: string, actualHash: string, record: DocumentRecord, reason: string): VerificationResult {
    const timestamp = now();
    const score = trustScore(VERDICTS.unverified);
    return {
      id: scanId(),
      timestamp,
      filename,
      documentId: record.id,
      detectionMode: "claimed-seal",
      verdict: VERDICTS.unverified,
      trustScore: score,
      hash: actualHash,
      hashPrefix: actualHash.slice(0, 16),
      payloadRecovered: false,
      hashMatched: false,
      document: this.publicDocument(record),
      metadata: {
        creator: record.creator,
        issuer: record.creator,
        timestamp: record.uploadDate,
        fileIntegrity: "Not validated",
        hiddenLayerStatus: reason,
        aiAssistance: "Locked",
        sealStatus: "Origin unverified",
        confidence: score,
        cipherFingerprint: record.jlynCipher.fingerprint
      },
      timeline: [
        event("Uploaded", "Session", "created", "File was received by verification intake.", timestamp),
        event("Seal Lookup", "GhostSeal Registry", "anchored", "Claimed registry anchor was found.", timestamp),
        event("Jlyn Recovery", "Jlyn Cipher", "failed", reason, timestamp),
        event("Final Verdict", "Trust Policy", "unverified", "Origin could not be verified.", timestamp)
      ]
    };
  }

  private async appendHistory(result: VerificationResult) {
    this.state.history.unshift({
      id: historyId(),
      timestamp: result.timestamp,
      action: "verification",
      title: result.document?.title || result.filename,
      filename: result.filename,
      documentId: result.documentId,
      verdict: result.verdict,
      trustScore: result.trustScore,
      summary: String(result.metadata.hiddenLayerStatus || "Verification completed.")
    });
    this.trimHistory();
    await this.save();
  }

  private trimHistory() {
    this.state.history = this.state.history.slice(0, 90);
  }

  private findDocument(documentId: string) {
    return this.state.documents.find((document) => document.id === documentId) || null;
  }

  private findByHash(fileHash: string) {
    return this.state.documents.find((document) => document.hash === fileHash) || null;
  }

  private publicDocument(record: DocumentRecord): PublicDocument {
    const summary = record.summary || summarizeDocument(record);
    return {
      ...record,
      summary,
      jlynCipher: {
        algorithm: record.jlynCipher.algorithm,
        fingerprint: record.jlynCipher.fingerprint,
        hashBinding: record.jlynCipher.hashBinding,
        ciphertextPreview: Buffer.from(record.jlynCipher.encryptedData.ciphertext, "utf8")
          .toString("base64url")
          .slice(0, 96)
      }
    };
  }

  private buildSealedFile(fileBytes: Buffer, record: DocumentRecord) {
    const layer = {
      schema: "ghostseal.embedded.layer.v2",
      documentId: record.id,
      fingerprint: record.jlynCipher.fingerprint,
      hashBinding: record.jlynCipher.hashBinding,
      originalHash: record.hash,
      originalSize: fileBytes.length,
      encryptedData: record.jlynCipher.encryptedData,
      passwordHash: record.jlynCipher.passwordHash
    };
    const encodedLayer = Buffer.from(JSON.stringify(layer), "utf8").toString("base64url");
    const sealedBytes = Buffer.concat([fileBytes, SEAL_START, Buffer.from(encodedLayer, "utf8"), SEAL_END]);
    return {
      filename: sealedFilename(record.filename),
      mimeType: record.mimeType || "application/octet-stream",
      size: sealedBytes.length,
      base64: sealedBytes.toString("base64")
    };
  }

  private publicManifest(record: DocumentRecord) {
    return {
      schema: "ghostseal.public.seal-manifest.v2",
      documentId: record.id,
      title: record.title,
      creator: record.creator,
      fileHash: record.hash,
      aiDisclosure: record.aiDisclosure,
      sealStatus: record.sealStatus,
      jlynCipher: this.publicDocument(record).jlynCipher,
      createdAt: record.uploadDate,
      provenanceEvents: record.provenanceEvents
    };
  }

  private async load(): Promise<AppState> {
    try {
      const raw = await readFile(DATA_PATH, "utf8");
      return {
        ...this.emptyState(),
        ...(JSON.parse(raw) as Partial<AppState>)
      };
    } catch {
      return this.emptyState();
    }
  }

  private async save() {
    await mkdir(join(ROOT, "data"), { recursive: true });
    await writeFile(DATA_PATH, JSON.stringify(this.state, null, 2), "utf8");
  }

  private emptyState(): AppState {
    return {
      documents: [],
      history: [],
      settings: {
        cipherMode: "Jlyn Star v1",
        defaultSealBehavior: "Seal at creation",
        trustThreshold: 82,
        requireAiDisclosure: true,
        preserveVersionHistory: true,
        workspaceMode: "Clean command",
        verificationStrictness: "Balanced",
        sealPasswordHint: DEFAULT_PASSWORD
      }
    };
  }
}

const engine = new GhostSealNodeEngine();
await engine.initialize();

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    setCommonHeaders(response);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      sendJson(response, { status: "online", runtime: "node-typescript", cipher: "Jlyn Star Cipher" });
      return;
    }

    if (url.pathname === "/api/registry" && request.method === "GET") {
      sendJson(response, { documents: engine.registry() });
      return;
    }

    if (url.pathname === "/api/history" && request.method === "GET") {
      sendJson(response, { history: engine.history() });
      return;
    }

    if (url.pathname === "/api/settings" && request.method === "GET") {
      sendJson(response, { settings: engine.settings() });
      return;
    }

    if (url.pathname === "/api/document" && request.method === "GET") {
      const document = engine.documentDetail(url.searchParams.get("id") || "");
      if (!document) {
        sendJson(response, { error: "Document not found" }, 404);
        return;
      }
      sendJson(response, { document });
      return;
    }

    if (url.pathname === "/api/seal" && request.method === "POST") {
      const multipart = await parseMultipartRequest(request);
      const upload = multipart.files.file;
      if (!upload || upload.data.length === 0) {
        sendJson(response, { error: "A file is required to create a GhostSeal record" }, 400);
        return;
      }

      const result = await engine.createSeal({
        fileBytes: upload.data,
        filename: upload.filename,
        mimeType: upload.contentType,
        title: multipart.fields.title || "",
        creator: multipart.fields.creator || "",
        aiDeclared: parseBool(multipart.fields.aiDisclosure),
        password: multipart.fields.password || DEFAULT_PASSWORD
      });
      sendJson(response, result, 201);
      return;
    }

    if (url.pathname === "/api/verify" && request.method === "POST") {
      const multipart = await parseMultipartRequest(request);
      const upload = multipart.files.file;
      if (!upload || upload.data.length === 0) {
        sendJson(response, { error: "A file is required for verification" }, 400);
        return;
      }

      const result = await engine.verifyUpload({
        fileBytes: upload.data,
        filename: upload.filename,
        mimeType: upload.contentType,
        documentId: multipart.fields.documentId || "",
        password: multipart.fields.password || DEFAULT_PASSWORD
      });
      sendJson(response, result);
      return;
    }

    if (url.pathname === "/api/settings" && request.method === "POST") {
      const raw = await readBody(request);
      const incoming = JSON.parse(raw.toString("utf8") || "{}") as Partial<Settings>;
      const settings = await engine.updateSettings(incoming);
      sendJson(response, { settings });
      return;
    }

    if (process.env.GHOSTSEAL_SERVE_DIST === "1" && request.method === "GET") {
      serveDist(url.pathname, response);
      return;
    }

    sendJson(response, { error: "Endpoint not found" }, 404);
  } catch (error) {
    sendJson(response, { error: error instanceof Error ? error.message : "GhostSeal server fault" }, 500);
  }
});

const port = Number(process.env.API_PORT || 8787);
server.listen(port, "127.0.0.1", () => {
  console.log(`GhostSeal Node API online at http://127.0.0.1:${port}`);
  console.log("Jlyn Cipher bridge active through JlynStarAlgo.py");
});

function runJlyn<T>(action: string, payload: unknown): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    const pythonCommand = process.env.PYTHON || "python";
    const child = spawn(pythonCommand, [BRIDGE_PATH, action], { cwd: ROOT });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Jlyn bridge exited with code ${code}`));
        return;
      }
      try {
        resolvePromise(JSON.parse(stdout) as T);
      } catch {
        reject(new Error("Jlyn bridge returned invalid JSON"));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

async function parseMultipartRequest(request: IncomingMessage): Promise<MultipartResult> {
  const contentType = request.headers["content-type"] || "";
  const match = String(contentType).match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!match) {
    throw new Error("Missing multipart boundary");
  }

  const body = await readBody(request);
  if (body.length > MAX_UPLOAD_BYTES) {
    throw new Error("Upload exceeds GhostSeal demo limit");
  }

  const boundary = Buffer.from(`--${match[1] || match[2]}`);
  const parts = splitBuffer(body, boundary);
  const result: MultipartResult = { fields: {}, files: {} };

  for (const rawPart of parts) {
    const part = cleanPart(rawPart);
    if (part.length === 0) continue;

    const separator = Buffer.from("\r\n\r\n");
    const splitIndex = part.indexOf(separator);
    if (splitIndex === -1) continue;

    const headerText = part.subarray(0, splitIndex).toString("latin1");
    const data = part.subarray(splitIndex + separator.length);
    const headers = parseHeaders(headerText);
    const disposition = headers["content-disposition"] || "";
    const name = disposition.match(/name="([^"]+)"/)?.[1];
    const filename = disposition.match(/filename="([^"]*)"/)?.[1];
    if (!name) continue;

    if (filename !== undefined) {
      result.files[name] = {
        filename: filename || "upload.bin",
        contentType: headers["content-type"] || "application/octet-stream",
        data
      };
    } else {
      result.fields[name] = data.toString("utf8");
    }
  }

  return result;
}

function splitBuffer(buffer: Buffer, delimiter: Buffer) {
  const parts: Buffer[] = [];
  let start = 0;
  let index = buffer.indexOf(delimiter, start);
  while (index !== -1) {
    parts.push(buffer.subarray(start, index));
    start = index + delimiter.length;
    index = buffer.indexOf(delimiter, start);
  }
  parts.push(buffer.subarray(start));
  return parts;
}

function cleanPart(part: Buffer) {
  let start = 0;
  let end = part.length;
  if (part.subarray(start, start + 2).toString("latin1") === "\r\n") start += 2;
  if (part.subarray(end - 2, end).toString("latin1") === "--") end -= 2;
  if (part.subarray(end - 2, end).toString("latin1") === "\r\n") end -= 2;
  return part.subarray(start, end);
}

function parseHeaders(headerText: string) {
  return headerText.split("\r\n").reduce<Record<string, string>>((headers, line) => {
    const [name, ...rest] = line.split(":");
    if (name && rest.length) {
      headers[name.toLowerCase()] = rest.join(":").trim();
    }
    return headers;
  }, {});
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) {
        reject(new Error("Request body exceeds GhostSeal demo limit"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolvePromise(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function sendJson(response: ServerResponse, payload: unknown, status = 200) {
  const data = Buffer.from(JSON.stringify(payload, null, 2));
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": data.length
  });
  response.end(data);
}

function setCommonHeaders(response: ServerResponse) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  response.setHeader("Cache-Control", "no-store");
}

function serveDist(pathname: string, response: ServerResponse) {
  const target = pathname === "/" ? join(DIST_DIR, "index.html") : join(DIST_DIR, pathname);
  const resolved = resolve(target);
  const fallback = join(DIST_DIR, "index.html");
  const file = resolved.startsWith(DIST_DIR) && existsSync(resolved) ? resolved : fallback;

  if (!existsSync(file)) {
    sendJson(response, { error: "GhostSeal dist not built" }, 404);
    return;
  }

  const stream = createReadStream(file);
  response.writeHead(200, { "Content-Type": contentTypeFor(file) });
  stream.pipe(response);
}

function contentTypeFor(pathname: string) {
  const extension = extname(pathname);
  const map: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  return map[extension] || "application/octet-stream";
}

function sha256(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex");
}

function now() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function event(action: string, actor: string, status: string, description: string, timestamp = now()): ProvenanceEvent {
  return { action, timestamp, actor, status, description };
}

function trustScore(verdict: Verdict, aiDeclared = false) {
  if (verdict === VERDICTS.authentic) return 97;
  if (verdict === VERDICTS.aiDeclared) return aiDeclared ? 88 : 82;
  if (verdict === VERDICTS.tampered) return 18;
  if (verdict === VERDICTS.unverified) return 36;
  return 9;
}

function fileTypeFor(filename: string, mimeType = "") {
  const lower = `${filename} ${mimeType}`.toLowerCase();
  const lowerFilename = filename.toLowerCase();
  if (lower.includes("pdf") || lowerFilename.endsWith(".pdf")) return "PDF";
  if (mimeType.startsWith("image/")) return "Image";
  if (lower.includes("word") || lowerFilename.endsWith(".doc") || lowerFilename.endsWith(".docx")) return "Document";
  if (lower.includes("json")) return "Manifest";
  if (lower.includes("text") || lowerFilename.endsWith(".md") || lowerFilename.endsWith(".txt")) return "Text";
  return "File";
}

function summarizeDocument(input: {
  title: string;
  creator: string;
  filename: string;
  fileType: string;
  aiDisclosure: "declared" | "none";
  contentText?: string;
  summary?: string;
}) {
  if (input.summary?.trim()) return truncateOneLine(input.summary.trim());
  const contentSummary = summarizeContent(input.contentText || "", input.fileType);
  if (contentSummary) return contentSummary;
  const aiNote = input.aiDisclosure === "declared" ? "AI assistance is declared" : "no AI assistance is declared";
  return `${input.fileType} from ${input.creator} named ${input.filename}; ${aiNote} and the file is bound to a Jlyn provenance seal.`;
}

function shouldRefreshRegistrySummary(record: DocumentRecord, scannedSummary: string) {
  if (!scannedSummary) return false;
  const genericSummary = summarizeDocument({
    title: record.title,
    creator: record.creator,
    filename: record.filename,
    fileType: record.fileType,
    aiDisclosure: record.aiDisclosure
  });
  return !record.summary?.trim() || record.summary.trim() === genericSummary;
}

function extractDocumentText(fileBytes: Buffer, filename: string, mimeType = "") {
  const lower = `${filename} ${mimeType}`.toLowerCase();
  const lowerFilename = filename.toLowerCase();
  try {
    if (lower.includes("wordprocessingml") || lowerFilename.endsWith(".docx")) {
      return cleanExtractedText(extractDocxText(fileBytes));
    }

    if (lower.includes("pdf") || lowerFilename.endsWith(".pdf")) {
      return cleanExtractedText(extractPdfText(fileBytes));
    }

    if (isTextLike(filename, mimeType) || looksTextual(fileBytes)) {
      return cleanExtractedText(decodeBufferText(fileBytes));
    }

    return cleanExtractedText(extractReadableAscii(fileBytes));
  } catch {
    return "";
  }
}

function summarizeContent(text: string, fileType: string) {
  const clean = redactRegistryText(cleanExtractedText(text));
  if (!hasUsefulText(clean)) return "";

  const sentences = splitSummarySentences(clean);
  const candidate =
    sentences.find((sentence) => hasUsefulText(sentence) && sentence.split(/\s+/).length <= 34) ||
    clean.split(/\s+/).slice(0, 28).join(" ");
  if (!hasUsefulText(candidate)) return "";

  return truncateOneLine(`${fileType} scan: ${candidate.replace(/\s+([,.!?;:])/g, "$1")}`);
}

function splitSummarySentences(text: string) {
  const matches = text.match(/[^.!?]+[.!?]?/g) || [];
  return matches.map((item) => item.trim()).filter(Boolean);
}

function hasUsefulText(value: string) {
  const letters = (value.match(/[A-Za-z]/g) || []).length;
  const words = value.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length;
  return letters >= 14 && words >= 4;
}

function truncateOneLine(value: string, maxLength = MAX_SUMMARY_CHARS) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  const clipped = clean.slice(0, maxLength - 3);
  const breakAt = clipped.lastIndexOf(" ");
  return `${clipped.slice(0, breakAt > 90 ? breakAt : clipped.length).trim()}...`;
}

function redactRegistryText(value: string) {
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/\bhttps?:\/\/\S+/gi, "[url]")
    .replace(/\b(?:\d[\s-]?){6,}\b/g, "[number]");
}

function cleanExtractedText(value: string) {
  return value
    .replace(/\u0000/g, " ")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

function decodeBufferText(fileBytes: Buffer) {
  if (fileBytes.length >= 2 && fileBytes[0] === 0xff && fileBytes[1] === 0xfe) {
    return fileBytes.toString("utf16le");
  }
  if (fileBytes.length >= 2 && fileBytes[0] === 0xfe && fileBytes[1] === 0xff) {
    return decodeUtf16Be(fileBytes.subarray(2));
  }
  return fileBytes.toString("utf8");
}

function decodeUtf16Be(bytes: Buffer) {
  let output = "";
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    output += String.fromCharCode(bytes.readUInt16BE(index));
  }
  return output;
}

function isTextLike(filename: string, mimeType = "") {
  const lower = `${filename} ${mimeType}`.toLowerCase();
  const lowerFilename = filename.toLowerCase();
  return (
    mimeType.startsWith("text/") ||
    lower.includes("json") ||
    lower.includes("xml") ||
    lowerFilename.endsWith(".txt") ||
    lowerFilename.endsWith(".md") ||
    lowerFilename.endsWith(".csv") ||
    lowerFilename.endsWith(".rtf")
  );
}

function looksTextual(fileBytes: Buffer) {
  if (fileBytes.length === 0) return false;
  const sample = fileBytes.subarray(0, Math.min(fileBytes.length, 2048));
  let printable = 0;
  let control = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte <= 126) || byte >= 160) printable += 1;
    else control += 1;
  }
  return printable / sample.length > 0.86 && control / sample.length < 0.04;
}

function extractDocxText(fileBytes: Buffer) {
  const entries = readZipEntries(fileBytes, (name) => {
    return name === "word/document.xml" || /^word\/(header|footer)\d*\.xml$/i.test(name);
  });
  const xml = entries.map((entry) => entry.data.toString("utf8")).join(" ");
  return xmlToText(xml);
}

function readZipEntries(fileBytes: Buffer, include: (name: string) => boolean) {
  const entries: Array<{ name: string; data: Buffer }> = [];
  const eocd = findEndOfCentralDirectory(fileBytes);
  if (eocd === -1 || eocd + 22 > fileBytes.length) return entries;

  const entryCount = fileBytes.readUInt16LE(eocd + 10);
  let offset = fileBytes.readUInt32LE(eocd + 16);
  for (let index = 0; index < entryCount && offset + 46 <= fileBytes.length; index += 1) {
    if (fileBytes.readUInt32LE(offset) !== 0x02014b50) break;

    const method = fileBytes.readUInt16LE(offset + 10);
    const compressedSize = fileBytes.readUInt32LE(offset + 20);
    const filenameLength = fileBytes.readUInt16LE(offset + 28);
    const extraLength = fileBytes.readUInt16LE(offset + 30);
    const commentLength = fileBytes.readUInt16LE(offset + 32);
    const localOffset = fileBytes.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const name = fileBytes.subarray(nameStart, nameStart + filenameLength).toString("utf8");

    if (include(name)) {
      const data = readZipEntryData(fileBytes, localOffset, compressedSize, method);
      if (data.length) entries.push({ name, data });
    }

    offset = nameStart + filenameLength + extraLength + commentLength;
  }

  return entries;
}

function findEndOfCentralDirectory(fileBytes: Buffer) {
  const signature = 0x06054b50;
  const minOffset = Math.max(0, fileBytes.length - 0xffff - 22);
  for (let offset = fileBytes.length - 22; offset >= minOffset; offset -= 1) {
    if (fileBytes.readUInt32LE(offset) === signature) return offset;
  }
  return -1;
}

function readZipEntryData(fileBytes: Buffer, localOffset: number, compressedSize: number, method: number) {
  if (localOffset < 0 || localOffset + 30 > fileBytes.length || fileBytes.readUInt32LE(localOffset) !== 0x04034b50) {
    return Buffer.alloc(0);
  }

  const filenameLength = fileBytes.readUInt16LE(localOffset + 26);
  const extraLength = fileBytes.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + 30 + filenameLength + extraLength;
  const dataEnd = dataStart + compressedSize;
  if (dataStart < 0 || dataEnd > fileBytes.length) return Buffer.alloc(0);

  const compressed = fileBytes.subarray(dataStart, dataEnd);
  try {
    if (method === 0) return compressed;
    if (method === 8) return inflateRawSync(compressed);
  } catch {
    return Buffer.alloc(0);
  }
  return Buffer.alloc(0);
}

function xmlToText(xml: string) {
  return decodeXmlEntities(
    xml
      .replace(/<\/w:p>/gi, ". ")
      .replace(/<w:tab\s*\/>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );
}

function decodeXmlEntities(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function extractPdfText(fileBytes: Buffer) {
  const latin = fileBytes.toString("latin1");
  const chunks = [latin];
  const streamPattern = /<<(?:.|\n|\r){0,1200}?>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamPattern.exec(latin))) {
    const dictionary = match[0].slice(0, Math.max(0, match[0].indexOf("stream")));
    if (!/\/FlateDecode\b/.test(dictionary)) continue;

    const streamBytes = Buffer.from(match[1], "latin1");
    const inflated = inflatePdfStream(streamBytes);
    if (inflated.length) chunks.push(inflated.toString("latin1"));
  }

  const text = chunks.flatMap(extractPdfStrings).join(" ");
  return text || extractReadableAscii(fileBytes);
}

function inflatePdfStream(streamBytes: Buffer) {
  try {
    return inflateSync(streamBytes);
  } catch {
    try {
      return inflateRawSync(streamBytes);
    } catch {
      return Buffer.alloc(0);
    }
  }
}

function extractPdfStrings(value: string) {
  const fragments: string[] = [];
  const blocks = value.match(/BT[\s\S]*?ET/g) || [value];

  for (const block of blocks) {
    fragments.push(...extractPdfLiteralStrings(block), ...extractPdfHexStrings(block));
  }

  return fragments.map((fragment) => cleanExtractedText(fragment)).filter(hasUsefulText);
}

function extractPdfLiteralStrings(value: string) {
  const fragments: string[] = [];
  let index = 0;

  while (index < value.length) {
    if (value[index] !== "(") {
      index += 1;
      continue;
    }

    let depth = 1;
    let cursor = index + 1;
    let raw = "";
    while (cursor < value.length && depth > 0) {
      const char = value[cursor];
      if (char === "\\") {
        raw += char + (value[cursor + 1] || "");
        cursor += 2;
        continue;
      }
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      if (depth > 0) raw += char;
      cursor += 1;
    }

    fragments.push(decodePdfLiteral(raw));
    index = cursor;
  }

  return fragments;
}

function decodePdfLiteral(value: string) {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char !== "\\") {
      output += char;
      continue;
    }

    const next = value[index + 1] || "";
    if (next === "n") output += "\n";
    else if (next === "r") output += "\r";
    else if (next === "t") output += "\t";
    else if (next === "b") output += "\b";
    else if (next === "f") output += "\f";
    else if (next === "(" || next === ")" || next === "\\") output += next;
    else if (/[0-7]/.test(next)) {
      const octal = value.slice(index + 1).match(/^[0-7]{1,3}/)?.[0] || next;
      output += String.fromCharCode(Number.parseInt(octal, 8));
      index += octal.length - 1;
    } else if (next === "\r" || next === "\n") {
      if (next === "\r" && value[index + 2] === "\n") index += 1;
    } else {
      output += next;
    }
    index += 1;
  }
  return output;
}

function extractPdfHexStrings(value: string) {
  const fragments: string[] = [];
  const pattern = /<([0-9a-f\s]{8,})>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value))) {
    const hex = match[1].replace(/\s+/g, "");
    if (hex.length % 2 !== 0) continue;
    const bytes = Buffer.from(hex, "hex");
    fragments.push(decodeBufferText(bytes));
  }
  return fragments;
}

function extractReadableAscii(fileBytes: Buffer) {
  const matches = fileBytes
    .toString("latin1")
    .match(/[A-Za-z0-9][A-Za-z0-9\s.,;:'"()/$%#@&+\-]{16,}/g);
  return matches?.join(" ") || "";
}

function sealedFilename(filename: string) {
  const clean = filename.trim() || "ghostseal-document.bin";
  const dotIndex = clean.lastIndexOf(".");
  if (dotIndex <= 0) return `${clean}-ghostsealed`;
  return `${clean.slice(0, dotIndex)}-ghostsealed${clean.slice(dotIndex)}`;
}

function extractEmbeddedSeal(fileBytes: Buffer): EmbeddedSeal | null {
  const start = fileBytes.indexOf(SEAL_START);
  if (start === -1) return null;

  const layerStart = start + SEAL_START.length;
  const end = fileBytes.indexOf(SEAL_END, layerStart);
  if (end === -1) return null;

  try {
    const encodedLayer = fileBytes.subarray(layerStart, end).toString("utf8").trim();
    const layer = JSON.parse(Buffer.from(encodedLayer, "base64url").toString("utf8")) as EmbeddedSealLayer;
    if (!layer.documentId || !layer.encryptedData || !layer.passwordHash) return null;

    return {
      contentBytes: fileBytes.subarray(0, start),
      layer,
      trailingBytes: fileBytes.subarray(end + SEAL_END.length)
    };
  } catch {
    return null;
  }
}

function embeddedLayerIssues(layer: EmbeddedSealLayer, record: DocumentRecord) {
  const issues: string[] = [];
  if (layer.documentId !== record.id) issues.push("document ID mismatch");
  if (layer.fingerprint !== record.jlynCipher.fingerprint) issues.push("cipher fingerprint mismatch");
  if (layer.hashBinding !== record.jlynCipher.hashBinding) issues.push("hash binding mismatch");
  if (layer.originalHash !== record.hash) issues.push("original hash mismatch");
  if (layer.originalSize !== record.size) issues.push("original size mismatch");
  if (layer.passwordHash !== record.jlynCipher.passwordHash) issues.push("seal password hash mismatch");
  if (layer.encryptedData?.key !== record.jlynCipher.encryptedData.key) issues.push("cipher key mismatch");
  if (layer.encryptedData?.ciphertext !== record.jlynCipher.encryptedData.ciphertext) {
    issues.push("ciphertext mismatch");
  }
  return issues;
}

function integrityLabel(layerIssues: string[], sealTrailerClean: boolean) {
  if (layerIssues.length) return "Embedded layer differs from registry anchor";
  if (!sealTrailerClean) return "Unexpected bytes after sealed layer";
  return "Hash divergence detected";
}

function hiddenLayerLabel(layerIssues: string[], sealTrailerClean: boolean) {
  if (layerIssues.length) return `Embedded Jlyn layer recovered, but ${layerIssues[0]}`;
  if (!sealTrailerClean) return "Embedded Jlyn layer recovered with unexpected trailing bytes";
  return "Embedded Jlyn layer recovered";
}

function tamperDescription(containerTampered: boolean, layerIssues: string[], sealTrailerClean: boolean) {
  if (layerIssues.length) {
    return "Jlyn payload recovered, but the embedded cipher layer no longer matches the registry anchor.";
  }
  if (containerTampered || !sealTrailerClean) {
    return "Jlyn payload recovered, but extra bytes changed the submitted sealed file hash.";
  }
  return "Jlyn payload recovered, but the submitted file content no longer matches the sealed hash.";
}

function parseBool(value = "") {
  return ["1", "true", "yes", "on", "declared"].includes(value.toLowerCase());
}

function scanId() {
  return `scan-${randomBytes(5).toString("hex")}`;
}

function historyId() {
  return `hist-${randomBytes(5).toString("hex")}`;
}

function readEvents(value: unknown): ProvenanceEvent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ProvenanceEvent => {
    return Boolean(item && typeof item === "object" && "action" in item && "timestamp" in item);
  });
}

function pickSettings(incoming: Partial<Settings>): Partial<Settings> {
  const allowed: Array<keyof Settings> = [
    "cipherMode",
    "defaultSealBehavior",
    "trustThreshold",
    "requireAiDisclosure",
    "preserveVersionHistory",
    "workspaceMode",
    "verificationStrictness"
  ];
  return allowed.reduce<Partial<Settings>>((picked, key) => {
    if (incoming[key] !== undefined) {
      picked[key] = incoming[key] as never;
    }
    return picked;
  }, {});
}
