import React, { useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { useWhiteLabel } from "../../white-label/WhiteLabelContext";
import { Card } from "../../design-system/components/Card";
import { Input } from "../../design-system/components/Input";
import { Button } from "../../design-system/components/Button";
import { Store, KeyRound, ShieldAlert, Lock } from "lucide-react";

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const { config } = useWhiteLabel();

  // Sem credenciais pré-preenchidas ou senhas padrão expostas em produção
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      await login({ username: username.trim(), password });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else if (typeof err === "string") {
        setError(err);
      } else {
        setError("Falha na autenticação. Verifique suas credenciais.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-md flex flex-col gap-6">
        {/* Identidade Visual White Label */}
        <div className="flex flex-col items-center text-center gap-2">
          <div className="w-14 h-14 rounded-2xl bg-[var(--primary)] flex items-center justify-center text-white shadow-lg shadow-[var(--primary)]/30">
            <Store className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            {config?.appName || "Konnexy PDV Core"}
          </h1>
          <p className="text-xs text-slate-400">
            {config?.companyName || "Konnexy Automação Comercial"}
          </p>
        </div>

        <Card className="border-slate-800 bg-slate-850 p-6 shadow-2xl">
          <div className="mb-4 text-center">
            <h2 className="text-lg font-bold text-slate-100 flex items-center justify-center gap-2">
              <KeyRound className="w-5 h-5 text-[var(--primary)]" />
              Acesso ao Terminal PDV
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Autenticação local Argon2id no SQLite com controle RBAC
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Input
              label="Nome de Usuário"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Digite seu usuário..."
              autoComplete="username"
              required
              autoFocus
            />

            <Input
              label="Senha"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Digite sua senha..."
              autoComplete="current-password"
              required
            />

            <div className="p-2.5 rounded bg-slate-800/60 border border-slate-700/50 text-[11px] text-slate-400 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Acesso restrito a operadores cadastrados com credenciais exclusivas.</span>
            </div>

            <Button
              type="submit"
              size="lg"
              isLoading={isLoading}
              className="w-full font-bold shadow-md mt-2"
            >
              Entrar no Sistema
            </Button>
          </form>
        </Card>

        <div className="text-center text-[11px] text-slate-500">
          Persistência Offline-First Local • SQLite WAL • Proteção Argon2id
        </div>
      </div>
    </div>
  );
};
