import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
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
    <div className="max-w-4xl mx-auto pt-2 flex flex-col gap-6">
      {/* Gemini AI Status Banner */}
      <section className="glass-panel rounded-3xl p-6 sm:p-7 relative overflow-hidden">
        <div className="hero-grid-pattern absolute inset-0 pointer-events-none opacity-65" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: configured ? "var(--status-success-bg)" : "var(--status-warn-bg)",
                color: configured ? "var(--status-success)" : "var(--status-warn)",
              }}
            >
              {configured && (
                <span
                  className="radar-ping absolute inset-0 rounded-2xl"
                  style={{ backgroundColor: "var(--accent-emerald-soft)" }}
                />
              )}
              <Sparkles className="relative w-6 h-6" />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  Configurações do Gemini & Limites
                </h1>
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
                  {configured ? "Gemini conectado" : "Chave pendente"}
                </span>
              </div>
              <p className="text-xs sm:text-sm mt-1 flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
                <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: "var(--accent-emerald)" }} />
                <span>
                  Chaves gravadas localmente em <code>.env</code> com permissão <code>0600</code>.
                </span>
              </p>
            </div>
          </div>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition-transform hover:scale-[1.02]"
            style={{
              backgroundColor: "var(--accent-cobalt-soft)",
              color: "var(--accent-link)",
            }}
          >
            <span>Google AI Studio</span>
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </div>
      </section>

      {/* Formulário principal */}
      <div className="glass-panel rounded-3xl p-6 sm:p-8 flex flex-col gap-6">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span className="flex items-center justify-between gap-2" style={{ color: "var(--text-secondary)" }}>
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

            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>Modelo Gemini ativo</span>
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
          </div>

          {/* Model Picker Pills */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Seleção rápida de modelo
            </span>
            <div className="flex flex-wrap gap-2">
              {modelPills.map((modelName) => {
                const active = geminiModel === modelName;
                return (
                  <button
                    key={modelName}
                    type="button"
                    onClick={() => setGeminiModel(modelName)}
                    className="font-mono-num text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer transition-all"
                    style={{
                      backgroundColor: active ? "var(--accent-emerald)" : "var(--bg-subtle)",
                      color: active ? "var(--accent-emerald-ink)" : "var(--text-secondary)",
                      border: active
                        ? "1px solid var(--accent-emerald)"
                        : "1px solid var(--border-hairline)",
                    }}
                  >
                    {modelName}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span style={{ color: "var(--text-secondary)" }}>
                Máximo de análises IA por busca (1–50)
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
              <span className="flex items-center justify-between gap-2" style={{ color: "var(--text-secondary)" }}>
                <span>GITHUB_TOKEN (opcional)</span>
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
                  {showGithubToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <motion.button
              type="submit"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              disabled={saving}
              className="btn-shimmer px-5 py-2.5 rounded-full text-sm font-bold cursor-pointer disabled:opacity-55"
            >
              {saving ? "Salvando..." : "Salvar configurações"}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              disabled={testing}
              onClick={handleTest}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-semibold cursor-pointer disabled:opacity-55"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
                color: "var(--text-primary)",
              }}
            >
              <RefreshCw className={`w-4 h-4 ${testing ? "animate-spin" : ""}`} />
              <span>{testing ? "Testando..." : "Testar conexão Gemini"}</span>
            </motion.button>

            <button
              type="button"
              onClick={onClearGeminiKey}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-semibold cursor-pointer ml-auto"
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

        {testError && (
          <div
            className="rounded-2xl p-4 text-sm font-medium"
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
            className="rounded-2xl p-4 flex items-center gap-2 text-sm font-semibold"
            style={{
              backgroundColor: "var(--status-success-bg)",
              color: "var(--status-success)",
            }}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Conexão validada ({testModels.length} modelos disponíveis carregados na seleção
              acima).
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
