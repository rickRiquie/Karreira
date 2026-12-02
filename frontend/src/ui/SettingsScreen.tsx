import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HelpCircle,
  KeyRound,
  LogIn,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type {
  AgyModelOption,
  AgyModelsResponse,
  AiProviderId,
  AiProviderState,
  AiProviderStatus,
  AiProvidersResponse,
  GeminiModelInfo,
  PublicSettings,
  SettingsPayload,
} from "../types";
import { ModalDialog } from "./Overlay";

interface SettingsScreenProps {
  settings: PublicSettings | null;
  onSave: (p: SettingsPayload) => Promise<void>;
  onTest: (key: string, model: string) => Promise<GeminiModelInfo[]>;
  onClearKey: () => Promise<void>;
  /** GET /api/ai/providers; null/ausente = back-end antigo ou falha (a tela segue funcionando). */
  aiProviders?: AiProvidersResponse | null;
  /** POST /api/ai/providers/test. */
  onTestProvider?: (provider: AiProviderId) => Promise<AiProviderStatus>;
  /** POST /api/reset — apaga vagas, anotações, pacotes, histórico e perfil mantendo .env e .docx. */
  onResetAllData?: () => Promise<void>;
  /** Busca em andamento bloqueia o reset (evita 409). */
  searchRunning?: boolean;
  /** GET /api/ai/providers/agy_cli/models; falha cai na lista fixa AGY_MODELS. */
  loadAgyModels?: () => Promise<AgyModelsResponse>;
}

interface ProviderOption {
  id: AiProviderId;
  title: string;
  subtitle: string;
  /** Para quem os dados vão (aviso de privacidade); vazio no modo local. */
  vendor: string;
}

/** Ordem e textos fixos (arquitetura-ia-multiprovedor.md §7 e arquitetura-provedores-ia-cli.md §6). */
export const PROVIDER_OPTIONS: ProviderOption[] = [
  { id: "local", title: "Modo local", subtitle: "Sem IA · tudo roda neste computador", vendor: "" },
  { id: "gemini_api", title: "Gemini (chave API)", subtitle: "Chave de API do Google AI Studio", vendor: "o Google" },
  { id: "agy_cli", title: "Gemini (assinatura)", subtitle: "Sua conta Google, pela CLI (agy)", vendor: "o Google" },
  { id: "claude_cli", title: "Claude", subtitle: "Sua assinatura, pelo Claude Code instalado", vendor: "a Anthropic" },
  { id: "codex_cli", title: "Codex", subtitle: "Sua assinatura do ChatGPT, pelo Codex CLI", vendor: "a OpenAI" },
];

/* Padrão dos rótulos em todos os provedores: "<Modelo> · <custo>", com custo
 * econômico → equilibrado → mais forte, do mais leve ao mais pesado. */
export const CLAUDE_MODELS = [
  { id: "haiku", label: "Claude Haiku 5.5 · econômico (recomendado)" },
  { id: "sonnet", label: "Claude Sonnet 5.5 · equilibrado" },
  { id: "opus", label: "Claude Opus 5.5 · mais forte" },
];

export const AGY_DEFAULT_MODEL: AgyModelOption = { id: "", label: "Padrão da conta (recomendado)" };

/** Lista usada enquanto a rota carrega ou se ela falhar. */
export const AGY_MODELS: AgyModelOption[] = [
  AGY_DEFAULT_MODEL,
  { id: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium) · econômico" },
  { id: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium) · equilibrado" },
  { id: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium) · mais forte" },
];

export const AGY_MODEL_GONE =
  "O modelo salvo saiu da sua conta e foi trocado pelo padrão da conta. Salve para confirmar.";

/** Família do Gemini 4 → ordem no seletor (mais econômico primeiro) e dica de custo. */
const AGY_FAMILIES: { key: string; hint: string }[] = [
  { key: "hydrogen", hint: "econômico" },
  { key: "neon", hint: "equilibrado" },
  { key: "carbon", hint: "mais forte" },
];
const AGY_EFFORTS = ["low", "medium", "high", "xhigh"];

function agyRank(id: string): [number, number] {
  const low = id.toLowerCase();
  const fam = AGY_FAMILIES.findIndex((f) => low.includes(`-${f.key}`));
  const effort = AGY_EFFORTS.findIndex((e) => low.endsWith(`-${e}`));
  return [fam < 0 ? AGY_FAMILIES.length : fam, effort < 0 ? AGY_EFFORTS.length : effort];
}

function agyLabel(id: string, label: string): string {
  const fam = AGY_FAMILIES.find((f) => id.toLowerCase().includes(`-${f.key}`));
  const base = label.replace(/\s*·.*$/, "").trim() || id;
  return fam?.hint ? `${base} · ${fam.hint}` : base;
}

/** Lista da conta com "Padrão da conta" sempre em primeiro, sem ids repetidos ou vazios,
 *  ordenada do mais econômico (Hydrogen) ao mais forte e com dica de custo no rótulo. */
export function agyOptionsFrom(models: unknown): AgyModelOption[] | null {
  if (!Array.isArray(models)) return null;
  const items: AgyModelOption[] = [];
  const seen = new Set<string>([""]);
  for (const m of models) {
    if (!m || typeof m !== "object") continue;
    const id = typeof (m as AgyModelOption).id === "string" ? (m as AgyModelOption).id.trim() : "";
    if (!id || seen.has(id)) continue;
    const label = typeof (m as AgyModelOption).label === "string" && (m as AgyModelOption).label.trim();
    seen.add(id);
    items.push({ id, label: agyLabel(id, label || id) });
  }
  items.sort((a, b) => {
    const [fa, ea] = agyRank(a.id);
    const [fb, eb] = agyRank(b.id);
    return fa - fb || ea - eb;
  });
  return items.length > 0 ? [AGY_DEFAULT_MODEL, ...items] : null;
}

export const CODEX_MODELS = [
  { id: "", label: "Padrão da conta (recomendado)" },
  { id: "gpt-5.4-mini", label: "GPT-5.4 Mini · econômico" },
  { id: "gpt-5-codex", label: "GPT-5 Codex · equilibrado" },
  { id: "gpt-5.4", label: "GPT-5.4 · mais forte" },
];

const STATE_UI: Record<
  AiProviderState,
  { text: string; Icon: typeof CheckCircle2; tone: string }
> = {
  ready: { text: "Conectado", Icon: CheckCircle2, tone: "text-[var(--k-primary-text)]" },
  not_installed: { text: "Não instalado", Icon: Download, tone: "text-[var(--k-ink-2)]" },
  not_logged_in: { text: "Precisa entrar na conta", Icon: LogIn, tone: "text-[var(--k-warm-text)]" },
  needs_key: { text: "Precisa da chave da Gemini API", Icon: KeyRound, tone: "text-[var(--k-warm-text)]" },
  quota_exhausted: { text: "Cota esgotada", Icon: Clock, tone: "text-[var(--k-warm-text)]" },
  unavailable: { text: "Indisponível", Icon: AlertTriangle, tone: "text-[var(--k-danger-text)]" },
  unknown: { text: "Estado desconhecido", Icon: HelpCircle, tone: "text-[var(--k-ink-muted)]" },
};

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function formatTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Texto do estado (sempre com palavras, nunca só cor). */
export function providerStateText(status: AiProviderStatus): string {
  const base = STATE_UI[status.state]?.text || STATE_UI.unknown.text;
  if (status.state === "ready" && status.plan?.trim()) return `${base} · ${capitalize(status.plan.trim())}`;
  if (status.state === "quota_exhausted") {
    const until = formatTime(status.quota_blocked_until);
    return until ? `${base} · tenta de novo às ${until}` : base;
  }
  return base;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function CopyableCommand({ label, command }: { label: string; command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold text-[var(--k-ink-2)] m-0">{label}</p>
      <div className="flex items-stretch gap-2">
        <code className="k-mono flex-1 min-w-0 whitespace-pre-wrap break-all px-3 py-2 rounded-lg text-xs bg-[var(--k-surface)] border border-[var(--k-border-subtle)] text-[var(--k-ink)]">
          {command}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copiar comando: ${command}`}
          className="k-press min-h-11 min-w-11 px-2.5 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
        >
          <Copy size={13} strokeWidth={1.9} aria-hidden="true" />
          <span aria-hidden="true">{copied ? "Copiado" : "Copiar"}</span>
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {copied ? "Comando copiado" : ""}
      </span>
    </div>
  );
}

export function SettingsScreen({
  settings,
  onSave,
  onTest,
  onClearKey,
  aiProviders = null,
  onTestProvider,
  onResetAllData,
  searchRunning = false,
  loadAgyModels = api.getAgyModels,
}: SettingsScreenProps) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [github, setGithub] = useState("");
  const [maxAi, setMaxAi] = useState(12);
  const [models, setModels] = useState<GeminiModelInfo[]>([]);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClearKey, setConfirmClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState("");
  const cancelResetRef = useRef<HTMLButtonElement | null>(null);

  /* Multi-provedor: só aparece quando o back-end já devolve ai_provider em /api/settings. */
  const multiProvider = typeof settings?.ai_provider === "string";
  const [provider, setProvider] = useState<AiProviderId>("local");
  const [claudeModel, setClaudeModel] = useState("haiku");
  const [agyModel, setAgyModel] = useState("");
  const [agyOptions, setAgyOptions] = useState<AgyModelOption[]>(AGY_MODELS);
  const [agyModelsState, setAgyModelsState] = useState<"idle" | "loading" | "done">("idle");
  const [codexModel, setCodexModel] = useState("");
  const [cliMax, setCliMax] = useState(5);
  const [cliMinScore, setCliMinScore] = useState(50);
  const [testingId, setTestingId] = useState<AiProviderId | null>(null);
  const [focusKeySeq, setFocusKeySeq] = useState(0);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusKeySeq > 0) keyInputRef.current?.focus();
  }, [focusKeySeq]);
  const [providerMsg, setProviderMsg] = useState<
    Partial<Record<AiProviderId, { ok: boolean; text: string }>>
  >({});

  useEffect(() => {
    if (!settings) return;
    setModel(settings.gemini_model);
    setMaxAi(settings.max_ai_analyses_per_run);
    setProvider(settings.ai_provider ?? (settings.gemini_configured ? "gemini_api" : "local"));
    const savedClaude = settings.claude_model || "haiku";
    setClaudeModel(CLAUDE_MODELS.some((m) => m.id === savedClaude) ? savedClaude : "haiku");
    setAgyModel(settings.agy_model ?? "");
    const savedCodex = settings.codex_model ?? "";
    setCodexModel(CODEX_MODELS.some((m) => m.id === savedCodex) ? savedCodex : "");
    setCliMax(settings.ai_cli_max_analyses_per_run ?? 5);
    setCliMinScore(settings.ai_cli_min_local_score ?? 50);
  }, [settings]);

  /* Busca os modelos da conta só quando o Gemini (assinatura) é escolhido; uma vez por tela. */
  const agyRequestedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (provider !== "agy_cli" || agyRequestedRef.current) return;
    agyRequestedRef.current = true;
    setAgyModelsState("loading");
    loadAgyModels()
      .then((res) => {
        if (mountedRef.current) setAgyOptions(agyOptionsFrom(res?.models) ?? AGY_MODELS);
      })
      .catch(() => {
        if (mountedRef.current) setAgyOptions(AGY_MODELS);
      })
      .finally(() => {
        if (mountedRef.current) setAgyModelsState("done");
      });
  }, [provider, loadAgyModels]);

  /* Modelo salvo que saiu da conta: volta para o padrão da conta (sem opção "indisponível"). */
  const [agyModelGone, setAgyModelGone] = useState(false);
  useEffect(() => {
    if (agyModelsState !== "done" || !agyModel) return;
    if (!agyOptions.some((m) => m.id === agyModel)) {
      setAgyModel("");
      setAgyModelGone(true);
    }
  }, [agyModelsState, agyModel, agyOptions]);

  const statusFor = (id: AiProviderId): AiProviderStatus | null => {
    const fromApi = aiProviders?.providers?.find((p) => p.id === id);
    if (fromApi) return fromApi;
    if (id === "gemini_api") {
      return {
        id,
        label: "Gemini",
        kind: "api",
        state: settings?.gemini_configured ? "ready" : "needs_key",
      };
    }
    return null;
  };

  const selected = PROVIDER_OPTIONS.find((o) => o.id === provider) || PROVIDER_OPTIONS[0];
  const isCli = provider === "claude_cli" || provider === "agy_cli" || provider === "codex_cli";

  const aiPayload = (): SettingsPayload =>
    multiProvider
      ? {
          ai_provider: provider,
          claude_model: claudeModel,
          agy_model: agyModel,
          codex_model: codexModel,
          ai_cli_max_analyses_per_run: clampInt(cliMax, 1, 20, 5),
          ai_cli_min_local_score: clampInt(cliMinScore, 0, 100, 50),
        }
      : {};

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
        ...aiPayload(),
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
        ...aiPayload(),
      });
      setKey("");
      setGithub("");
    } finally {
      setBusy(false);
    }
  };

  const testProvider = async (id: AiProviderId, label: string) => {
    if (!onTestProvider) return;
    setTestingId(id);
    setProviderMsg((prev) => ({ ...prev, [id]: { ok: true, text: `Testando ${label}...` } }));
    try {
      const status = await onTestProvider(id);
      const ok = status.state === "ready";
      const detail = !ok && status.last_error?.trim() ? ` ${status.last_error.trim()}` : "";
      setProviderMsg((prev) => ({
        ...prev,
        [id]: {
          ok,
          text: ok
            ? `${status.label || label} respondeu: ${providerStateText(status)}.`
            : `${status.label || label}: ${providerStateText(status)}.${detail}`,
        },
      }));
    } catch (err) {
      setProviderMsg((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          text: `Falha ao testar ${label}: ${err instanceof Error ? err.message : String(err)}`,
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const activeLabel = (() => {
    if (!multiProvider) return settings?.gemini_configured ? "Gemini conectado" : "Modo local";
    const saved = settings?.ai_provider;
    if (!saved || saved === "local") return "Modo local";
    const opt = PROVIDER_OPTIONS.find((o) => o.id === saved);
    const savedStatus = statusFor(saved);
    const unavailable = Boolean(savedStatus && savedStatus.state !== "ready");
    return `IA: ${opt?.title || saved}${unavailable ? " · indisponível" : ""}`;
  })();
  const activeIsAi = activeLabel !== "Modo local";

  /* Bloco da chave Gemini (o mesmo de antes): sozinho no modo legado ou dentro da opção gemini_api. */
  const geminiKeyBlock: ReactNode = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-xs text-[var(--k-ink-muted)] m-0 leading-relaxed flex-1 min-w-[14rem]">
          {settings?.gemini_configured
            ? `Chave ativa (${settings.gemini_api_key_masked}) · Análise semântica, dicas de CV, pitch e busca web liberados.`
            : "Opcional: sem chave, o Karreira pontua vagas localmente. Com uma chave gratuita, destrava resumo, lacunas, pitch e leitura de PDF escaneado."}
        </p>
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
          ref={keyInputRef}
          id="k-gemini-key"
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

        {settings?.gemini_configured &&
          (confirmClearKey ? (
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
          ))}
      </div>
    </>
  );

  const renderProviderCard = (opt: ProviderOption) => {
    const status = statusFor(opt.id);
    const checked = provider === opt.id;
    const stateUi = status ? STATE_UI[status.state] || STATE_UI.unknown : null;
    const stateText =
      opt.id === "local"
        ? "Sempre disponível"
        : status
          ? providerStateText(status)
          : "Estado ainda não verificado";
    const StateIcon = opt.id === "local" ? Cpu : stateUi?.Icon || HelpCircle;
    const stateTone =
      opt.id === "local" ? "text-[var(--k-ink-muted)]" : stateUi?.tone || "text-[var(--k-ink-muted)]";
    const inputId = `k-ai-provider-${opt.id}`;
    const descId = `${inputId}-desc`;
    const msg = providerMsg[opt.id];
    const canTest = Boolean(onTestProvider) && opt.id !== "local";
    /* Sem o programa instalado, testar não adianta e não gasta cota: botão desabilitado com motivo. */
    const notInstalled = status?.state === "not_installed";
    const testReasonId = `${inputId}-test-reason`;

    return (
      <li
        key={opt.id}
        data-provider={opt.id}
        className={`rounded-xl border p-4 flex flex-col gap-3.5 ${
          checked
            ? "bg-[var(--k-surface-2)] border-[var(--k-border-strong)]"
            : "bg-[var(--k-surface)] border-[var(--k-border-subtle)]"
        }`}
      >
        <label htmlFor={inputId} className="flex items-start gap-3 min-h-11 cursor-pointer">
          <input
            id={inputId}
            type="radio"
            name="k-ai-provider"
            value={opt.id}
            checked={checked}
            aria-describedby={descId}
            onChange={() => setProvider(opt.id)}
            className="mt-0.5 w-[1.125rem] h-[1.125rem] shrink-0 accent-[var(--k-primary)] cursor-[inherit]"
          />
          <span className="flex-1 min-w-0 flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-bold text-[var(--k-ink)]">{opt.title}</span>
            </span>
            <span id={descId} className="block text-xs text-[var(--k-ink-muted)] leading-relaxed">
              {opt.subtitle}
              {" · "}
              <span className={`inline-flex items-center gap-1 font-semibold ${stateTone}`} data-provider-state>
                <StateIcon size={12} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
                {stateText}
              </span>
              {status?.version ? ` · versão ${status.version}` : ""}
            </span>
          </span>
        </label>

        {status?.notice?.trim() && (
          <p className="text-xs text-[var(--k-warm-text)] m-0 leading-relaxed">{status.notice.trim()}</p>
        )}
        {status && status.state !== "ready" && status.last_error?.trim() && (
          <p className="text-xs text-[var(--k-ink-2)] m-0 leading-relaxed">{status.last_error.trim()}</p>
        )}
        {status?.state === "needs_key" && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-[var(--k-ink-2)] m-0">
              Cole sua chave do Google AI Studio no campo “Chave da API”.
            </p>
            <button
              type="button"
              onClick={() => {
                setProvider("gemini_api");
                setFocusKeySeq((n) => n + 1);
              }}
              className="k-press min-h-11 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)]"
            >
              <KeyRound size={13} strokeWidth={1.9} aria-hidden="true" />
              Ir para o campo da chave
            </button>
          </div>
        )}
        {status?.kind !== "api" && status?.state === "not_installed" && status.install_hint?.trim() && (
          <CopyableCommand label="Para instalar, rode no terminal:" command={status.install_hint.trim()} />
        )}
        {status?.kind !== "api" && status?.state === "not_logged_in" && status.login_hint?.trim() && (
          <CopyableCommand label="Para entrar na sua conta, rode no terminal:" command={status.login_hint.trim()} />
        )}

        {canTest && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-0.5">
            <button
              type="button"
              onClick={() => void testProvider(opt.id, opt.title)}
              disabled={testingId !== null || notInstalled}
              aria-describedby={
                notInstalled ? testReasonId : opt.id !== "gemini_api" ? `${inputId}-quota` : undefined
              }
              className={`k-press min-h-11 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:bg-[var(--k-surface-hover)] disabled:opacity-55 disabled:cursor-not-allowed ${
                testingId === opt.id ? "k-shimmer" : ""
              }`}
            >
              {testingId === opt.id ? "Testando..." : `Testar agora`}
              <span className="sr-only">{` ${opt.title}`}</span>
            </button>
            {notInstalled ? (
              <small id={testReasonId} className="text-xs text-[var(--k-ink-2)]">
                {`${status?.label || opt.title} não está instalado neste computador. Instale e depois teste.`}
              </small>
            ) : opt.id !== "gemini_api" && (
              <small id={`${inputId}-quota`} className="text-xs text-[var(--k-ink-muted)]">
                Faz uma chamada curta e consome um pouco da cota da sua assinatura.
              </small>
            )}
          </div>
        )}
        {canTest && (
          <div
            role="status"
            aria-live="polite"
            data-provider-test={opt.id}
            className={
              msg
                ? `px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
                    msg.ok
                      ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
                      : "bg-[var(--k-danger-soft)] border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
                  }`
                : "sr-only"
            }
          >
            {msg?.text || ""}
          </div>
        )}
      </li>
    );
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
          data-ai-active-pill
          className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border ${
            activeIsAi
              ? "bg-[var(--k-primary-soft)] border-[var(--k-border-strong)] text-[var(--k-primary-text)]"
              : "bg-[var(--k-surface)] border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
          }`}
        >
          {activeIsAi ? (
            <CheckCircle2 size={13} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Cpu size={13} strokeWidth={1.85} aria-hidden="true" />
          )}
          {activeLabel}
        </span>
      </div>

      {multiProvider ? (
        <section aria-labelledby="t-ia" className="k-panel p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <h2 id="t-ia" className="text-base font-bold text-[var(--k-ink)] m-0 flex items-center gap-2">
              <Sparkles size={16} strokeWidth={1.9} className="text-[var(--k-primary-text)]" aria-hidden="true" />
              Inteligência artificial
            </h2>
            <p className="text-xs text-[var(--k-ink-muted)] m-0 leading-relaxed max-w-[65ch]">
              A IA é opcional: sem ela, tudo funciona no modo local. Se você já usa Claude, Gemini ou Codex por
              assinatura, o Karreira usa a ferramenta instalada e logada neste computador, sem colar chave. A cota é a
              mesma da sua assinatura.
            </p>
          </div>

          <fieldset className="border-0 p-0 m-0 min-w-0">
            <legend className="text-xs font-semibold text-[var(--k-ink-2)] mb-2.5">Qual IA o Karreira usa</legend>
            <ul className="list-none p-0 m-0 flex flex-col gap-3">{PROVIDER_OPTIONS.map(renderProviderCard)}</ul>
          </fieldset>

          {selected.vendor && (
            <p
              data-ai-privacy
              className="flex items-start gap-2 m-0 px-3.5 py-2.5 rounded-xl text-xs leading-relaxed bg-[var(--k-surface-2)] border border-[var(--k-border-subtle)] text-[var(--k-ink-2)]"
            >
              <ShieldCheck size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-0.5" />
              <span>
                Privacidade: o currículo e o texto das vagas vão para {selected.vendor}
                {isCli ? " pela sua conta" : " pela sua chave"}. Nada disso acontece no modo local.
              </span>
            </p>
          )}

          {provider === "gemini_api" && (
            <div className="space-y-4 pt-1" data-gemini-key-block>
              {geminiKeyBlock}
            </div>
          )}

          {isCli && (
            <div className="space-y-3">
              {provider === "claude_cli" && (
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)] min-w-0 max-w-[22rem]">
                  <label htmlFor="k-claude-model">Modelo do Claude</label>
                  <select
                    id="k-claude-model"
                    className="k-select w-full"
                    value={claudeModel}
                    aria-describedby="k-claude-model-hint"
                    onChange={(e) => setClaudeModel(e.target.value)}
                  >
                    {CLAUDE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <small id="k-claude-model-hint" className="text-xs font-normal text-[var(--k-ink-muted)]">
                    Haiku gasta menos cota; Opus, mais
                  </small>
                </div>
              )}
              {provider === "agy_cli" && (
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)] min-w-0 max-w-[22rem]">
                  <label htmlFor="k-agy-model">Modelo do Gemini</label>
                  <select
                    id="k-agy-model"
                    className="k-select w-full"
                    value={agyModel}
                    aria-describedby={agyModelGone ? "k-agy-model-gone k-agy-model-hint" : "k-agy-model-hint"}
                    aria-busy={agyModelsState === "loading" || undefined}
                    onChange={(e) => {
                      setAgyModel(e.target.value);
                      setAgyModelGone(false);
                    }}
                  >
                    {agyOptions.map((m) => (
                      <option key={m.id || "default"} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {agyModelGone && (
                    <p
                      id="k-agy-model-gone"
                      role="status"
                      data-agy-model-gone
                      className="m-0 inline-flex items-start gap-1.5 text-xs font-semibold text-[var(--k-danger-text)]"
                    >
                      <AlertTriangle size={14} strokeWidth={1.9} aria-hidden="true" className="shrink-0 mt-px" />
                      {AGY_MODEL_GONE}
                    </p>
                  )}
                  <small id="k-agy-model-hint" className="text-xs font-normal text-[var(--k-ink-muted)]">
                    Deixe no padrão da conta para evitar falhas quando os modelos mudarem
                  </small>
                </div>
              )}
              {provider === "codex_cli" && (
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)] min-w-0 max-w-[22rem]">
                  <label htmlFor="k-codex-model">Modelo do Codex</label>
                  <select
                    id="k-codex-model"
                    className="k-select w-full"
                    value={codexModel}
                    aria-describedby="k-codex-model-hint"
                    onChange={(e) => setCodexModel(e.target.value)}
                  >
                    {CODEX_MODELS.map((m) => (
                      <option key={m.id || "default"} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <small id="k-codex-model-hint" className="text-xs font-normal text-[var(--k-ink-muted)]">
                    Deixe no padrão da conta para evitar falhas quando os modelos mudarem
                  </small>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
                <label htmlFor="k-ai-cli-max">Máx. de vagas analisadas por busca</label>
                <input
                  id="k-ai-cli-max"
                  className="k-input k-mono"
                  type="number"
                  min={1}
                  max={20}
                  value={cliMax}
                  aria-describedby="k-ai-cli-max-hint"
                  onChange={(e) => setCliMax(Number(e.target.value))}
                />
                <small id="k-ai-cli-max-hint" className="text-xs font-normal text-[var(--k-ink-muted)]">
                  De 1 a 20 · poupa a cota
                </small>
              </div>
              <div className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--k-ink-2)]">
                <label htmlFor="k-ai-cli-min">Nota local mínima para analisar</label>
                <input
                  id="k-ai-cli-min"
                  className="k-input k-mono"
                  type="number"
                  min={0}
                  max={100}
                  value={cliMinScore}
                  aria-describedby="k-ai-cli-min-hint"
                  onChange={(e) => setCliMinScore(Number(e.target.value))}
                />
                <small id="k-ai-cli-min-hint" className="text-xs font-normal text-[var(--k-ink-muted)]">
                  De 0 a 100 · só vagas com nota local a partir disso
                </small>
              </div>
              </div>
            </div>
          )}

          {provider !== "gemini_api" && (
            <p className="text-xs text-[var(--k-ink-muted)] m-0">
              Busca web com IA: só com chave da Gemini API.
            </p>
          )}
        </section>
      ) : (
        <section aria-labelledby="t-ia" className="k-panel p-5 sm:p-6 space-y-4">
          <h2 id="t-ia" className="text-base font-bold text-[var(--k-ink)] m-0 flex items-center gap-2">
            <Sparkles size={16} strokeWidth={1.9} className="text-[var(--k-primary-text)]" aria-hidden="true" />
            Inteligência artificial (Google Gemini)
          </h2>
          {geminiKeyBlock}
        </section>
      )}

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

      {/* Recomeçar do zero */}
      {onResetAllData && (
        <section
          aria-labelledby="t-reset"
          className="k-panel p-5 sm:p-6 flex flex-col gap-3.5 border-[var(--k-border-subtle)]"
        >
          <div className="flex flex-col gap-1.5">
            <h2
              id="t-reset"
              className="text-base font-bold text-[var(--k-ink)] m-0 flex items-center gap-2"
            >
              <RotateCcw
                size={16}
                strokeWidth={1.9}
                className="text-[var(--k-danger-text)]"
                aria-hidden="true"
              />
              Recomeçar do zero
            </h2>
            <p className="text-xs text-[var(--k-ink-2)] m-0 leading-relaxed max-w-[65ch]">
              <strong>Apaga:</strong> todas as vagas, anotações, pacotes de candidatura, histórico
              de buscas e seu perfil.
            </p>
            <p className="text-xs text-[var(--k-ink-muted)] m-0 leading-relaxed max-w-[65ch]">
              <strong>Mantém:</strong> suas chaves de API, a escolha de IA e arquivos{" "}
              <code className="k-mono">.docx</code> já exportados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={searchRunning || resetting}
              aria-describedby={searchRunning ? "k-reset-busy-hint" : undefined}
              onClick={() => {
                setResetError("");
                setResetDialogOpen(true);
              }}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)] disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
              Apagar dados e recomeçar
            </button>
            {searchRunning && (
              <small id="k-reset-busy-hint" className="text-xs text-[var(--k-ink-muted)]">
                Aguarde a busca terminar para apagar os dados.
              </small>
            )}
          </div>
        </section>
      )}

      <ModalDialog
        open={resetDialogOpen}
        onClose={() => {
          if (resetting) return;
          setResetDialogOpen(false);
          setResetError("");
        }}
        role="alertdialog"
        ariaLabelledBy="t-reset-confirm"
        ariaDescribedBy="d-reset-confirm"
        maxWidthClass="sm:max-w-md"
        initialFocusRef={cancelResetRef}
      >
        <div className="p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 id="t-reset-confirm" className="text-lg font-bold text-[var(--k-ink)] m-0">
              Apagar dados e recomeçar?
            </h2>
            <p id="d-reset-confirm" className="text-sm text-[var(--k-ink-2)] m-0 leading-relaxed">
              Esta ação não pode ser desfeita. Todas as vagas, anotações, pacotes de candidatura,
              histórico de buscas e seu perfil serão apagados. Suas chaves de API, a escolha de IA
              e os arquivos <code className="k-mono">.docx</code> já exportados serão mantidos.
            </p>
          </div>

          {resetError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border bg-[var(--k-danger-soft)] border-[var(--k-danger-text)] text-[var(--k-danger-text)]"
            >
              {resetError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              ref={cancelResetRef}
              type="button"
              disabled={resetting}
              onClick={() => {
                setResetDialogOpen(false);
                setResetError("");
              }}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer bg-[var(--k-surface-2)] border border-[var(--k-border-control)] text-[var(--k-ink)] hover:border-[var(--k-border-strong)] disabled:opacity-55"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={async () => {
                if (!onResetAllData) return;
                setResetting(true);
                setResetError("");
                try {
                  await onResetAllData();
                  setResetDialogOpen(false);
                } catch (err) {
                  setResetError(err instanceof Error ? err.message : String(err));
                } finally {
                  setResetting(false);
                }
              }}
              className="k-press min-h-11 sm:min-h-10 px-4 py-2 rounded-full text-xs font-bold cursor-pointer bg-[var(--k-danger-soft)] border border-[var(--k-danger-text)] text-[var(--k-danger-text)] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {resetting ? "Apagando…" : "Sim, apagar dados"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
