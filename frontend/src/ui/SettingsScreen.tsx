import { useEffect, useState } from "react";
import type { GeminiModelInfo, PublicSettings } from "../types";

interface SettingsScreenProps {
  settings: PublicSettings | null;
  onSave: (p: { gemini_api_key?: string; gemini_model?: string; github_token?: string; max_ai_analyses_per_run?: number }) => Promise<void>;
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
    <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 820 }}>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Configurações</h1>

      <section className="k-card" style={{ padding: 22, display: "flex", flexDirection: "column", gap: 14 }} aria-labelledby="t-ia">
        <h2 id="t-ia" style={{ fontSize: 17, fontWeight: 800 }}>Inteligência artificial (Gemini)</h2>
        <p className="k-muted" style={{ margin: 0 }}>
          {settings?.gemini_configured ? `Chave salva: ${settings.gemini_api_key_masked}` : "Sem chave: o Karreira usa só a análise local, mais simples."}
        </p>
        <label className="k-field">
          Chave da API
          <small>Crie grátis no Google AI Studio. Fica só no seu computador, no arquivo .env.</small>
          <input className="k-input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Cole a chave aqui" />
        </label>
        <label className="k-field">
          Modelo
          <input className="k-input" list="k-models" value={model} onChange={(e) => setModel(e.target.value)} />
          <datalist id="k-models">
            {models.map((m) => (
              <option key={m.name} value={m.name}>{m.display_name}</option>
            ))}
          </datalist>
        </label>
        <label className="k-field">
          Vagas lidas pela IA em cada busca
          <small>Ajuda a não estourar a cota gratuita</small>
          <input className="k-input" type="number" min={1} max={50} value={maxAi} onChange={(e) => setMaxAi(Number(e.target.value))} style={{ width: 100 }} />
        </label>
        {testMsg && <div className={`k-feedback${testMsg.ok ? "" : " error"}`}>{testMsg.text}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="button" className="k-btn" onClick={test} disabled={busy}>Testar conexão</button>
          {settings?.gemini_configured && (
            <button type="button" className="k-btn" onClick={onClearKey} disabled={busy}>Remover chave</button>
          )}
        </div>
      </section>

      <section className="k-card" style={{ padding: 22, display: "flex", flexDirection: "column", gap: 14 }} aria-labelledby="t-gh">
        <h2 id="t-gh" style={{ fontSize: 17, fontWeight: 800 }}>GitHub (opcional)</h2>
        <p className="k-muted" style={{ margin: 0 }}>
          {settings?.github_configured ? `Token salvo: ${settings.github_token_masked}` : "Sem token: funciona, mas com menos buscas por hora."}
        </p>
        <label className="k-field">
          Token pessoal
          <input className="k-input" type="password" autoComplete="off" value={github} onChange={(e) => setGithub(e.target.value)} />
        </label>
      </section>

      <div>
        <button type="button" className="k-btn primary" onClick={save} disabled={busy}>Salvar configurações</button>
      </div>
    </div>
  );
}
