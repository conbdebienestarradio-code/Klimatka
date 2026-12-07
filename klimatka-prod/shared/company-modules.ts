import { z } from "zod";
import type { MeasurementModule } from "./auth.js";
import type { EnvironmentalInput } from "./environment.js";

export const companyModulePrefix = "company-module-";
export const companyModuleTemplates = [
  { id: "business-travel", name: "Viajes de trabajo", description: "Mide viajes en medios que la empresa no opera: avión, tren, bus, taxi o vehículo alquilado. Crea un módulo distinto por medio o factor. No incluyas combustible de la flota propia.", metricName: "Distancia recorrida por pasajeros", unit: "pasajero·km", detailLabel: "Medio de transporte y trayecto", suggestedScope: 3 },
  { id: "commuting", name: "Traslados del personal", description: "Registra los desplazamientos entre el hogar y el trabajo. Multiplica la distancia por el número de personas que la recorren y separa los medios de transporte.", metricName: "Distancia de traslados", unit: "pasajero·km", detailLabel: "Medio de transporte y cobertura de la medición", suggestedScope: 3 },
  { id: "freight", name: "Transporte de mercancías", description: "Mide el transporte contratado a terceros. Multiplica las toneladas transportadas por los kilómetros recorridos y separa los medios de transporte.", metricName: "Carga transportada por distancia", unit: "t·km", detailLabel: "Medio, tipo de carga y trayecto", suggestedScope: 3 },
  { id: "purchases", name: "Compras de bienes y servicios", description: "Agrupa compras por tipo de producto o servicio. Usa una unidad física o, si el factor es monetario, el código de moneda y la base de precios del factor. Excluye compras ya medidas en otro módulo.", metricName: "Cantidad de bienes o servicios comprados", unit: "kg", detailLabel: "Tipo de bien o servicio y proveedor", suggestedScope: 3 },
  { id: "water-reuse", name: "Reutilización de agua", description: "Sigue volúmenes reutilizados por proceso o destino. Úsalo para seguimientos separados del consumo y evita repetir el volumen ya informado en Agua.", metricName: "Volumen de agua reutilizada", unit: "m³", detailLabel: "Origen y destino del agua reutilizada", suggestedScope: null },
  { id: "water-discharge", name: "Vertidos de agua", description: "Mide el volumen descargado por punto de vertido y destino. Evita repetir volúmenes ya informados en el módulo Agua.", metricName: "Volumen de agua vertida", unit: "m³", detailLabel: "Punto de descarga, destino o tratamiento", suggestedScope: null },
  { id: "water-quality", name: "Calidad de agua y efluentes", description: "Sigue un parámetro por módulo, por ejemplo DBO, DQO o sólidos suspendidos. Conserva como respaldo el informe de laboratorio.", metricName: "Concentración del parámetro medido", unit: "mg/L", detailLabel: "Parámetro y punto de muestreo", suggestedScope: null },
] as const;

export const companyModuleSchema = z.object({
  templateId: z.enum([...companyModuleTemplates.map(({ id }) => id), "custom"] as const),
  name: z.string().trim().min(2, "Escribe el nombre del módulo.").max(120),
  description: z.string().trim().max(500),
  unit: z.string().trim().min(1, "Indica la unidad de medida.").max(40),
  metricName: z.string().trim().min(1, "Indica qué quieres medir.").max(80),
  emission: z.object({
    scope: z.union([z.literal(1), z.literal(3)]),
    factorValue: z.number().nonnegative().max(1e12),
    sourceReference: z.string().trim().min(5, "Indica la fuente, el año y la región aplicable del factor.").max(500),
    validFrom: z.iso.date().refine((date) => date.slice(-3) === "-01" && !date.startsWith("0000"), "Selecciona un mes de inicio válido."),
  }).nullable(),
}).refine(({ templateId, emission }) => !emission || templateId === "custom" || companyModuleTemplates.find(({ id }) => id === templateId)?.suggestedScope === emission.scope, {
  message: "El alcance de GEI no corresponde a esta plantilla.",
  path: ["emission", "scope"],
});

export type CompanyModuleDraft = z.infer<typeof companyModuleSchema>;

export function applicableCompanyFactor(module: MeasurementModule | undefined, period: string) {
  const version = module?.currentVersion;
  return module?.companyTemplateId && version && version.emissionScope && version.factorValue !== null && version.sourceReference.trim() && version.validFrom <= `${period}-01` ? version : null;
}

export function companyModuleActivityError(input: EnvironmentalInput, module?: MeasurementModule) {
  if (!module || module.id !== input.subcategory || !module.companyTemplateId) return "El módulo seleccionado no está disponible para esta empresa.";
  if (module.unit !== input.activityUnit) return "La unidad no coincide con la definida para este módulo.";
  const template = companyModuleTemplates.find(({ id }) => id === module.companyTemplateId);
  if (template && !input.moduleDetails?.trim()) return `Completa el detalle de la medición: ${template.detailLabel.toLocaleLowerCase("es")}.`;
  const factor = applicableCompanyFactor(module, input.reportingPeriod);
  if (factor && !input.moduleNotDuplicated) return "Confirma que esta actividad no está incluida en otro registro de GEI.";
  if (factor && !Number.isFinite(input.activityValue * factor.factorValue)) return "El resultado excede el rango admitido. Revisa la cantidad y el factor.";
}

export function companyModuleFromDraft(draft: CompanyModuleDraft, id: string, createdAt: string): MeasurementModule {
  const { name, description, unit, metricName, templateId, emission } = draft;
  return {
    id, code: id, name, description, unit, metricName, active: true, companyTemplateId: templateId,
    currentVersion: {
      id, moduleId: id, version: 1, name, description, unit, metricName, createdAt, status: "VIGENTE",
      factorValue: emission?.factorValue ?? null,
      factorUnit: emission ? `kgCO₂e/${unit}` : "",
      sourceReference: emission?.sourceReference ?? "",
      validFrom: emission?.validFrom ?? "0001-01-01",
      ...(emission ? { emissionScope: emission.scope } : {}),
    },
  };
}
