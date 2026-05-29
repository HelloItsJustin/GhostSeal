import {
  Activity,
  Archive,
  BadgeCheck,
  CheckCircle2,
  ChevronRight,
  Command,
  Download,
  FileCheck2,
  Fingerprint,
  Gauge,
  History,
  KeyRound,
  LockKeyhole,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Terminal,
  UploadCloud,
  XCircle
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { createSeal, loadBootstrap, saveSettings, verifyDocument } from "./api";
import type { HistoryItem, PublicDocument, SealResponse, Settings, Verdict, VerificationResult } from "./types";

type Route = "command" | "verify" | "seal" | "registry" | "history" | "settings" | "result" | "detail";
type ToastTone = "good" | "bad" | "neutral";
type ToastState = { message: string; tone?: ToastTone } | null;
type OperationMode = "scan" | "seal";

const defaultSettings: Settings = {
  cipherMode: "Jlyn Star v1",
  defaultSealBehavior: "Seal at creation",
  trustThreshold: 82,
  requireAiDisclosure: true,
  preserveVersionHistory: true,
  workspaceMode: "Clean command",
  verificationStrictness: "Balanced",
  sealPasswordHint: "ghostseal-demo"
};

const navItems: Array<{ route: Route; label: string; icon: typeof Command }> = [
  { route: "command", label: "Command", icon: Command },
  { route: "verify", label: "Verify", icon: FileCheck2 },
  { route: "seal", label: "Seal", icon: Fingerprint },
  { route: "registry", label: "Registry", icon: Archive },
  { route: "history", label: "History", icon: History },
  { route: "settings", label: "Cipher", icon: SettingsIcon }
];

const bootLines = [
  "ghostseal@demo: initializing trust kernel",
  "mounting provenance registry",
  "syncing node api on 127.0.0.1:8787",
  "binding python bridge to JlynStarAlgo.py",
  "loading invisible layer detector",
  "ready: dashboard handoff in progress"
];

export default function App() {
  const [route, setRoute] = useState<Route>("command");
  const [documents, setDocuments] = useState<PublicDocument[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [loading, setLoading] = useState(true);
  const [bootVisible, setBootVisible] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [sealResult, setSealResult] = useState<SealResponse | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<PublicDocument | null>(null);
  const [claimedSeal, setClaimedSeal] = useState("");

  const refresh = async () => {
    const data = await loadBootstrap();
    setDocuments(data.documents);
    setHistory(data.history);
    setSettings(data.settings);
  };

  useEffect(() => {
    refresh()
      .catch((error: Error) => {
        showToast(`API unavailable: ${error.message}`, "bad");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (message: string, tone: ToastTone = "neutral") => {
    setToast({ message, tone });
  };

  const go = (nextRoute: Route) => {
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const appContext = {
    documents,
    history,
    settings,
    result,
    sealResult,
    selectedDocument,
    claimedSeal,
    setClaimedSeal,
    setSelectedDocument,
    setResult,
    setSealResult,
    setSettings,
    refresh,
    go,
    showToast
  };

  return (
    <div className={`app ${bootVisible ? "booting" : "ready"} ${sidebarCollapsed ? "sidebarCollapsed" : ""}`}>
      <div className="aurora" aria-hidden="true" />
      {bootVisible && <BootOverlay onDone={() => setBootVisible(false)} />}

      <aside className="sidebar">
        <div className="sidebarHead">
          <button className="brand" onClick={() => go("command")} aria-label="GhostSeal command center">
            <span className="brandMark">G</span>
            <span>
              <strong>GhostSeal</strong>
              <small>Jlyn trust layer</small>
            </span>
          </button>
          <button
            className="sidebarToggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span>{sidebarCollapsed ? "Expand" : "Collapse"}</span>
          </button>
        </div>

        <nav className="nav" aria-label="GhostSeal sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.route || (route === "result" && item.route === "verify");
            return (
              <button key={item.route} className={active ? "active" : ""} onClick={() => go(item.route)}>
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="systemPlate">
          <span className="statusDot" />
          <div>
            <strong>Node API live</strong>
            <small>Jlyn bridge armed</small>
          </div>
        </div>
      </aside>

      <main className="workspace">
        <TopBar
          documents={documents}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((collapsed) => !collapsed)}
          onRefresh={() => refresh().then(() => showToast("Workspace refreshed"))}
        />
        {loading ? (
          <LoadingState />
        ) : (
          <>
            {route === "command" && <CommandView {...appContext} />}
            {route === "verify" && <VerifyView {...appContext} />}
            {route === "seal" && <SealView {...appContext} />}
            {route === "registry" && <RegistryView {...appContext} />}
            {route === "history" && <HistoryView {...appContext} />}
            {route === "settings" && <SettingsView {...appContext} />}
            {route === "result" && <ResultView {...appContext} />}
            {route === "detail" && <DocumentDetailView {...appContext} />}
          </>
        )}
      </main>

      <div className={`toast ${toast ? "show" : ""} ${toast?.tone || ""}`}>{toast?.message}</div>
    </div>
  );
}

function BootOverlay({ onDone }: { onDone: () => void }) {
  const [lineIndex, setLineIndex] = useState(0);
  const [exiting, setExiting] = useState(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLineIndex((current) => {
        if (current >= bootLines.length) {
          window.clearInterval(timer);
          window.setTimeout(() => {
            setExiting(true);
            window.setTimeout(() => onDoneRef.current(), 850);
          }, 320);
          return current;
        }
        return current + 1;
      });
    }, 280);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className={`bootOverlay ${exiting ? "exiting" : ""}`}>
      <div className="bootPanel">
        <div className="bootHeader">
          <span className="terminalDot red" />
          <span className="terminalDot amber" />
          <span className="terminalDot green" />
          <strong>GhostSeal Terminal</strong>
        </div>
        <div className="bootPrompt">
          <Terminal size={16} />
          <span>run ./ghostseal --hackathon-demo</span>
        </div>
        <div className="bootLines">
          {bootLines.slice(0, lineIndex).map((line) => (
            <p key={line}><span className="promptMark">$</span> {line}<span className="cursor">_</span></p>
          ))}
        </div>
        <div className="bootTrack">
          <span style={{ width: `${Math.min(100, (lineIndex / bootLines.length) * 100)}%` }} />
        </div>
      </div>
    </section>
  );
}

function TopBar({
  documents,
  sidebarCollapsed,
  onToggleSidebar,
  onRefresh
}: {
  documents: PublicDocument[];
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onRefresh: () => void;
}) {
  const average = documents.length
    ? Math.round(documents.reduce((sum, document) => sum + document.trustScore, 0) / documents.length)
    : 0;

  return (
    <header className="topbar">
      <div className="topbarTitle">
        <button
          className="iconButton"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <div>
          <p className="eyebrow">Invisible provenance</p>
          <h1>GhostSeal</h1>
        </div>
      </div>
      <div className="topbarActions">
        <Metric label="Registry" value={documents.length.toString()} />
        <Metric label="Avg trust" value={`${average}%`} />
        <button className="iconButton" onClick={onRefresh} aria-label="Refresh workspace">
          <RefreshCw size={18} />
        </button>
      </div>
    </header>
  );
}

type ViewProps = {
  documents: PublicDocument[];
  history: HistoryItem[];
  settings: Settings;
  result: VerificationResult | null;
  sealResult: SealResponse | null;
  selectedDocument: PublicDocument | null;
  claimedSeal: string;
  setClaimedSeal: (id: string) => void;
  setSelectedDocument: (document: PublicDocument | null) => void;
  setResult: (result: VerificationResult | null) => void;
  setSealResult: (result: SealResponse | null) => void;
  setSettings: (settings: Settings) => void;
  refresh: () => Promise<void>;
  go: (route: Route) => void;
  showToast: (message: string, tone?: ToastTone) => void;
};

function CommandView({ documents, history, go, setSelectedDocument }: ViewProps) {
  const latest = documents[0];
  const authentic = documents.filter((document) => document.verdict === "Authentic").length;
  const declared = documents.filter((document) => document.verdict === "AI-Assisted Declared").length;
  const average = documents.length
    ? Math.round(documents.reduce((sum, document) => sum + document.trustScore, 0) / documents.length)
    : 0;

  return (
    <section className="view commandView">
      <div className="commandShell">
        <section className="surface commandHero">
          <span className="capsule">Workspace ready</span>
          <h2>Verify and seal documents without the noise.</h2>
          <p>
            Upload a file, seal a declared provenance record, and recover tamper-evident origin metadata from one clean workspace.
          </p>
          <div className="actionRow">
            <button className="primaryButton" onClick={() => go("verify")}>
              <FileCheck2 size={18} /> Verify document
            </button>
            <button className="secondaryButton" onClick={() => go("seal")}>
              <Fingerprint size={18} /> Create seal
            </button>
          </div>
        </section>

        <section className="surface trustPanel">
          <div className="trustHeader">
            <ShieldCheck size={22} />
            <span>Trust health</span>
          </div>
          <strong>{average}%</strong>
          <div className="trustBar" aria-label={`Average trust score ${average}%`}>
            <span style={{ width: `${average}%` }} />
          </div>
          <div className="trustFacts">
            <Meta label="Cipher" value="Jlyn Star" />
            <Meta label="Anchors" value={documents.length.toString()} />
            <Meta label="Policy" value="Hash-bound" />
          </div>
        </section>
      </div>

      <div className="insightGrid">
        <StatTile icon={ShieldCheck} label="Authentic anchors" value={authentic.toString()} note="Hash-bound Jlyn payloads" />
        <StatTile icon={Sparkles} label="AI declared" value={declared.toString()} note="Disclosure preserved in seal" />
        <StatTile icon={Activity} label="Recent activity" value={history.length.toString()} note="Scans and seal events" />
      </div>

      <div className="splitGrid">
        <section className="surface">
          <SectionTitle eyebrow="Latest anchor" title={latest?.title || "No anchors yet"} />
          {latest ? (
            <button
              className="documentFeature"
              onClick={() => {
                setSelectedDocument(latest);
                go("detail");
              }}
            >
              <div>
                <VerdictBadge verdict={latest.verdict} />
                <h3>{latest.title}</h3>
                <p>{documentSummary(latest)}</p>
                <p>{latest.creator} - {latest.fileType} - {formatDate(latest.uploadDate)}</p>
              </div>
              <ChevronRight />
            </button>
          ) : (
            <EmptyState text="Create a Jlyn seal to populate the registry." />
          )}
        </section>

        <section className="surface">
          <SectionTitle eyebrow="Operating principle" title="If it is real, it leaves a ghost." />
          <div className="principleList">
            <span><CheckCircle2 size={17} /> Seal provenance before distribution</span>
            <span><KeyRound size={17} /> Recover metadata through Jlyn decryption</span>
            <span><Gauge size={17} /> Compare sealed hash against uploaded file</span>
          </div>
        </section>
      </div>
    </section>
  );
}

function VerifyView({ documents, claimedSeal, setClaimedSeal, setResult, refresh, go, showToast }: ViewProps) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [tamper, setTamper] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<OperationMode | null>(null);
  const steps = ["Hash", "Jlyn layer", "Seal", "Disclosure", "Verdict"];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      showToast("Select a file for verification.", "bad");
      return;
    }

    setBusy(true);
    setOperation("scan");
    setProgress(2);
    try {
      const body = new FormData();
      const upload = tamper
        ? new File([file, `\nGHOSTSEAL-TAMPER-PROBE:${Date.now()}`], file.name, {
            type: file.type || "application/octet-stream"
          })
        : file;
      body.append("file", upload);
      body.append("documentId", claimedSeal);
      body.append("password", password || "ghostseal-demo");
      const [verification] = await Promise.all([
        verifyDocument(body),
        playOperation(setProgress, 92, 2400)
      ]);
      setProgress(100);
      await delay(520);
      setResult(verification);
      await refresh();
      go("result");
      showToast(`Verification complete: ${verification.verdict}`, verification.hashMatched ? "good" : "neutral");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Verification failed", "bad");
    } finally {
      setBusy(false);
      setOperation(null);
      window.setTimeout(() => setProgress(0), 700);
    }
  };

  return (
    <section className="view">
      <PageIntro
        eyebrow="Verification"
        title="Recover the hidden trust layer."
        copy="Upload a document, optionally claim a known seal, and let GhostSeal recover the declared provenance record before resolving the verdict."
      />
      <div className="flowLayout">
        {operation && <OperationOverlay mode={operation} fileName={file?.name || "selected file"} progress={progress} />}
        <form className="surface formSurface" onSubmit={submit}>
          <FileDrop file={file} setFile={setFile} label="Verification intake" />
          <label className="field">
            <span>Claimed Jlyn seal</span>
            <select value={claimedSeal} onChange={(event) => setClaimedSeal(event.target.value)}>
              <option value="">Auto-detect by file hash</option>
              {documents.map((document) => (
                <option key={document.id} value={document.id}>
                  {document.title} - {document.id}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Seal passphrase</span>
            <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="ghostseal-demo" />
          </label>
          <label className="switchLine">
            <span>
              <strong>Tamper probe</strong>
              <small>Append hidden demo bytes before verification.</small>
            </span>
            <input checked={tamper} onChange={(event) => setTamper(event.target.checked)} type="checkbox" />
          </label>
          <button className="primaryButton wide" disabled={busy}>
            <ShieldCheck size={18} /> {busy ? "Scanning" : "Run verification"}
          </button>
        </form>

        <section className="surface scanSurface">
          <div className="scanPreview">
            <div className={`previewDocument ${busy ? "scanning" : ""}`}>
              <div className="previewSheet" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
              <span>{file ? file.name : "No file selected"}</span>
            </div>
            <div className="progressLine"><span style={{ width: `${progress}%` }} /></div>
          </div>
          <div className="scanSteps">
            {steps.map((step, index) => (
              <div key={step} className={progress >= ((index + 1) / steps.length) * 82 ? "complete" : ""}>
                <span>{step}</span>
                <strong>{progress >= ((index + 1) / steps.length) * 82 ? "Recovered" : "Queued"}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

function SealView({ sealResult, setSealResult, refresh, setClaimedSeal, go, showToast }: ViewProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [creator, setCreator] = useState("");
  const [aiDeclared, setAiDeclared] = useState(false);
  const [password, setPassword] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<OperationMode | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      showToast("Choose a document to seal.", "bad");
      return;
    }

    setBusy(true);
    setOperation("seal");
    setProgress(2);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("title", title);
      body.append("creator", creator);
      body.append("aiDisclosure", aiDeclared ? "declared" : "none");
      body.append("password", password || "ghostseal-demo");
      const [response] = await Promise.all([
        createSeal(body),
        playOperation(setProgress, 94, 2500)
      ]);
      setSealResult(response);
      setClaimedSeal(response.document.id);
      setProgress(100);
      await delay(560);
      await refresh();
      showToast("Jlyn seal generated and anchored.", "good");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Seal generation failed", "bad");
    } finally {
      setBusy(false);
      setOperation(null);
    }
  };

  return (
    <section className="view">
      <PageIntro
        eyebrow="Seal creation"
        title="Mint the invisible authenticity layer."
        copy="GhostSeal encrypts declared provenance metadata with Jlyn, binds it to the file hash, and saves enough recovery metadata for later verification."
      />
      <div className="flowLayout">
        {operation && <OperationOverlay mode={operation} fileName={file?.name || "selected file"} progress={progress} />}
        <form className="surface formSurface" onSubmit={submit}>
          <FileDrop file={file} setFile={setFile} label="Document to seal" />
          <label className="field">
            <span>Document title</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Final evidence pack" required />
          </label>
          <label className="field">
            <span>Creator or issuer</span>
            <input value={creator} onChange={(event) => setCreator(event.target.value)} placeholder="Jlyn Labs" required />
          </label>
          <label className="switchLine">
            <span>
              <strong>AI-assisted declared</strong>
              <small>Disclosure is encrypted into the provenance payload.</small>
            </span>
            <input checked={aiDeclared} onChange={(event) => setAiDeclared(event.target.checked)} type="checkbox" />
          </label>
          <label className="field">
            <span>Seal passphrase</span>
            <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="ghostseal-demo" />
          </label>
          <div className="progressLine"><span style={{ width: `${progress}%` }} /></div>
          <button className="primaryButton wide" disabled={busy}>
            <Fingerprint size={18} /> {busy ? "Encrypting" : "Generate Jlyn seal"}
          </button>
        </form>

        <section className="surface sealSummary">
          {sealResult ? (
            <>
              <div className="sealOrb"><Fingerprint size={34} /></div>
              <VerdictBadge verdict={sealResult.document.verdict} />
              <h3>{sealResult.document.title}</h3>
              <p>Jlyn Cipher active. Hash prefix {sealResult.document.hashPrefix} is bound to fingerprint {sealResult.document.jlynCipher.fingerprint}.</p>
              <div className="metadataGrid">
                <Meta label="Document ID" value={sealResult.document.id} />
                <Meta label="Creator" value={sealResult.document.creator} />
                <Meta label="Cipher" value={sealResult.document.jlynCipher.algorithm} />
                <Meta label="Seal" value={sealResult.document.sealStatus} />
              </div>
              <div className="actionRow">
                <button className="primaryButton" onClick={() => downloadSealedFile(sealResult.sealedFile)}>
                  <Download size={18} /> Download sealed file
                </button>
                <button className="secondaryButton" onClick={() => go("verify")}>
                  <FileCheck2 size={18} /> Verify seal
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="sealOrb idle"><LockKeyhole size={34} /></div>
              <h3>Jlyn sealing chamber ready.</h3>
              <p>Upload a file to generate the encrypted provenance payload and registry anchor.</p>
              <code>jlyn_star_encrypt(provenance + sha256)</code>
            </>
          )}
        </section>
      </div>
    </section>
  );
}

function ResultView({ result, go }: ViewProps) {
  if (!result) {
    return (
      <section className="view surface">
        <EmptyState text="No verification result is loaded." />
        <button className="primaryButton" onClick={() => go("verify")}>Start verification</button>
      </section>
    );
  }

  return (
    <section className="view">
      <PageIntro eyebrow="Verification result" title={result.verdict} copy={resultMessage(result)} />
      <VerificationProof result={result} />
      <div className="resultGrid">
        <section className={`surface verdictSurface ${toneForVerdict(result.verdict)}`}>
          <VerdictIcon verdict={result.verdict} />
          <VerdictBadge verdict={result.verdict} />
          <ScoreGauge score={result.trustScore} />
          <code>{result.hashPrefix} - {result.metadata.cipherFingerprint}</code>
        </section>
        <section className="surface">
          <SectionTitle eyebrow="Recovered metadata" title={result.filename} />
          <div className="metadataGrid">
            <Meta label="Creator / issuer" value={String(result.metadata.creator || result.metadata.issuer || "Unknown")} />
            <Meta label="Timestamp" value={formatDate(String(result.metadata.timestamp || ""))} />
            <Meta label="Integrity" value={String(result.metadata.fileIntegrity || "Unknown")} />
            <Meta label="Hidden layer" value={String(result.metadata.hiddenLayerStatus || "Unknown")} />
            <Meta label="AI assistance" value={String(result.metadata.aiAssistance || "Unknown")} />
            <Meta label="Seal status" value={String(result.metadata.sealStatus || "Unknown")} />
          </div>
          <div className="actionRow">
            <button className="secondaryButton" onClick={() => downloadJson(result, `${result.id}-report.json`)}>
              <Download size={18} /> Download report
            </button>
          </div>
        </section>
      </div>
      <Timeline events={result.timeline} />
    </section>
  );
}

function VerificationProof({ result }: { result: VerificationResult }) {
  const originalHash = result.expectedHash || result.document?.hash || result.expectedHashPrefix || "No sealed hash recovered";
  const currentHash = result.hash || "No current hash computed";
  const sealState = result.payloadRecovered ? "Recovered" : "Not recovered";
  const currentLabel = result.hashMatched ? "Current uploaded hash" : "Tampered uploaded hash";
  const currentNote = result.hashMatched
    ? "Current file comparison: Hash match."
    : "Current file comparison: Hash mismatch. This hash is selected to show the tampered bytes.";

  return (
    <section className="proofSurface">
      <ProofCard
        label="Original sealed hash"
        value={originalHash}
        note="Hash captured when the provenance record was sealed."
        tone={result.hashMatched ? "good" : "neutral"}
      />
      <ProofCard
        label={currentLabel}
        value={currentHash}
        note={currentNote}
        tone={result.hashMatched ? "good" : "bad"}
      />
      <ProofCard
        label="Seal recovered"
        value={sealState}
        note={String(result.metadata.hiddenLayerStatus || "GhostSeal checked the embedded or registry layer.")}
        tone={result.payloadRecovered ? "good" : "bad"}
      />
      <ProofCard
        label="Final verdict"
        value={result.verdict}
        note={resultMessage(result)}
        tone={toneForVerdict(result.verdict)}
      />
    </section>
  );
}

function ProofCard({
  label,
  value,
  note,
  tone
}: {
  label: string;
  value: string;
  note: string;
  tone: "good" | "ai" | "bad" | "warn" | "neutral";
}) {
  return (
    <article className={`proofCard ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{note}</p>
    </article>
  );
}

function RegistryView({ documents, setSelectedDocument, go }: ViewProps) {
  const [search, setSearch] = useState("");
  const [verdict, setVerdict] = useState("all");
  const [type, setType] = useState("all");
  const creators = useMemo(() => unique(documents.map((document) => document.creator)), [documents]);
  const types = useMemo(() => unique(documents.map((document) => document.fileType)), [documents]);
  const [creator, setCreator] = useState("all");

  const filtered = documents.filter((document) => {
    const haystack = `${document.title} ${document.creator} ${document.id} ${documentSummary(document)}`.toLowerCase();
    return (
      (!search || haystack.includes(search.toLowerCase())) &&
      (verdict === "all" || document.verdict === verdict) &&
      (type === "all" || document.fileType === type) &&
      (creator === "all" || document.creator === creator)
    );
  });

  return (
    <section className="view">
      <PageIntro
        eyebrow="Verified registry"
        title="Trust archive"
        copy="Search sealed documents, inspect public fingerprints, and open a document's forensic chain."
      />
      <div className="filterBar">
        <label className="searchField">
          <Search size={18} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, creator, or document ID" />
        </label>
        <select value={verdict} onChange={(event) => setVerdict(event.target.value)}>
          <option value="all">All verdicts</option>
          {unique(documents.map((document) => document.verdict)).map((item) => <option key={item}>{item}</option>)}
        </select>
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="all">All types</option>
          {types.map((item) => <option key={item}>{item}</option>)}
        </select>
        <select value={creator} onChange={(event) => setCreator(event.target.value)}>
          <option value="all">All creators</option>
          {creators.map((item) => <option key={item}>{item}</option>)}
        </select>
      </div>
      <div className="registryList">
        {filtered.length ? (
          filtered.map((document) => (
            <button
              key={document.id}
              className="registryRow"
              onClick={() => {
                setSelectedDocument(document);
                go("detail");
              }}
            >
              <div className="registryMain">
                <strong>{document.title}</strong>
                <p>{documentSummary(document)}</p>
                <span>{document.id} - {document.creator}</span>
              </div>
              <VerdictBadge verdict={document.verdict} />
              <span>{document.fileType}</span>
              <span>{formatDate(document.lastVerifiedDate || document.uploadDate)}</span>
              <ChevronRight size={18} />
            </button>
          ))
        ) : (
          <EmptyState text="No registry records match the current filters." />
        )}
      </div>
    </section>
  );
}

function DocumentDetailView({ selectedDocument, setClaimedSeal, go }: ViewProps) {
  if (!selectedDocument) {
    return (
      <section className="view surface">
        <EmptyState text="No registry document selected." />
      </section>
    );
  }

  return (
    <section className="view">
      <PageIntro eyebrow={selectedDocument.id} title={selectedDocument.title} copy={documentSummary(selectedDocument)} />
      <div className="resultGrid">
        <section className="surface verdictSurface">
          <VerdictBadge verdict={selectedDocument.verdict} />
          <ScoreGauge score={selectedDocument.trustScore} />
          <code>{selectedDocument.jlynCipher.ciphertextPreview}...</code>
          <button
            className="primaryButton wide"
            onClick={() => {
              setClaimedSeal(selectedDocument.id);
              go("verify");
            }}
          >
            <FileCheck2 size={18} /> Verify against this seal
          </button>
        </section>
        <section className="surface">
          <SectionTitle eyebrow="Registry metadata" title={selectedDocument.creator} />
          <div className="metadataGrid">
            <Meta label="File type" value={selectedDocument.fileType} />
            <Meta label="Uploaded" value={formatDate(selectedDocument.uploadDate)} />
            <Meta label="Last verified" value={formatDate(selectedDocument.lastVerifiedDate || "")} />
            <Meta label="AI disclosure" value={selectedDocument.aiDisclosure} />
            <Meta label="Hash prefix" value={selectedDocument.hashPrefix} />
            <Meta label="Fingerprint" value={selectedDocument.jlynCipher.fingerprint} />
          </div>
        </section>
      </div>
      <Timeline events={selectedDocument.provenanceEvents} />
    </section>
  );
}

function HistoryView({ history, setClaimedSeal, go }: ViewProps) {
  return (
    <section className="view">
      <PageIntro eyebrow="History" title="Scans, seals, and recovery attempts" copy="Recent activity is preserved for demo flow and operational review." />
      <div className="historyList">
        {history.length ? (
          history.map((item) => (
            <article className="historyRow" key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <span>{item.filename} - {formatDate(item.timestamp)}</span>
              </div>
              <VerdictBadge verdict={item.verdict} />
              <p>{item.summary}</p>
              {item.documentId ? (
                <button
                  className="secondaryButton"
                  onClick={() => {
                    setClaimedSeal(item.documentId || "");
                    go("verify");
                  }}
                >
                  Retry
                </button>
              ) : (
                <span className="muted">No seal</span>
              )}
            </article>
          ))
        ) : (
          <EmptyState text="No history yet." />
        )}
      </div>
    </section>
  );
}

function SettingsView({ settings, setSettings, showToast }: ViewProps) {
  const [draft, setDraft] = useState(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const response = await saveSettings(draft);
      setSettings(response.settings);
      showToast("Cipher configuration saved.", "good");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Settings save failed", "bad");
    }
  };

  return (
    <section className="view">
      <PageIntro
        eyebrow="Jlyn Cipher"
        title="System control panel"
        copy="Tune seal policy, verification strictness, disclosure requirements, and trust thresholds."
      />
      <form className="settingsGrid" onSubmit={submit}>
        <section className="surface cipherCard">
          <div className="sealOrb"><KeyRound size={34} /></div>
          <h3>{draft.cipherMode}</h3>
          <p>The Node API calls the Python bridge, which imports the original Jlyn cipher functions.</p>
          <code>Default passphrase: {draft.sealPasswordHint}</code>
        </section>
        <section className="surface settingsList">
          <SettingSelect label="Cipher mode" value={draft.cipherMode} options={["Jlyn Star v1", "Jlyn Star v1 + strict disclosure", "Jlyn Star v1 + forensic mode"]} onChange={(cipherMode) => setDraft({ ...draft, cipherMode })} />
          <SettingSelect label="Default seal behavior" value={draft.defaultSealBehavior} options={["Seal at creation", "Seal on export", "Prompt per document"]} onChange={(defaultSealBehavior) => setDraft({ ...draft, defaultSealBehavior })} />
          <SettingSelect label="Workspace mode" value={draft.workspaceMode} options={["Clean command", "Cinematic demo", "Operator dense"]} onChange={(workspaceMode) => setDraft({ ...draft, workspaceMode })} />
          <SettingSelect label="Verification strictness" value={draft.verificationStrictness} options={["Balanced", "Strict", "Forensic"]} onChange={(verificationStrictness) => setDraft({ ...draft, verificationStrictness })} />
          <label className="settingLine">
            <span>
              <strong>Trust threshold</strong>
              <small>{draft.trustThreshold}% required for trusted status</small>
            </span>
            <input type="range" min="40" max="99" value={draft.trustThreshold} onChange={(event) => setDraft({ ...draft, trustThreshold: Number(event.target.value) })} />
          </label>
          <label className="switchLine">
            <span><strong>Require AI disclosure</strong><small>Ask creators to declare AI assistance.</small></span>
            <input type="checkbox" checked={draft.requireAiDisclosure} onChange={(event) => setDraft({ ...draft, requireAiDisclosure: event.target.checked })} />
          </label>
          <label className="switchLine">
            <span><strong>Preserve version history</strong><small>Keep edit/export events in the chain.</small></span>
            <input type="checkbox" checked={draft.preserveVersionHistory} onChange={(event) => setDraft({ ...draft, preserveVersionHistory: event.target.checked })} />
          </label>
          <button className="primaryButton wide">
            <SettingsIcon size={18} /> Save configuration
          </button>
        </section>
      </form>
    </section>
  );
}

function FileDrop({ file, setFile, label }: { file: File | null; setFile: (file: File | null) => void; label: string }) {
  const [dragging, setDragging] = useState(false);

  return (
    <label
      className={`fileDrop ${dragging ? "dragging" : ""}`}
      onDragEnter={() => setDragging(true)}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        setFile(event.dataTransfer.files[0] || null);
      }}
    >
      <input type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} />
      <UploadCloud size={28} />
      <strong>{label}</strong>
      <span>{file ? `${file.name} - ${formatBytes(file.size)}` : "Drop a PDF, image, document, or binary file"}</span>
    </label>
  );
}

function OperationOverlay({ mode, fileName, progress }: { mode: OperationMode; fileName: string; progress: number }) {
  const config = operationConfig(mode);
  const visibleLines = Math.max(1, Math.ceil((progress / 100) * config.lines.length));

  return (
    <section className="operationOverlay" aria-live="polite" aria-label={config.title}>
      <div className={`operationPanel ${mode}`}>
        <div className={`operationVisual ${mode}`}>
          <div className="pulseRing" />
          <div className="fileWrapDemo" aria-hidden="true">
            <div className="wrapDocument">
              <span />
              <span />
              <span />
            </div>
            {mode === "seal" ? (
              <>
                <i className="wrapLayer one" />
                <i className="wrapLayer two" />
                <i className="wrapLayer three" />
              </>
            ) : (
              <i className="scanBeam" />
            )}
          </div>
          <div className="operationCore">
            {mode === "scan" ? <ShieldCheck size={34} /> : <Fingerprint size={34} />}
          </div>
          <div className="orbitDot one" />
          <div className="orbitDot two" />
        </div>

        <div className="operationCopy">
          <span className="capsule">{config.badge}</span>
          <h3>{config.title}</h3>
          <p>{fileName}</p>
          <div className="operationTerminal">
            {config.lines.slice(0, visibleLines).map((line) => (
              <span key={line}><strong>$</strong> {line}</span>
            ))}
          </div>
          <div className="progressLine operationProgress">
            <span style={{ width: `${progress}%` }} />
          </div>
          <small>{Math.round(progress)}% complete</small>
        </div>
      </div>
    </section>
  );
}

function Timeline({ events }: { events: Array<{ action: string; timestamp: string; actor: string; status: string; description: string }> }) {
  return (
    <section className="surface timelineSurface">
      <SectionTitle eyebrow="Chain of custody" title="Provenance timeline" />
      <div className="timeline">
        {events.map((event, index) => (
          <article key={`${event.action}-${event.timestamp}-${index}`} className={event.status}>
            <span />
            <div>
              <header>
                <strong>{event.action}</strong>
                <time>{formatDate(event.timestamp)}</time>
              </header>
              <p>{event.description}</p>
              <small>{event.actor}</small>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function SectionTitle({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="sectionTitle">
      <p className="eyebrow">{eyebrow}</p>
      <h3>{title}</h3>
    </div>
  );
}

function PageIntro({ eyebrow, title, copy }: { eyebrow: string; title: string; copy: string }) {
  return (
    <div className="pageIntro">
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      <p>{copy}</p>
    </div>
  );
}

function StatTile({ icon: Icon, label, value, note }: { icon: typeof ShieldCheck; label: string; value: string; note: string }) {
  return (
    <article className="statTile">
      <Icon size={20} />
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="meta">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function SettingSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label className="settingLine">
      <span>
        <strong>{label}</strong>
      </span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return <span className={`verdictBadge ${toneForVerdict(verdict)}`}>{verdict}</span>;
}

function VerdictIcon({ verdict }: { verdict: Verdict }) {
  if (verdict === "Tampered") return <XCircle className="verdictIcon bad" size={46} />;
  if (verdict === "Provenance Missing" || verdict === "Origin Unverified") return <Moon className="verdictIcon warn" size={46} />;
  return <BadgeCheck className="verdictIcon good" size={46} />;
}

function ScoreGauge({ score }: { score: number }) {
  return (
    <div className="scoreGauge" style={{ "--score": score } as CSSProperties}>
      <strong>{score}</strong>
      <span>trust score</span>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="emptyState">{text}</div>;
}

function LoadingState() {
  return (
    <section className="view surface loadingState">
      <span className="spinner" />
      <p>Connecting to GhostSeal trust engine...</p>
    </section>
  );
}

function resultMessage(result: VerificationResult) {
  if (result.verdict === "Authentic") {
    return "The declared provenance record was recovered and the uploaded file hash matches the creation-time seal.";
  }
  if (result.verdict === "Tampered") {
    return "The provenance record recovered, but the uploaded file hash broke the sealed binding.";
  }
  if (result.verdict === "AI-Assisted Declared") {
    return "The file is intact and its recovered provenance record declares AI assistance.";
  }
  if (result.verdict === "Origin Unverified") {
    return "A seal claim exists, but GhostSeal could not validate the recovered origin.";
  }
  return "No Jlyn provenance layer matched the uploaded file hash.";
}

function toneForVerdict(verdict: Verdict) {
  if (verdict === "Authentic") return "good";
  if (verdict === "AI-Assisted Declared") return "ai";
  if (verdict === "Tampered") return "bad";
  return "warn";
}

function formatDate(value: string) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function unique(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function documentSummary(document: PublicDocument) {
  if (document.summary?.trim()) return document.summary.trim();
  const aiNote = document.aiDisclosure === "declared" ? "AI assistance is declared" : "no AI assistance is declared";
  return `${document.fileType} from ${document.creator}; ${aiNote} and the declared provenance record is bound to a Jlyn seal.`;
}

function operationConfig(mode: OperationMode) {
  if (mode === "scan") {
    return {
      badge: "Live scan",
      title: "Recovering invisible provenance",
      lines: [
        "sha256 digest streaming",
        "reading document summary",
        "probing embedded GhostSeal layer",
        "decrypting Jlyn payload",
        "comparing registry anchor",
        "resolving trust verdict"
      ]
    };
  }

  return {
    badge: "Seal forge",
    title: "Wrapping file with invisible provenance",
    lines: [
      "capturing creator metadata",
      "reading document contents",
      "hash binding source file",
      "encrypting provenance payload",
      "wrapping file with invisible trust layer",
      "anchoring registry fingerprint"
    ]
  };
}

function playOperation(setter: (value: number) => void, target: number, durationMs: number) {
  return new Promise<void>((resolve) => {
    const start = window.performance.now();
    const timer = window.setInterval(() => {
      const elapsed = window.performance.now() - start;
      const ratio = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - ratio, 3);
      setter(Math.min(target, Math.round(target * eased)));
      if (ratio >= 1) {
        window.clearInterval(timer);
        setter(target);
        resolve();
      }
    }, 40);
  });
}

function delay(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

function downloadSealedFile(file: SealResponse["sealedFile"]) {
  const binary = window.atob(file.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  downloadBlob(new Blob([bytes], { type: file.mimeType || "application/octet-stream" }), file.filename);
}

function downloadJson(payload: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  downloadBlob(blob, filename);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
