/** Usuário logado troca a própria senha (confere a senha atual antes). */
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function MinhaSenhaDialog({ onClose }: { onClose: () => void }) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [nova2, setNova2] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (nova.length < 8) {
      toast.error("A nova senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (nova !== nova2) {
      toast.error("As senhas novas não conferem.");
      return;
    }
    setSalvando(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      const email = u.user?.email;
      if (!email) throw new Error("Sessão expirada. Entre novamente.");
      const { error: e1 } = await supabase.auth.signInWithPassword({ email, password: atual });
      if (e1) throw new Error("A senha atual não confere.");
      const { error: e2 } = await supabase.auth.updateUser({ password: nova });
      if (e2) throw new Error(e2.message);
      toast.success("Senha alterada.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar a senha.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Alterar minha senha</DialogTitle>
          <DialogDescription>Mínimo de 8 caracteres.</DialogDescription>
        </DialogHeader>
        <form id="form-minha-senha" onSubmit={salvar} className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground">Senha atual</span>
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={atual}
              onChange={(e) => setAtual(e.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground">Nova senha</span>
            <Input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={nova}
              onChange={(e) => setNova(e.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground">Repita a nova senha</span>
            <Input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={nova2}
              onChange={(e) => setNova2(e.target.value)}
            />
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="form-minha-senha" disabled={salvando}>
            {salvando ? "Salvando…" : "Alterar senha"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
