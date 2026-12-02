import { describe, it, expect } from "vitest";
import {
  completeInitialSetupIpc,
  createUserIpc,
  getSetupStatusIpc,
  listUsersIpc,
  loginIpc,
  verifyPinIpc,
} from "../../src/services/auth";

describe("Konnexy PDV Core — Autenticação, Primeiro Acesso e RBAC (P0 Hardening)", () => {
  it("deve exigir primeiro acesso e bloquear credencial padrão admin/admin123", async () => {
    const setupBefore = await getSetupStatusIpc();
    expect(setupBefore.requires_initial_setup).toBe(true);

    await expect(loginIpc({ username: "admin", password: "admin123" })).rejects.toThrow(
      /Configuração inicial pendente/
    );

    await expect(
      completeInitialSetupIpc({
        admin_name: "Admin",
        admin_username: "admin",
        admin_password: "admin123",
        admin_pin: "8472",
        company_name: "Loja Comercial",
      })
    ).rejects.toThrow(/Senha padrão ou fraca/);

    await expect(
      completeInitialSetupIpc({
        admin_name: "Admin",
        admin_username: "admin",
        admin_password: "Konnexy#2026Strong",
        admin_pin: "1234",
        company_name: "Loja Comercial",
      })
    ).rejects.toThrow(/PIN padrão\/trivial/);

    const configuredAdmin = await completeInitialSetupIpc({
      admin_name: "Administrador Comercial",
      admin_username: "admin",
      admin_password: "Konnexy#2026Strong",
      admin_pin: "8472",
      company_name: "Loja Comercial Ltda",
    });
    expect(configuredAdmin.username).toBe("admin");
    expect(configuredAdmin.role).toBe("admin");
  });

  it("deve realizar login com sucesso para usuário configurado", async () => {
    const user = await loginIpc({ username: "admin", password: "Konnexy#2026Strong" });
    expect(user.username).toBe("admin");
    expect(user.role).toBe("admin");
    expect(user.active).toBe(true);
  });

  it("deve rejeitar login com senha incorreta", async () => {
    await expect(loginIpc({ username: "admin", password: "senha_errada" })).rejects.toThrow(
      /Usuário ou senha inválidos/
    );
  });

  it("deve verificar PIN exclusivo corretamente", async () => {
    const user = await verifyPinIpc({ pin_code: "8472" });
    expect(user.role).toBe("admin");
  });

  it("deve rejeitar PIN incorreto", async () => {
    await expect(verifyPinIpc({ pin_code: "9999" })).rejects.toThrow(/PIN incorreto/);
  });

  it("deve permitir cadastrar novo operador e listar", async () => {
    const newUser = await createUserIpc({
      name: "Carlos Operador",
      username: "carlos.pdv",
      password: "Carlos#2026Strong",
      role: "cashier",
      pin_code: "4829",
      permissions: ["pos.apply_discount"],
    });

    expect(newUser.name).toBe("Carlos Operador");
    expect(newUser.permissions).toContain("pos.apply_discount");

    const users = await listUsersIpc();
    expect(users.some((u) => u.username === "carlos.pdv")).toBe(true);
  });
});
