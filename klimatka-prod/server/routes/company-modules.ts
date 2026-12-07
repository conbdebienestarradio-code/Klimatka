import { Router, type Request } from "express";
import type { MeasurementModule } from "../../shared/auth.js";
import {
  companyModuleFromDraft,
  companyModulePrefix,
  companyModuleSchema,
  type CompanyModuleDraft,
} from "../../shared/company-modules.js";
import { requireAdmin } from "../auth-middleware.js";
import { sha256 } from "../supabase.js";

const table = "company_measurement_modules";
const columns = "id,created_at,template_id,name,description,unit,metric_name,emission_scope,factor_value,source_reference,valid_from";
const pageSize = 1000;
const invalidModule = "Revisa los datos del módulo de medición.";
const saveUnavailable = "No se pudo guardar el módulo de medición.";

type ModuleRow = {
  id: string;
  created_at: string;
  template_id: CompanyModuleDraft["templateId"];
  name: string;
  description: string;
  unit: string;
  metric_name: string;
} & (
  | { emission_scope: null; factor_value: null; source_reference: null; valid_from: null }
  | { emission_scope: 1 | 3; factor_value: number; source_reference: string; valid_from: string }
);

function toModule(row: ModuleRow): MeasurementModule {
  return companyModuleFromDraft({
    templateId: row.template_id,
    name: row.name,
    description: row.description,
    unit: row.unit,
    metricName: row.metric_name,
    emission: row.emission_scope === null ? null : {
      scope: row.emission_scope,
      factorValue: row.factor_value,
      sourceReference: row.source_reference,
      validFrom: row.valid_from,
    },
  }, row.id, row.created_at);
}

export async function listCompanyModules(req: Request): Promise<MeasurementModule[]> {
  const client = req.supabaseClient!;
  const companyId = req.auth!.company!.id;
  const modules: MeasurementModule[] = [];
  let afterId: string | undefined;
  for (;;) {
    const query = client.from(table).select(columns).eq("company_id", companyId).order("id").limit(pageSize);
    const { data, error } = await (afterId === undefined ? query : query.gt("id", afterId));
    if (error) throw error;
    if (data.length === 0) return modules;
    for (const row of data) modules.push(toModule(row as ModuleRow));
    afterId = data[data.length - 1].id;
  }
}

export async function loadCompanyModule(req: Request, id: string): Promise<MeasurementModule | undefined> {
  if (!id.startsWith(companyModulePrefix)) return undefined;
  const { data, error } = await req.supabaseClient!.from(table).select(columns)
    .eq("company_id", req.auth!.company!.id).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? toModule(data as ModuleRow) : undefined;
}

export const companyModulesRouter = Router();

companyModulesRouter.get("/", async (req, res) => {
  try {
    res.json(await listCompanyModules(req));
  } catch {
    res.status(503).json({ message: "No se pudieron cargar los módulos de medición de la empresa." });
  }
});

companyModulesRouter.post("/", requireAdmin, async (req, res) => {
  const parsed = companyModuleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: invalidModule });

  const secret = process.env.KLIMATKA_ENVIRONMENT_WRITE_SECRET;
  if (!secret) return res.status(503).json({ message: saveUnavailable });

  try {
    const { templateId, name, description, unit, metricName, emission } = parsed.data;
    const { data, error } = await req.supabaseClient!.rpc("klimatka_environment_create_company_module", {
      p_secret_hash: sha256(secret),
      p_company_id: req.auth!.company!.id,
      p_template_id: templateId,
      p_name: name,
      p_description: description,
      p_unit: unit,
      p_metric_name: metricName,
      p_emission_scope: emission?.scope ?? null,
      p_factor_value: emission?.factorValue ?? null,
      p_source_reference: emission?.sourceReference ?? null,
      p_valid_from: emission?.validFrom ?? null,
    });
    if (error?.code === "23505") return res.status(409).json({ message: "Ya existe un módulo de medición con ese nombre en la empresa." });
    if (error?.code === "42501") return res.status(403).json({ message: "No tienes permiso para crear módulos de medición en esta empresa." });
    if (error?.code === "23502" || error?.code === "23514" || error?.code?.startsWith("22")) {
      return res.status(400).json({ message: invalidModule });
    }
    if (error || !data) return res.status(503).json({ message: saveUnavailable });
    return res.status(201).json(toModule(data as ModuleRow));
  } catch {
    return res.status(503).json({ message: saveUnavailable });
  }
});
