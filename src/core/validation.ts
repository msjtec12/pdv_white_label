import { z } from "zod";

export const companySettingsSchema = z.object({
  appName: z.string().min(2, "Nome do aplicativo deve ter no mínimo 2 caracteres"),
  companyName: z.string().min(2, "Razão social deve ter no mínimo 2 caracteres"),
  tradeName: z.string().optional(),
  cnpj: z.string().regex(/^(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})?$/, "CNPJ inválido").optional(),
  ie: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("E-mail inválido").optional().or(z.literal("")),
  primaryColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Cor primária inválida"),
  accentColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Cor de destaque inválida"),
  receiptFooter: z.string().optional(),
});

export type CompanySettingsForm = z.infer<typeof companySettingsSchema>;
