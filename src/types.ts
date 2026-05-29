export type Verdict =
  | "Authentic"
  | "Tampered"
  | "AI-Assisted Declared"
  | "Provenance Missing"
  | "Origin Unverified";

export type ProvenanceEvent = {
  action: string;
  timestamp: string;
  actor: string;
  status: string;
  description: string;
};

export type PublicDocument = {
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
    fingerprint: string;
    hashBinding: string;
    ciphertextPreview: string;
  };
  provenanceEvents: ProvenanceEvent[];
  versionHistory: Array<{
    version: string;
    timestamp: string;
    hash: string;
    note: string;
  }>;
};

export type HistoryItem = {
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

export type Settings = {
  cipherMode: string;
  defaultSealBehavior: string;
  trustThreshold: number;
  requireAiDisclosure: boolean;
  preserveVersionHistory: boolean;
  workspaceMode: string;
  verificationStrictness: string;
  sealPasswordHint: string;
};

export type VerificationResult = {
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

export type SealResponse = {
  status: "sealed";
  document: PublicDocument;
  sealManifest: Record<string, unknown>;
  sealedFile: {
    filename: string;
    mimeType: string;
    size: number;
    base64: string;
  };
};
