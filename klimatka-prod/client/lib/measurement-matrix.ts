import writeXlsxFile, { type CellObject, type Row } from "write-excel-file/browser";
import { activityCategories, type ActivityCategory, type CalculationResult, type EnvironmentalInput } from "@shared/environment";

type CatalogEntry = { code: string; name: string; unit?: string };
type MeasurementCatalog = {
  fuels: CatalogEntry[];
  water: CatalogEntry[];
  wasteDestinations: CatalogEntry[];
  materials: CatalogEntry[];
  packaging: CatalogEntry[];
  refrigerants: CatalogEntry[];
  modules: { id: string; name: string; unit: string }[];
};
type MatrixData = { companyName: string; periodLabel: string; runs: CalculationResult[] };
type MatrixValue = string | number | Date | null | undefined;
type Column = {
  label: string;
  width: number;
  type?: DateConstructor | NumberConstructor;
  format?: string;
};

const indicators = {
  ELECTRICITY: { sheet: "Electricidad", name: "Consumo de electricidad", unit: "kWh" },
  FUEL: { sheet: "Combustibles", name: "Consumo de combustible", unit: "Litros (L)" },
  WATER: { sheet: "Agua", name: "Consumo de agua", unit: "m³" },
  WASTE: { sheet: "Residuos", name: "Residuos generados", unit: "kg" },
  MATERIAL: { sheet: "Materiales", name: "Materiales utilizados", unit: "kg" },
  PACKAGING: { sheet: "Empaques", name: "Empaques utilizados", unit: "Unidades" },
  REFRIGERANT: { sheet: "Refrigerantes", name: "Refrigerante liberado", unit: "kg" },
  AIR: { sheet: "Emisiones al aire", name: "Emisiones al aire", unit: "kg" },
  AI: { sheet: "Inteligencia artificial", name: "Uso de inteligencia artificial", unit: "Solicitudes" },
  INTERNET: { sheet: "Internet", name: "Tráfico de internet", unit: "GB" },
  CUSTOM: { sheet: "Personalizados", name: "Indicador personalizado", unit: "" },
} satisfies Record<ActivityCategory, { sheet: string; name: string; unit: string }>;

const details: Partial<Record<ActivityCategory, Record<string, string>>> = {
  ELECTRICITY: { LOCATION_BASED: "Electricidad de la red", MARKET_BASED: "Electricidad con factor contractual" },
  AIR: { CO2: "Dióxido de carbono (CO₂)", CH4: "Metano (CH₄)", N2O: "Óxido nitroso (N₂O)", PM10: "Material particulado (PM10)", NOX: "Óxidos de nitrógeno (NOx)", SOX: "Óxidos de azufre (SOx)", VOC: "Compuestos orgánicos volátiles" },
  AI: { GENERATIVE: "IA generativa", PREDICTIVE: "IA predictiva o analítica", OTHER: "Otro uso de IA", USAGE_REPORTED: "Uso informado" },
  INTERNET: { FIXED: "Conexión fija", MOBILE: "Conexión móvil", SATELLITE: "Conexión satelital", OTHER: "Otro tipo de conexión", TRAFFIC_REPORTED: "Tráfico informado" },
};
const sources: Record<EnvironmentalInput["sourceType"], string> = {
  FACTURA_COMERCIAL: "Factura comercial",
  MEDICION_DIRECTA: "Medición directa",
  REGISTRO_OPERATIVO: "Registro operativo",
  ESTIMACION: "Estimación",
};
const places = new Map([["VE", "Venezuela"], ["CO", "Colombia"], ["US-CAMX", "Estados Unidos · California"]]);
const units = new Map([["liter", "Litros (L)"], ["L", "Litros (L)"], ["m3", "m³"], ["unit", "Unidades"], ["t", "Toneladas (t)"], ["solicitudes", "Solicitudes"]]);
const number = { type: Number, format: "#,##0.00######" } as const;
const integer = { type: Number, format: "#,##0" } as const;
const periodColumn = { label: "Mes y año", width: 16, type: Date, format: "mm/yyyy" } as const;
const facilityColumn = { label: "Sede o instalación", width: 24 };
const referenceColumn = { label: "Documento de respaldo", width: 28 };
const mainColumns: Column[] = [
  { label: "Indicador ambiental", width: 27 }, { label: "Tipo o detalle", width: 29 },
  { label: "Cantidad medida", width: 14, ...number }, { label: "Unidad", width: 15 },
  periodColumn, facilityColumn, { label: "País o región", width: 19 },
  { label: "Tipo de fuente", width: 20 }, referenceColumn,
];
const resultColumns: Column[] = [
  { label: "Emisiones (tCO₂e)", width: 17, ...number }, { label: "Calidad del dato", width: 17 },
  { label: "Estado de las emisiones", width: 29 },
];
const baseStyle = { fontFamily: "Calibri", fontSize: 11, alignVertical: "center" } as const;
const forest = "#183f34";
const evergreen = "#2d7459";
const slate = "#355569";
const entry = "#956021";

function band(value: string, size: number, style: Omit<CellObject, "value" | "columnSpan">): Row {
  return [{ ...baseStyle, indent: 1, value, columnSpan: size, ...style }, ...Array<null>(size - 1).fill(null)];
}

function tableSheet(
  name: string, title: string, subtitle: string, columns: Column[], rows: MatrixValue[][],
  groups: { label: string; size: number; color: string }[], isTemplate: boolean,
) {
  const width = columns.length;
  const accents = groups.flatMap(({ size, color }) => Array<string>(size).fill(color));
  const data: Row[] = [
    band("KLIMATKA  /  INTELIGENCIA AMBIENTAL", width, { height: 23, backgroundColor: forest, textColor: "#d3e79e", fontWeight: "bold" }),
    band(title, width, { height: 36, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band(subtitle, width, { height: 28, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    groups.flatMap(({ label, size, color }) => band(label, size, { height: 24, backgroundColor: color, textColor: "#ffffff", fontWeight: "bold" })),
    columns.map(({ label }, index) => ({
      ...baseStyle, value: label, height: 30, wrap: true, indent: 1, fontWeight: "bold", textColor: forest,
      backgroundColor: accents[index] === slate ? "#e5edf3" : accents[index] === entry ? "#f5e6c9" : "#dceee2",
    })),
    ...rows.map((row, rowIndex) => columns.map(({ type, format }, index): CellObject => {
      const value = row[index] ?? undefined;
      const needsInput = isTemplate && value === undefined;
      return {
        ...baseStyle,
        value,
        type: typeof value === "string" ? String : type,
        format: typeof value === "string" ? undefined : type === Number && Number.isInteger(value) ? integer.format : format,
        backgroundColor: needsInput ? "#fff6df" : accents[index] === slate
          ? (rowIndex % 2 ? "#eaf0f5" : "#f5f8fa")
          : (rowIndex % 2 ? "#eaf5ee" : "#f7faf8"),
        textColor: "#20392d",
        fontWeight: index === 0 ? "bold" : undefined,
        align: type === Number && typeof value !== "string" ? "right" : "left",
        indent: 1,
        bottomBorderStyle: "thin",
        bottomBorderColor: needsInput ? "#ead7ab" : "#d1ded6",
        rightBorderStyle: "thin",
        rightBorderColor: needsInput ? "#ead7ab" : "#d1ded6",
        height: 33,
        wrap: true,
      };
    })),
  ];
  if (!rows.length) {
    data.push(band("Sin mediciones en este módulo para el período seleccionado.", width, {
      height: 33, backgroundColor: "#f0f7f2", textColor: forest, fontWeight: "bold",
    }));
  }

  return { sheet: name, data, columns: columns.map(({ width }) => ({ width })), stickyRowsCount: 5, showGridLines: false, orientation: "landscape" as const, zoomScale: 90 };
}

function getCatalog(catalog: MeasurementCatalog | null): Partial<Record<ActivityCategory, CatalogEntry[]>> {
  return {
    FUEL: catalog?.fuels,
    WATER: catalog?.water,
    WASTE: catalog?.wasteDestinations,
    MATERIAL: catalog?.materials,
    PACKAGING: catalog?.packaging,
    REFRIGERANT: catalog?.refrigerants,
    CUSTOM: catalog?.modules.map(({ id, name, unit }) => ({ code: id, name, unit })),
  };
}

function templateOptions(category: ActivityCategory, options: ReturnType<typeof getCatalog>): (CatalogEntry | undefined)[] {
  const names = details[category];
  const items = names ? Object.entries(names).filter(([code]) => !code.endsWith("_REPORTED"))
    .map(([code, name]) => ({ code, name })) : options[category];
  return items?.length ? items : [undefined];
}

function templateRow(category: ActivityCategory, option: CatalogEntry | undefined): MatrixValue[] {
  const unit = option?.unit || indicators[category].unit;
  return [indicators[category].name, option?.name, undefined, (units.get(unit) ?? unit) || undefined];
}

function detailLabel(run: CalculationResult, code: string | undefined, options: ReturnType<typeof getCatalog>) {
  if (run.category === "CUSTOM" && run.scope.startsWith("Indicador ambiental · ")) return run.scope.slice("Indicador ambiental · ".length);
  const labels = details[run.category];
  if (!code) return run.category === "WASTE" ? "Destino no informado" : "No indicado";
  return (labels && Object.prototype.hasOwnProperty.call(labels, code) ? labels[code] : undefined)
    ?? options[run.category]?.find((item) => item.code === code)?.name
    ?? "Tipo sin nombre disponible";
}

function emissionsStatus(run: CalculationResult) {
  if (run.digitalUsage) return "Uso digital: fuera del inventario";
  if (run.co2eTotalTonnes === null) return "No calculadas";
  if (run.fallbackApplied || run.factorStatus.includes("FALLBACK")) return "Estimadas con factor de referencia";
  if (run.factorStatus.includes("PENDIENTE")) return "Factor pendiente de validación";
  return "Emisiones calculadas";
}

const gasOrigins = { combustion: "Combustión", biogenic: "Biogénico", fugitiveFossil: "Fugitivo fósil o de proceso" } as const;
type ModuleField = Column & {
  subcategory?: string;
  read: (activity: Partial<EnvironmentalInput> | undefined, usage: CalculationResult["digitalUsage"]) => MatrixValue;
};
const denominatorFields: ModuleField[] = [
  { label: "Cantidad de producción", width: 22, ...number, read: (a) => a?.denominatorValue },
  { label: "Unidad de producción", width: 22, read: (a) => a?.denominatorUnit },
];
const providerField: ModuleField = { label: "Proveedor", width: 23, read: (a, u) => u?.provider || a?.digitalProvider };
const providerImpact: ModuleField[] = [
  { label: "Energía informada (kWh)", width: 21, ...number, read: (a, u) => u?.reportedEnergyKwh ?? a?.reportedEnergyKwh },
  { label: "Agua informada (m³)", width: 20, ...number, read: (a, u) => u?.reportedWaterM3 ?? a?.reportedWaterM3 },
  { label: "Emisiones informadas (kgCO₂e)", width: 25, ...number, read: (a, u) => u?.reportedCo2eKg ?? a?.reportedCo2eKg },
];
const moduleFields: Partial<Record<ActivityCategory, ModuleField[]>> = {
  ELECTRICITY: [
    { subcategory: "MARKET_BASED", label: "Factor contractual (kgCO₂e/kWh)", width: 25, ...number, read: (a) => a?.contractualFactor },
    { subcategory: "MARKET_BASED", label: "Fuente del factor contractual", width: 28, read: (a) => a?.contractualFactorSource },
  ],
  WATER: [
    { label: "Agua descargada (m³)", width: 22, ...number, read: (a) => a?.dischargedM3 },
    { label: "Agua reutilizada (m³)", width: 22, ...number, read: (a) => a?.reusedM3 },
    ...denominatorFields,
  ],
  WASTE: [{ label: "Clasificación del residuo", width: 24, read: (a) => a?.wasteHazardous === undefined ? undefined : a.wasteHazardous ? "Peligroso" : "No peligroso" }],
  MATERIAL: [
    { label: "Contenido reciclado (%)", width: 23, ...number, read: (a) => a?.recycledContentPct },
    { label: "Masa recuperada (kg)", width: 22, ...number, read: (a) => a?.recoveredMassKg },
    { label: "Masa apta para recuperación (kg)", width: 25, ...number, read: (a) => a?.materialEligibleKg },
    { label: "Masa del producto (kg)", width: 22, ...number, read: (a) => a?.productMassKg },
    { label: "Masa del subproducto (kg)", width: 23, ...number, read: (a) => a?.byproductMassKg },
    ...denominatorFields,
  ],
  AIR: [{ subcategory: "CH4", label: "Origen del metano", width: 25, read: (a) => a?.gasOrigin && gasOrigins[a.gasOrigin] }],
  AI: [providerField,
    { label: "Modelo de IA", width: 23, read: (a, u) => u?.model || a?.aiModel },
    { label: "Tokens de entrada", width: 18, ...integer, read: (a, u) => u?.inputTokens ?? a?.aiInputTokens },
    { label: "Tokens de salida", width: 18, ...integer, read: (a, u) => u?.outputTokens ?? a?.aiOutputTokens },
    ...providerImpact,
  ],
  INTERNET: [providerField,
    { label: "Tráfico de subida (GB)", width: 22, ...number, read: (a, u) => u?.uploadGb ?? a?.internetUploadGb },
    { label: "Tráfico de descarga (GB)", width: 22, ...number, read: (a, u) => u?.downloadGb ?? a?.internetDownloadGb },
    ...providerImpact,
  ],
};

function moduleSheetName(name: string, usedNames: Set<string>) {
  const normalized = name.replace(/[\u0000-\u001f\u007f\\/:[\]?*]/g, " ").replace(/\s+/g, " ").trim().replace(/^'+|'+$/g, "").trim() || "Indicador personalizado";
  let suffix = "";
  let candidate = "";
  for (let index = 1; ; index += 1) {
    candidate = normalized.slice(0, 31 - suffix.length).replace(/[\s'\uD800-\uDBFF]+$/, "") + suffix;
    if (!usedNames.has(candidate.toLowerCase())) break;
    suffix = ` (${index + 1})`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function guideSheet(isTemplate: boolean) {
  const sections = [
    isTemplate
      ? ["Elige dónde registrar la medición", "Usa la pestaña de tu módulo si necesitas sus campos específicos, o Consolidado si solo necesitas campos comunes. No anotes el mismo dato dos veces: las hojas no se sincronizan."]
      : ["Consulta el consolidado o el detalle", "Consolidado reúne las mediciones de todos los módulos para la empresa y el período elegidos. Las pestañas por módulo muestran las mismas mediciones con sus campos específicos."],
    ...(isTemplate ? [["Registra una medición por fila", "Completa las celdas amarillas y duplica la fila si necesitas otro mes o sede. Verifica las unidades sugeridas con tu documento. Un guion indica que el campo no aplica."]] : []),
    ["Identifica el respaldo", "En Tipo de fuente, indica si el dato viene de una factura comercial, una medición directa, un registro operativo o una estimación. Añade el nombre o referencia del documento."],
    ...(!isTemplate ? [["Interpreta los resultados", "Las columnas azules contienen resultados de Klimatka. tCO₂e significa toneladas de dióxido de carbono equivalente. Una celda sin resultado no equivale a cero."]] : []),
    ["Separa el impacto digital", "Consulta los campos propios de Inteligencia artificial e Internet en sus pestañas. Las emisiones informadas por el proveedor se expresan en kgCO₂e y no se suman al inventario."],
  ];
  const data = [
    band("KLIMATKA  /  INTELIGENCIA AMBIENTAL", 4, { height: 23, backgroundColor: forest, textColor: "#d3e79e", fontWeight: "bold" }),
    band("Guía de uso de la matriz", 4, { height: 37, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band("Editar este archivo no modifica los registros de la plataforma ni calcula emisiones.", 4, { height: 28, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    ...sections.flatMap(([label, text], index) => [
      band(`${index + 1}  ·  ${label}`, 4, { height: 24, backgroundColor: evergreen, textColor: "#ffffff", fontWeight: "bold" }),
      band(text, 4, { height: 43, backgroundColor: "#f0f7f2", textColor: forest, wrap: true }),
    ]),
  ];
  return { sheet: "Guía de uso", data, columns: Array.from({ length: 4 }, () => ({ width: 27 })), showGridLines: false };
}

export function buildMeasurementWorkbook(catalog: MeasurementCatalog | null, exportData?: MatrixData) {
  const options = getCatalog(catalog);
  const isTemplate = exportData === undefined;
  const records = (exportData?.runs ?? []).map((run) => {
    const activity = run.snapshot.activity as Partial<EnvironmentalInput> | undefined;
    const [year, month] = run.reportingPeriod.split("-").map(Number);
    const detail = detailLabel(run, activity?.subcategory, options);
    const row: MatrixValue[] = [
      indicators[run.category].name, detail, run.activityValue, units.get(run.activityUnit) ?? run.activityUnit,
      new Date(Date.UTC(year, month - 1, 1)), activity?.facilityName || "No informada", places.get(run.geography) ?? run.geography,
      activity?.sourceType ? sources[activity.sourceType] : "No informado", activity?.sourceReference || run.sourceReference || "No informado",
      run.co2eTotalTonnes, run.dataQualityRating, emissionsStatus(run),
    ];
    return { run, activity, detail, row };
  });
  const standard = activityCategories.filter((category) => category !== "CUSTOM");
  const counts = (count: number) => `${count} ${count === 1 ? "medición" : "mediciones"}`;
  const exportLabel = exportData && `${exportData.companyName}  ·  Período: ${exportData.periodLabel}`;
  const main = tableSheet("Consolidado", isTemplate ? "Plantilla de mediciones ambientales" : "Matriz de mediciones ambientales",
    exportData ? `${exportLabel}  ·  ${counts(records.length)}` : "Completa las celdas amarillas aquí o en la hoja de tu módulo. No registres la misma medición dos veces.",
    isTemplate ? mainColumns : [...mainColumns, ...resultColumns],
    isTemplate ? [...standard, "CUSTOM" as const].flatMap((category) =>
      category === "CUSTOM" && !options.CUSTOM?.length ? [] : templateOptions(category, options).map((option) => templateRow(category, option)),
    ) : records.map(({ row }) => row),
    isTemplate ? [{ label: "QUÉ MEDIR", size: 2, color: evergreen }, { label: "CANTIDAD Y RESPALDO DE LA MEDICIÓN", size: 7, color: entry }]
      : [{ label: "INDICADOR Y MEDICIÓN REGISTRADA", size: 9, color: evergreen }, { label: "RESULTADOS DE KLIMATKA", size: 3, color: slate }], isTemplate,
  );

  const usedNames = new Set(["consolidado", "guía de uso", "history", ...standard.map((category) => indicators[category].sheet.toLowerCase())]);
  const configuredModules = options.CUSTOM ?? [];
  const registered = new Map(configuredModules.map((option) => [`id:${option.code}`, option]));
  const customKey = (record: typeof records[number]) => {
    const code = record.activity?.subcategory ?? configuredModules.find(({ name }) => name === record.detail)?.code;
    return code ? `id:${code}` : `name:${record.detail}`;
  };
  records.filter(({ run }) => run.category === "CUSTOM").forEach((record) => {
    const key = customKey(record);
    if (!registered.has(key)) registered.set(key, { code: "", name: record.detail === "No indicado" || record.detail === "Tipo sin nombre disponible" ? indicators.CUSTOM.name : record.detail });
  });
  const modules = [
    ...standard.map((category) => ({ category, sheet: indicators[category].sheet, title: indicators[category].name,
      options: templateOptions(category, options), records: records.filter(({ run }) => run.category === category) })),
    ...[...registered].map(([key, option]) => ({ category: "CUSTOM" as const, sheet: moduleSheetName(option.name, usedNames),
      title: option.name, options: [option], records: records.filter((record) => record.run.category === "CUSTOM" && customKey(record) === key) })),
  ];

  const sheets = modules.map(({ category, sheet, title, options, records }) => {
    const fields = moduleFields[category] ?? [];
    const extraRows = records.map(({ activity, run }) => fields.map(({ read }) => read(activity, run.digitalUsage)));
    const displayed = fields.map((_, index) => index).filter((index) => isTemplate || !records.length ||
      extraRows.some((row) => row[index] != null && row[index] !== ""));
    const moduleColumns = mainColumns.slice(1, 6);
    const evidenceColumns = mainColumns.slice(6);
    const columns = [...moduleColumns, ...displayed.map((index) => fields[index]), ...evidenceColumns, ...(isTemplate ? [] : resultColumns)];
    const rows = isTemplate
      ? options.map((option) => [
        ...templateRow(category, option).slice(1), undefined, undefined,
        ...displayed.map((index) => fields[index].subcategory && fields[index].subcategory !== option?.code ? "—" : undefined),
      ])
      : records.map(({ row, activity }, rowIndex) => [
        ...row.slice(1, 6), ...displayed.map((index) => {
          const field = fields[index];
          return field.subcategory && field.subcategory !== activity?.subcategory ? "—" : extraRows[rowIndex][index] ?? "No informado";
        }), ...row.slice(6),
      ]);
    const groups = [{ label: "MEDICIÓN", size: moduleColumns.length, color: isTemplate ? entry : evergreen }];
    if (displayed.length) groups.push({ label: "CAMPOS DEL MÓDULO", size: displayed.length, color: isTemplate ? entry : evergreen });
    groups.push({ label: "RESPALDO DE LA MEDICIÓN", size: evidenceColumns.length, color: isTemplate ? entry : evergreen });
    if (!isTemplate) groups.push({ label: "RESULTADOS DE KLIMATKA", size: resultColumns.length, color: slate });
    return tableSheet(sheet, title, exportData ? `${exportLabel}  ·  ${counts(records.length)}`
      : "Completa las celdas amarillas. Usa la unidad indicada en tu respaldo y completa solo los campos que correspondan.", columns, rows, groups, isTemplate);
  });

  return writeXlsxFile([main, ...sheets, guideSheet(isTemplate)]);
}
