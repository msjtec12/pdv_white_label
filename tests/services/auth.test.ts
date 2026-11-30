import { describe, it, expect } from "vitest";
import { loginIpc, verifyPinIpc, listUsersIpc, createUserIpc } from "../../src/services/auth";

describe("Konnexy PDV Core — Autenticação e RBAC (Fase 2)", () => {
  it("deve realizar login com sucesso para usuário válido", async () => {
    const user = await loginIpc({ username: "admin", password: "admin123" });
    expect(user.username).toBe("admin");
    expect(user.role).toBe("admin");
    expect(user.active).toBe(true);
  });

  it("deve rejeitar login com senha incorreta", async () => {
    await expect(loginIpc({ username: "admin", password: "senha_errada" })).rejects.toThrow(
      /Usuário ou senha inválidos/
    );
  });

  it("deve verificar PIN corretamente", async () => {
    const user = await verifyPinIpc({ pin_code: "1234" });
    expect(user.role).toBe("admin");
  });

  it("deve rejeitar PIN incorreto", async () => {
    await expect(verifyPinIpc({ pin_code: "9999" })).rejects.toThrow(/PIN incorreto/);
  });

  it("deve permitir cadastrar novo operador e listar", async () => {
    const newUser = await createUserIpc({
      name: "Carlos Operador",
      username: "carlos.pdv",
      password: "123456",
      role: "cashier",
      pin_code: "4321",
      permissions: ["pos.apply_discount"],
    });

    expect(newUser.name).toBe("Carlos Operador");
    expect(newUser.permissions).toContain("pos.apply_discount");

    const users = await listUsersIpc();
    expect(users.some((u) => u.username === "carlos.pdv")).toBe(true);
  });
});
