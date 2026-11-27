import { CheckCircle2, Cpu, ExternalLink, KeyRound, Save, Sparkles, Trash2 } from "lucide-react";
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

export function SettingsScreen({ settings, onSave, onTest, onClearKey }: SettingsScreenProps) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [github, setGithub] = useState("");
  const [maxAi, setMaxAi] = useState(12);
  const [models, setModels] = useState<GeminiModelInfo[]>([]);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClearKey, setConfirmClearKey] = useState(false);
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
      setTestMsg({
        ok: true,
        text: key.trim()
          ? `Conexão funcionando (${list.length} modelos). Clique em "Testar e salvar" ou "Salvar configurações" para gravar.`
          : `Chave atual funcionando · ${list.length} modelos disponíveis.`,
      });
    } catch (err) {
      setTestMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const testAndSave = async () => {
    setBusy(true);
    setTestMsg(null);
    try {
      const list = await onTest(key.trim(), model.trim());
      setModels(list);
      await onSave({
        ...(key.trim() ? { gemini_api_key: key.trim() } : {}),
        ...(github.trim() ? { github_token: github.trim() } : {}),
        gemini_model: model.trim(),
        max_ai_analyses_per_run: maxAi,
      });
      setKey("");
      setGithub("");
      setTestMsg({ ok: true, text: `Conexão validada e chave salva (${list.length} modelos disponíveis).` });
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
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-[1.375rem] font-bold text-[var(--k-ink)] m-0">
            Ajustes e integrações
          </h1>
          <p className="text-xs text-[var(--k-ink-muted)] mt-1 mb-0">
            Suas chaves ficam gravadas apenas neste computador com permissão restrita.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border ${
            settings?.gemini_configured
              ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
              : "bg-[var(--k-surface)] border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
          }`}
        >
          {settings?.gemini_configured ? (
            <CheckCircle2 size={13} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Cpu size={13} strokeWidth={1.85} aria-hidden="true" />
          )}
          {settings?.gemini_configured ? "Gemini conectado" : "Modo local"}
        </span>
      </div>

      {/* Gemini */}
      <section aria-labelledby="t-ia" className="k-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="t-ia" className="text-base font-bold text-[var(--k-ink)] m-0 flex items-center gap-2">
              <Sparkles size={16} strokeWidth={1.9} className="text-[var(--k-primary-text)]" aria-hidden="true" />
              Inteligência artificial (Google Gemini)
            </h2>
            <p className="text-xs text-[var(--k-ink-muted)] m-0 leading-relaxed">
              {settings?.gemini_configured
                ? `Chave ativa (${settings.gemini_api_key_masked}) · Análise semântica, dicas de CV, pitch e busca web liberados.`
                : "Opcional: sem chave, o Karreira pontua vagas localmente. Com uma chave gratuita, destrava resumo, lacunas, pitch e leitura de PDF escaneado."}
            </p>
          </div>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] no-underline shrink-0"
          >
            Criar chave no AI Studio <ExternalLink size={13} strokeWidth={1.9} aria-hidden="true" />
          </a>
        </div>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Chave da API
          <input
            className="k-input k-mono"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={
              settings?.gemini_configured
                ? "Cole uma nova chave apenas se quiser substituir a atual"
                : "Cole sua chave AIza..."
            }
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Modelo preferido
            <input
              className="k-input k-mono"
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

          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
            Vagas analisadas pela IA por busca
            <input
              className="k-input k-mono"
              type="number"
              min={1}
              max={50}
              value={maxAi}
              onChange={(e) => setMaxAi(Number(e.target.value))}
            />
            <small className="font-normal text-[var(--k-ink-muted)]">
              Prioriza as maiores notas locais para preservar a cota gratuita
            </small>
          </label>
        </div>

        {testMsg && (
          <div
            role={testMsg.ok ? "status" : "alert"}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
              testMsg.ok
                ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                : "bg-[var(--k-danger-soft)] border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
            }`}
          >
            {testMsg.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={test}
              disabled={busy || (!key.trim() && !settings?.gemini_configured)}
              className="k-press min-h-10 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-55 disabled:cursor-not-allowed"
            >
              Testar conexão
            </button>
            {key.trim() && (
              <button
                type="button"
                onClick={testAndSave}
                disabled={busy}
                className="k-press min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
              >
                <Save size={14} strokeWidth={1.9} aria-hidden="true" />
                Testar e salvar chave
              </button>
            )}
          </div>

          {settings?.gemini_configured && (
            confirmClearKey ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmClearKey(false)}
                  className="k-press min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink-2)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setConfirmClearKey(false);
                    await onClearKey();
                  }}
                  className="k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
                >
                  Confirmar remoção
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearKey(true)}
                disabled={busy}
                className="k-press min-h-9 px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-danger-soft)] border border-transparent text-[var(--k-danger-text)] hover:border-[var(--k-danger-text)] disabled:opacity-60"
              >
                <Trash2 size={13} strokeWidth={1.85} aria-hidden="true" /> Remover chave
              </button>
            )
          )}
        </div>
      </section>

      {/* GitHub */}
      <section aria-labelledby="t-gh" className="k-panel p-5 sm:p-6 space-y-3">
        <div>
          <h2 id="t-gh" className="text-base font-bold text-[var(--k-ink)] m-0 flex items-center gap-2">
            <KeyRound size={16} strokeWidth={1.85} className="text-[var(--k-warm-text)]" aria-hidden="true" />
            Token do GitHub (opcional)
          </h2>
          <p className="text-xs text-[var(--k-ink-muted)] mt-1 mb-0">
            {settings?.github_configured
              ? `Token ativo (${settings.github_token_masked}) · Limite ampliado na busca de issues de vagas.`
              : "Sem token: a coleta nos repositórios da comunidade funciona normalmente, com limite menor por hora."}
          </p>
        </div>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
          Token pessoal (somente leitura pública)
          <input
            className="k-input k-mono"
            type="password"
            autoComplete="off"
            value={github}
            onChange={(e) => setGithub(e.target.value)}
            placeholder={
              settings?.github_configured
                ? "Cole apenas para substituir o token atual"
                : "ghp_..."
            }
          />
        </label>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="k-press min-h-10 px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer border-0 bg-[var(--k-primary)] text-[var(--k-on-primary)] hover:bg-[var(--k-primary-hover)] disabled:opacity-60"
        >
          <Save size={14} strokeWidth={1.9} aria-hidden="true" /> Salvar configurações
        </button>
      </div>
    </div>
  );
}
