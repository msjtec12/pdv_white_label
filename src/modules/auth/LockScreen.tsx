import React, { useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { Card } from "../../design-system/components/Card";
import { Input } from "../../design-system/components/Input";
import { Button } from "../../design-system/components/Button";
import { Lock, Unlock, LogOut, ShieldAlert } from "lucide-react";

export const LockScreen: React.FC = () => {
  const { currentUser, unlockWithPin, logout } = useAuth();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin) return;
    setError(null);
    setIsLoading(true);

    const ok = await unlockWithPin(pin);
    if (!ok) {
      setError("PIN incorreto ou não autorizado.");
      setPin("");
    }
    setIsLoading(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 select-none">
      <Card className="w-full max-w-sm border-slate-800 bg-slate-900 p-6 shadow-2xl text-center">
        <div className="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center mb-3">
          <Lock className="w-6 h-6" />
        </div>

        <h3 className="text-lg font-bold text-slate-100">Terminal Bloqueado</h3>
        <p className="text-xs text-slate-400 mt-1">
          Operador atual: <strong className="text-slate-200">{currentUser?.name}</strong> ({currentUser?.role})
        </p>

        {error && (
          <div className="mt-3 p-2.5 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-center justify-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleUnlock} className="mt-4 flex flex-col gap-3">
          <Input
            type="password"
            maxLength={6}
            placeholder="Digite o PIN (ex: 1234)..."
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="text-center text-xl tracking-widest h-12"
            autoFocus
          />

          <Button type="submit" size="lg" isLoading={isLoading} className="gap-2 font-bold">
            <Unlock className="w-4 h-4" /> Desbloquear Terminal
          </Button>
        </form>

        <div className="mt-4 pt-3 border-t border-slate-800 flex justify-center">
          <button
            onClick={logout}
            className="text-xs text-slate-400 hover:text-red-400 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Trocar de Operador (Logout)
          </button>
        </div>
      </Card>
    </div>
  );
};
