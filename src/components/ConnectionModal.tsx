import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  PlugZap,
  Shield,
  X,
  AlertCircle,
} from "lucide-react";
import {
  getConnectionProfile,
  parseConnectionString,
  saveConnection,
  testConnection,
} from "../lib/ipc";
import type {
  EnvironmentKind,
  ParsedConnectionInfo,
  SavedConnectionSummary,
  TestConnectionResult,
} from "../types";

interface ConnectionModalProps {
  open: boolean;
  editingConnectionId: string | null;
  onClose: () => void;
  onSaved: (summary: SavedConnectionSummary) => void;
}

const TEMPLATES: { label: string; connectionString: string }[] = [
  {
    label: "Entra ID Interactive (WAM)",
    connectionString:
      "Server=tcp:<server>.database.windows.net,1433;Initial Catalog=<database>;Authentication=Active Directory Interactive;Encrypt=True;TrustServerCertificate=False;",
  },
  {
    label: "Entra ID Default",
    connectionString:
      "Server=tcp:<server>.database.windows.net,1433;Initial Catalog=<database>;Authentication=Active Directory Default;Encrypt=True;TrustServerCertificate=False;",
  },
  {
    label: "Entra ID Service Principal",
    connectionString:
      "Server=tcp:<server>.database.windows.net,1433;Initial Catalog=<database>;Authentication=Active Directory Service Principal;User Id=<client-id>;Password=<client-secret>;Encrypt=True;",
  },
  {
    label: "Windows Integrated",
    connectionString:
      "Server=localhost;Database=<database>;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;",
  },
  {
    label: "SQL Auth",
    connectionString:
      "Server=localhost,1433;Database=<database>;User ID=<user>;Password=<password>;Encrypt=True;TrustServerCertificate=True;",
  },
];

export function ConnectionModal({
  open,
  editingConnectionId,
  onClose,
  onSaved,
}: ConnectionModalProps) {
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<EnvironmentKind>("dev");
  const [readOnly, setReadOnly] = useState(false);
  const [distant, setDistant] = useState(false);
  const [connectionString, setConnectionString] = useState("");
  const [showSecret, setShowSecret] = useState(true);

  const [loadingProfile, setLoadingProfile] = useState(false);
  const [parsed, setParsed] = useState<ParsedConnectionInfo | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setError(null);
    setTestResult(null);
    setParsed(null);

    if (!editingConnectionId) {
      setName("");
      setEnvironment("dev");
      setReadOnly(false);
      setDistant(false);
      setConnectionString(TEMPLATES[0].connectionString);
      setShowSecret(true);
      return;
    }

    setLoadingProfile(true);
    setShowSecret(false);
    void getConnectionProfile(editingConnectionId)
      .then((profile) => {
        if (!profile) {
          setError("Connection profile was not found in Credential Manager.");
          return;
        }
        setName(profile.name);
        setEnvironment(profile.environment);
        setReadOnly(profile.readOnly);
        setDistant(profile.distant);
        setConnectionString(profile.connectionString);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoadingProfile(false));
  }, [open, editingConnectionId]);

  useEffect(() => {
    if (!open || !connectionString.trim()) {
      setParsed(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void parseConnectionString(connectionString)
        .then(setParsed)
        .catch(() => setParsed(null));
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, connectionString]);

  if (!open) return null;

  const handleEnvChange = (next: EnvironmentKind) => {
    setEnvironment(next);
    // Automatically arm Read-Only protection when switching a new profile to Production
    if (next === "prod" && !editingConnectionId) {
      setReadOnly(true);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const res = await testConnection({
        connectionString: connectionString.trim(),
        timeoutSeconds: 15,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        success: false,
        elapsedMs: 0,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please provide a display name for this connection.");
      return;
    }
    if (!connectionString.trim()) {
      setError("Please enter an ADO.NET connection string.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const saved = await saveConnection({
        id: editingConnectionId ?? undefined,
        name: name.trim(),
        environment,
        readOnly,
        distant,
        connectionString: connectionString.trim(),
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="conn-modal-title"
        className="w-full max-w-2xl rounded-lg bg-surface-900 border border-border-strong shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between bg-surface-850">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-400" />
            <h2
              id="conn-modal-title"
              className="text-sm font-semibold text-ink-50"
            >
              {editingConnectionId ? "Edit Connection" : "New SQL Connection"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-750 text-ink-400 hover:text-ink-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loadingProfile ? (
          <div className="py-16 flex items-center justify-center gap-2 text-ink-300">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>Reading encrypted profile from Credential Manager...</span>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
            {/* Name & Environment Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-ink-300 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Sales Analytics (Prod)"
                  autoFocus
                  className="w-full h-8 px-2.5 rounded bg-surface-950 border border-border-strong focus:border-sky-500 focus:outline-none text-xs text-ink-100 placeholder:text-ink-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-ink-300 mb-1">
                  Environment
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(["dev", "staging", "prod"] as EnvironmentKind[]).map((env) => {
                    const active = environment === env;
                    const activeClass =
                      env === "prod"
                        ? "bg-red-500/20 text-red-200 border-red-500/60"
                        : env === "staging"
                          ? "bg-amber-500/20 text-amber-200 border-amber-500/60"
                          : "bg-emerald-500/20 text-emerald-200 border-emerald-500/60";
                    return (
                      <button
                        key={env}
                        type="button"
                        onClick={() => handleEnvChange(env)}
                        className={`h-8 rounded text-[11px] font-semibold uppercase border transition-colors ${
                          active
                            ? activeClass
                            : "bg-surface-950 text-ink-400 border-border-subtle hover:border-border-strong"
                        }`}
                      >
                        {env}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Auth Quick Templates */}
            <div>
              <span className="block text-[11px] font-medium text-ink-300 mb-1.5">
                Quick Templates
              </span>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setConnectionString(tpl.connectionString);
                      setShowSecret(true);
                      setTestResult(null);
                    }}
                    className="px-2 py-1 rounded bg-surface-850 hover:bg-surface-750 border border-border-subtle text-[11px] text-ink-200 transition-colors"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Connection String Input */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-ink-300">
                  ADO.NET Connection String
                </label>
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => !s)}
                  className="inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-ink-200"
                >
                  {showSecret ? (
                    <>
                      <EyeOff className="w-3 h-3" /> Hide
                    </>
                  ) : (
                    <>
                      <Eye className="w-3 h-3" /> Reveal
                    </>
                  )}
                </button>
              </div>

              {showSecret ? (
                <textarea
                  rows={3}
                  value={connectionString}
                  onChange={(e) => setConnectionString(e.target.value)}
                  spellCheck={false}
                  placeholder="Server=tcp:myserver.database.windows.net,1433;Initial Catalog=mydb;Authentication=Active Directory Interactive;Encrypt=True;"
                  className="w-full p-2.5 rounded bg-surface-950 border border-border-strong focus:border-sky-500 focus:outline-none font-mono text-xs text-ink-100 placeholder:text-ink-500 resize-y"
                />
              ) : (
                <input
                  type="password"
                  value={connectionString}
                  onChange={(e) => setConnectionString(e.target.value)}
                  className="w-full h-9 px-2.5 rounded bg-surface-950 border border-border-strong focus:border-sky-500 focus:outline-none font-mono text-xs text-ink-100"
                />
              )}

              {/* Live Parsed Preview */}
              {parsed && (
                <div
                  className={`mt-2 px-2.5 py-1.5 rounded text-[11px] border flex flex-wrap items-center gap-x-3 gap-y-1 ${
                    parsed.isValid
                      ? "bg-surface-950/70 border-border-subtle text-ink-300"
                      : "bg-red-500/10 border-red-500/30 text-red-300"
                  }`}
                >
                  {parsed.isValid ? (
                    <>
                      <span>
                        Server:{" "}
                        <strong className="font-mono text-ink-100">
                          {parsed.dataSource}
                        </strong>
                      </span>
                      <span>
                        DB:{" "}
                        <strong className="font-mono text-sky-300">
                          {parsed.initialCatalog || "(default)"}
                        </strong>
                      </span>
                      <span>
                        Auth:{" "}
                        <strong className="text-ink-100">{parsed.authMode}</strong>
                      </span>
                      <span>
                        TLS:{" "}
                        <strong
                          className={
                            parsed.encrypt ? "text-emerald-400" : "text-amber-300"
                          }
                        >
                          {parsed.encrypt ? "Encrypted" : "Optional"}
                        </strong>
                      </span>
                    </>
                  ) : (
                    <span>{parsed.errorMessage || "Invalid connection string"}</span>
                  )}
                </div>
              )}
            </div>

            {/* Read-Only Guard Option */}
            <label className="flex items-start gap-2.5 p-2.5 rounded bg-surface-950/70 border border-border-subtle cursor-pointer">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
                className="mt-0.5 accent-emerald-500"
              />
              <div className="text-xs">
                <div className="font-medium text-ink-100 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-emerald-400" />
                  Default to Read-Only Guard
                </div>
                <div className="text-[11px] text-ink-400 mt-0.5">
                  Blocks UPDATE, DELETE, DROP, TRUNCATE, ALTER, INSERT, MERGE, and EXEC
                  locally before any query reaches SQL Server.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-2.5 rounded bg-surface-950/70 border border-border-subtle cursor-pointer">
              <input
                type="checkbox"
                checked={distant}
                onChange={(e) => setDistant(e.target.checked)}
                className="mt-0.5 accent-sky-500"
              />
              <div className="text-xs">
                <div className="font-medium text-ink-100 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-sky-400" />
                  Distant Server
                </div>
                <div className="text-[11px] text-ink-400 mt-0.5">
                  Keeps a connection open, remembers database, table and column names on this
                  PC, and loads 1,000 rows by default. An open connection can stop an Azure
                  serverless database from pausing.
                </div>
              </div>
            </label>

            {/* Test Result / Error Feedback */}
            {testResult && (
              <div
                className={`p-2.5 rounded border text-xs flex items-start gap-2 ${
                  testResult.success
                    ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-200"
                    : "bg-red-500/10 border-red-500/35 text-red-200"
                }`}
              >
                {testResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 break-words">
                  {testResult.success ? (
                    <>
                      <div className="font-medium">
                        Connected in {testResult.elapsedMs} ms
                      </div>
                      <div className="text-[11px] opacity-85 font-mono mt-0.5">
                        SQL Server {testResult.serverVersion} • Database:{" "}
                        {testResult.database} • {testResult.authMode}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-medium">Connection test failed</div>
                      <div className="text-[11px] opacity-90 font-mono mt-0.5">
                        {testResult.errorMessage}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded bg-red-500/10 border border-red-500/35 text-red-200 text-xs">
                {error}
              </div>
            )}

            {/* Footer */}
            <div className="pt-2 border-t border-border-subtle flex items-center justify-between gap-2">
              <div className="text-[11px] text-ink-400 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Encrypted via Windows Credential Manager (zero plaintext on disk)</span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleTest()}
                  disabled={testing || !connectionString.trim()}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded bg-surface-800 hover:bg-surface-750 border border-border-strong text-xs text-ink-100 disabled:opacity-40 transition-colors"
                >
                  {testing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  Test
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded bg-surface-850 hover:bg-surface-800 border border-border-subtle text-xs text-ink-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
