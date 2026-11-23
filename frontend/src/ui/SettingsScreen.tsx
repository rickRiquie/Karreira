import { motion } from "framer-motion";
import { CheckCircle2, KeyRound, Save, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { GeminiModelInfo, PublicSettings } from "../types";

interface SettingsScreenProps {
  settings: PublicSettings | null;
  onSave: (p: {
    gemini_api_key?: string;
    gemini_model?: string;
    github_token?: string;
    max_ai_analyses_per_run?: number;
  }) => Promise<void>;
  onTest: (key: string, model: string) => Promise<GeminiModelInfo[]>;
  onClearKey: () => Promise<void>;
}

const inputCls =
  "w-full rounded-xl px-3.5 py-2.5 text-sm bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] placeholder:text-[var(--k-ink-muted)] focus:border-[var(--k-primary-bright)] outline-none transition-colors";

export function SettingsScreen({ settings, onSave, onTest, onClearKey }: SettingsScreenProps) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [github, setGithub] = useState("");
  const [maxAi, setMaxAi] = useState(12);
  const [models, setModels] = useState<GeminiModelInfo[]>([]);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setModel(settings.gemini_model);
    setMaxAi(settings.max_ai_analyses_per_run);
  }, [settings]);

  const test = async () => {
    setBusy(true);
    setTestMsg(null);
    try {
      const list = await onTest(key.trim(), model.trim());
      setModels(list);
      setTestMsg({ ok: true, text: `Conexão funcionando · ${list.length} modelos disponíveis.` });
    } catch (err) {
      setTestMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      await onSave({
        ...(key.trim() ? { gemini_api_key: key.trim() } : {}),
        ...(github.trim() ? { github_token: github.trim() } : {}),
        gemini_model: model.trim(),
        max_ai_analyses_per_run: maxAi,
      });
      setKey("");
      setGithub("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-5 max-w-3xl mx-auto"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="k-display text-xl sm:text-2xl font-extrabold text-[var(--k-ink)]">
            Configurações
          </h1>
          <p className="text-xs text-[var(--k-ink-muted)] mt-0.5">
            Chaves ficam salvas apenas localmente no arquivo <code>.env</code> do seu computador.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
            settings?.gemini_configured
              ? "bg-[var(--k-primary-soft)] text-[var(--k-primary-ink)]"
              : "bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink-muted)]"
          }`}
        >
          <CheckCircle2 size={13} aria-hidden="true" />
          {settings?.gemini_configured ? "Gemini conectado" : "Modo local"}
        </span>
      </div>

      {/* Gemini */}
      <section aria-labelledby="t-ia" className="k-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="t-ia" className="k-display text-base font-extrabold text-[var(--k-ink)] flex items-center gap-2">
              <Sparkles size={16} className="text-[var(--k-primary-bright)]" aria-hidden="true" />
              Inteligência artificial (Gemini)
            </h2>
            <p className="text-xs text-[var(--k-ink-muted)] mt-1">
              {settings?.gemini_configured
                ? `Chave salva: ${settings.gemini_api_key_masked} · Análise aprofundada e busca no Glassdoor e Indeed liberadas.`
                : "Sem chave: o Karreira usa só a análise local. Ao adicionar a chave, libera leitura aprofundada e busca no Glassdoor e Indeed."}
            </p>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
          Chave da API
          <small className="font-normal text-[var(--k-ink-muted)]">
            Crie grátis no Google AI Studio. Fica só no seu computador, no arquivo .env.
          </small>
          <input
            className={inputCls}
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Cole a chave aqui"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Modelo
            <input
              className={inputCls}
              list="k-models"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
            <datalist id="k-models">
              {models.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.display_name}
                </option>
              ))}
            </datalist>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
            Vagas lidas pela IA em cada busca
            <input
              className={inputCls}
              type="number"
              min={1}
              max={50}
              value={maxAi}
              onChange={(e) => setMaxAi(Number(e.target.value))}
            />
            <small className="font-normal text-[var(--k-ink-muted)]">
              Ajuda a não estourar a cota gratuita
            </small>
          </label>
        </div>

        {testMsg && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
              testMsg.ok
                ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-ink)]"
                : "bg-[var(--k-danger-soft)] border-[var(--k-danger)] text-[var(--k-danger)]"
            }`}
          >
            {testMsg.text}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={test}
            disabled={busy}
            className="px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-60"
          >
            Testar conexão
          </button>
          {settings?.gemini_configured && (
            <button
              type="button"
              onClick={onClearKey}
              disabled={busy}
              className="px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-danger-soft)] border border-transparent text-[var(--k-danger)] hover:border-[var(--k-danger)] disabled:opacity-60"
            >
              <Trash2 size={13} aria-hidden="true" /> Remover chave
            </button>
          )}
        </div>
      </section>

      {/* GitHub */}
      <section aria-labelledby="t-gh" className="k-panel rounded-2xl p-5 sm:p-6 space-y-3">
        <div>
          <h2 id="t-gh" className="k-display text-base font-extrabold text-[var(--k-ink)] flex items-center gap-2">
            <KeyRound size={16} className="text-[var(--k-warm)]" aria-hidden="true" />
            GitHub (opcional)
          </h2>
          <p className="text-xs text-[var(--k-ink-muted)] mt-1">
            {settings?.github_configured
              ? `Token salvo: ${settings.github_token_masked}`
              : "Sem token: funciona, mas com menos buscas por hora."}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--k-ink-2)]">
          Token pessoal
          <input
            className={inputCls}
            type="password"
            autoComplete="off"
            value={github}
            onChange={(e) => setGithub(e.target.value)}
          />
        </label>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
        >
          <Save size={14} aria-hidden="true" /> Salvar configurações
        </button>
      </div>
    </motion.div>
  );
}
