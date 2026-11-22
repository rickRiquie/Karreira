import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { GeminiModelInfo, PublicSettings } from "../types";

interface SettingsViewProps {
  settings: PublicSettings | null;
  onSave: (payload: {
    gemini_api_key?: string;
    gemini_model?: string;
    github_token?: string;
    max_ai_analyses_per_run?: number;
  }) => Promise<void>;
  onTestGemini: (key: string, model: string) => Promise<GeminiModelInfo[]>;
  onClearGeminiKey: () => Promise<void>;
}

const DEFAULT_SUGGESTIONS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
];

export function SettingsView({
  settings,
  onSave,
  onTestGemini,
  onClearGeminiKey,
}: SettingsViewProps) {
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");
  const [maxAi, setMaxAi] = useState(12);
  const [githubToken, setGithubToken] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testModels, setTestModels] = useState<string[]>([]);
  const [testError, setTestError] = useState("");

  useEffect(() => {
    if (!settings) return;
    setGeminiModel(settings.gemini_model || "gemini-3.5-flash-lite");
    setMaxAi(settings.max_ai_analyses_per_run ?? 12);
    setGeminiKey("");
    setGithubToken("");
  }, [settings]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: {
        gemini_api_key?: string;
        gemini_model?: string;
        github_token?: string;
        max_ai_analyses_per_run?: number;
      } = {
        gemini_model: geminiModel.trim(),
        max_ai_analyses_per_run: Number(maxAi || 12),
      };
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (githubToken.trim()) payload.github_token = githubToken.trim();
      await onSave(payload);
      setGeminiKey("");
      setGithubToken("");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestError("");
    setTestModels([]);
    try {
      const models = await onTestGemini(geminiKey.trim(), geminiModel.trim());
      setTestModels(models.slice(0, 15).map((m) => m.name));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const modelPills = Array.from(new Set([...DEFAULT_SUGGESTIONS, ...testModels]));
  const configured = Boolean(settings?.gemini_configured);

  return (
    <div className="pt-1 flex flex-col gap-5">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Central de IA & Cofre</h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Gerencie o motor Gemini, escolha o modelo ativo e proteja suas credenciais locais.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6 items-start">
        {/* Left Column: Gemini Engine Control Card */}
        <section className="glass-panel rounded-3xl p-6 sm:p-7 flex flex-col gap-5 relative overflow-hidden">
          <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-60" />

          <div className="relative z-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className="relative w-14 h-14 rounded-2xl flex items-center justify-center p-1.5 shrink-0"
                style={{
                  backgroundColor: configured
                    ? "var(--status-success-bg)"
                    : "var(--status-warn-bg)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                {configured && (
                  <span
                    className="radar-ping absolute inset-0 rounded-2xl"
                    style={{ backgroundColor: "var(--accent-emerald-soft)" }}
                  />
                )}
                <img
                  src={`${import.meta.env.BASE_URL}brand/mascot-front.png`}
                  alt="Mascote Karreira"
                  className="relative w-full h-full object-contain"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold">Motor Gemini</h2>
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full"
                    style={{
                      backgroundColor: configured
                        ? "var(--status-success-bg)"
                        : "var(--status-warn-bg)",
                      color: configured ? "var(--status-success)" : "var(--status-warn)",
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{
                        backgroundColor: configured
                          ? "var(--status-success)"
                          : "var(--status-warn)",
                      }}
                    />
                    {configured ? "Conectado" : "Chave pendente"}
                  </span>
                </div>
                <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                  Modelo atual:{" "}
                  <strong className="font-mono-num" style={{ color: "var(--text-primary)" }}>
                    {geminiModel}
                  </strong>
                </p>
              </div>
            </div>

            <Cpu className="w-5 h-5 shrink-0" style={{ color: "var(--accent-emerald)" }} />
          </div>

          {/* Active Model Input & Interactive Grid */}
          <div className="relative z-10 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Identificador do modelo ativo</span>
              <input
                type="text"
                list="gemini-models-list"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="input-modern rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
              <datalist id="gemini-models-list">
                {modelPills.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                Seleção rápida de modelos
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {modelPills.map((modelName) => {
                  const active = geminiModel === modelName;
                  return (
                    <button
                      key={modelName}
                      type="button"
                      onClick={() => setGeminiModel(modelName)}
                      className="font-mono-num text-xs font-semibold px-3 py-2 rounded-xl cursor-pointer transition-all text-left flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: active ? "var(--accent-emerald)" : "var(--bg-card)",
                        color: active ? "var(--accent-emerald-ink)" : "var(--text-secondary)",
                        border: active
                          ? "1px solid var(--accent-emerald)"
                          : "1px solid var(--border-hairline)",
                      }}
                    >
                      <span className="truncate">{modelName}</span>
                      {active && <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-3 pt-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={testing}
              onClick={handleTest}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-55"
              style={{
                backgroundColor: "var(--bg-card)",
                border: "1px solid var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              <RefreshCw className={`w-4 h-4 ${testing ? "animate-spin" : ""}`} />
              <span>{testing ? "Testando..." : "Testar conexão Gemini"}</span>
            </motion.button>
          </div>

          {testError && (
            <div
              className="relative z-10 rounded-2xl p-3.5 text-xs sm:text-sm font-medium"
              style={{
                backgroundColor: "var(--status-danger-bg)",
                color: "var(--status-danger)",
              }}
            >
              {testError}
            </div>
          )}

          {testModels.length > 0 && (
            <div
              className="relative z-10 rounded-2xl p-3.5 flex items-center gap-2 text-xs sm:text-sm font-semibold"
              style={{
                backgroundColor: "var(--status-success-bg)",
                color: "var(--status-success)",
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Conexão validada ({testModels.length} modelos carregados na grade acima).
              </span>
            </div>
          )}
        </section>

        {/* Right Column: Credentials Vault Card */}
        <section className="glass-panel rounded-3xl p-6 sm:p-7 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center"
                style={{
                  backgroundColor: "var(--accent-cobalt-soft)",
                  color: "var(--accent-link)",
                }}
              >
                <Lock className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-lg font-bold">Cofre de Credenciais</h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Armazenamento local seguro em <code>.env</code>.
                </p>
              </div>
            </div>

            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-transform hover:scale-[1.02]"
              style={{
                backgroundColor: "var(--accent-cobalt-soft)",
                color: "var(--accent-link)",
              }}
            >
              <span>Google AI Studio</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div
            className="rounded-2xl p-3.5 flex items-center gap-2.5 text-xs"
            style={{
              backgroundColor: "var(--bg-subtle)",
              border: "1px solid var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: "var(--accent-emerald)" }} />
            <span>
              Suas chaves são gravadas localmente com permissão <code>0600</code> e nunca são
              exibidas completas na interface.
            </span>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span
                className="flex items-center justify-between gap-2"
                style={{ color: "var(--text-secondary)" }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  GEMINI_API_KEY
                </span>
                <small className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {settings?.gemini_configured
                    ? settings.gemini_api_key_masked
                    : "não configurada"}
                </small>
              </span>
              <div className="relative">
                <input
                  type={showGeminiKey ? "text" : "password"}
                  autoComplete="off"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="Cole sua nova chave (vazio mantém atual)"
                  className="input-modern w-full rounded-xl pl-3.5 pr-10 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((v) => !v)}
                  aria-label={showGeminiKey ? "Ocultar chave" : "Mostrar chave"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer"
                  style={{ color: "var(--text-muted)" }}
                >
                  {showGeminiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span style={{ color: "var(--text-secondary)" }}>
                  Análises IA por busca (1–50)
                </span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxAi}
                  onChange={(e) => setMaxAi(Number(e.target.value))}
                  className="input-modern rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span
                  className="flex items-center justify-between gap-2"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <span>GITHUB_TOKEN</span>
                  <small className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {settings?.github_configured ? settings.github_token_masked : "sem token"}
                  </small>
                </span>
                <div className="relative">
                  <input
                    type={showGithubToken ? "text" : "password"}
                    autoComplete="off"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder="ghp_... (opcional)"
                    className="input-modern w-full rounded-xl pl-3.5 pr-10 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGithubToken((v) => !v)}
                    aria-label={showGithubToken ? "Ocultar token" : "Mostrar token"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {showGithubToken ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <motion.button
                type="submit"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                disabled={saving}
                className="btn-shimmer px-5 py-2.5 rounded-full text-sm font-bold cursor-pointer disabled:opacity-55"
              >
                {saving ? "Salvando..." : "Salvar configurações"}
              </motion.button>

              <button
                type="button"
                onClick={onClearGeminiKey}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--status-danger-bg)",
                  color: "var(--status-danger)",
                }}
              >
                <Trash2 className="w-4 h-4" />
                <span>Remover chave</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
