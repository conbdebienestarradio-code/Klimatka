import writeXlsxFile, { type CellObject, type Row } from "write-excel-file/browser";
import { activityCategories, type ActivityCategory, type CalculationResult, type EnvironmentalInput } from "@shared/environment";
import klimaWordmark from "./klimatka-logo-wordmark.png?inline";
import type { VolunteeringRecord } from "@shared/volunteering";

type CatalogEntry = { code: string; name: string; unit?: string };
type MeasurementCatalog = {
  fuels: CatalogEntry[];
  water: CatalogEntry[];
  wasteDestinations: CatalogEntry[];
  materials: CatalogEntry[];
  packaging: CatalogEntry[];
  refrigerants: CatalogEntry[];
  modules?: { id: string; name: string; unit: string }[];
};
type MeasurementData = { companyName: string; periodLabel: string; runs: CalculationResult[] };
type MatrixData = MeasurementData & { period: string };
type FilteredModuleData = MeasurementData & { moduleLabel: string };
type Formula = { formula: string };
type MatrixValue = string | number | Date | Formula | null | undefined;
type Column = {
  label: string;
  width: number;
  type?: DateConstructor | NumberConstructor;
  format?: string;
  editable?: boolean;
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
const traceabilityColumns: Column[] = [
  { label: "ID del cálculo", width: 27 }, { label: "Alcance", width: 25 }, { label: "Factor aplicado", width: 29 },
];
const baseStyle = { fontFamily: "Calibri", fontSize: 11, alignVertical: "center" } as const;
const forest = "#183f34";
const evergreen = "#2d7459";
const slate = "#355569";
const entry = "#956021";

function band(value: string, size: number, style: Omit<CellObject, "value" | "columnSpan">): Row {
  return [{ ...baseStyle, indent: 1, value, columnSpan: size, ...style }, ...Array<null>(size - 1).fill(null)];
}

function brandBand(width: number): Row {
  const style = { height: 33, backgroundColor: "#ffffff", textColor: forest, fontWeight: "bold" } as const;
  return [...band("", 2, style), ...band("Generado por Klimatka", width - 2, style)];
}

function tableSheet(
  name: string, title: string, subtitle: string, columns: Column[], rows: MatrixValue[][],
  groups: { label: string; size: number; color: string }[], isTemplate: boolean,
) {
  const width = columns.length;
  const accents = groups.flatMap(({ size, color }) => Array<string>(size).fill(color));
  const data: Row[] = [
    brandBand(width),
    band(title, width, { height: 36, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band(subtitle, width, { height: 28, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    groups.flatMap(({ label, size, color }) => band(label, size, { height: 24, backgroundColor: color, textColor: "#ffffff", fontWeight: "bold" })),
    columns.map(({ label }, index) => ({
      ...baseStyle, value: label, height: 30, wrap: true, indent: 1, fontWeight: "bold", textColor: forest,
      backgroundColor: accents[index] === slate ? "#e5edf3" : accents[index] === entry ? "#f5e6c9" : "#dceee2",
    })),
    ...rows.map((row, rowIndex) => columns.map(({ type, format, editable }, index): CellObject => {
      const value = row[index] ?? undefined;
      const formula = value && typeof value === "object" && "formula" in value ? value.formula : undefined;
      const needsInput = (editable ?? isTemplate) && value === undefined;
      return {
        ...baseStyle,
        value: typeof value === "object" && "formula" in value ? value.formula : value,
        type: formula ? "Formula" : typeof value === "string" ? String : type,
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

  return { sheet: name, data, columns: columns.map(({ width }) => ({ width })), stickyRowsCount: 5, showGridLines: false, orientation: "landscape" as const, zoomScale: 0.85 };
}

function getCatalog(catalog: MeasurementCatalog | null): Partial<Record<ActivityCategory, CatalogEntry[]>> {
  return {
    FUEL: catalog?.fuels,
    WATER: catalog?.water,
    WASTE: catalog?.wasteDestinations,
    MATERIAL: catalog?.materials,
    PACKAGING: catalog?.packaging,
    REFRIGERANT: catalog?.refrigerants,
    CUSTOM: catalog?.modules?.map(({ id, name, unit }) => ({ code: id, name, unit })),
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
  if (run.category === "CUSTOM") {
    const module = run.snapshot.measurementModule as { name?: string } | undefined;
    if (module?.name) return module.name;
    if (run.scope.startsWith("Indicador ambiental · ")) return run.scope.slice("Indicador ambiental · ".length);
  }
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

const trackingDetails = {
  WATER: { field: "Punto o uso del agua", examples: ["Filtro de agua", "Lavamanos", "Inodoros", "Agua para beber", "Climatización", "Recuperación de condensado"] },
  WASTE: { field: "Tipo de residuo", examples: ["Restos de café", "Papel sanitario", "Papel de oficina", "Restos de alimentos", "Plástico", "Cartón", "Cartuchos de tinta", "Residuos electrónicos"] },
};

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
  CUSTOM: [{ label: "Detalle de la medición", width: 35, read: (activity) => activity?.moduleDetails }],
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

const emissionsSheetName = "Resumen de emisiones";
const monthlySheetName = "Serie mensual";
const goalsSheetName = "Indicadores y metas";
const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const percent = { type: Number, format: "0.00%" } as const;

function isContractual(run: CalculationResult) {
  return run.category === "ELECTRICITY" && (
    (run.snapshot.activity as Partial<EnvironmentalInput> | undefined)?.subcategory === "MARKET_BASED" || /market-based/i.test(run.scope)
  );
}

function footprint(run: CalculationResult) {
  return run.digitalUsage || run.category === "AI" || run.category === "INTERNET" ? null : run.co2eTotalTonnes;
}

const inventoryEmissions = { label: "Huella de carbono · factor de red", unit: "tCO₂e", width: 24, value: (run: CalculationResult) => isContractual(run) ? null : footprint(run) };
const contractualEmissions = { label: "Emisiones eléctricas · factor contractual", unit: "tCO₂e", width: 26, value: (run: CalculationResult) => isContractual(run) ? footprint(run) : null };
const trackedIndicators = [
  inventoryEmissions,
  { label: "Electricidad · factor de red", unit: "kWh", width: 22, value: (run: CalculationResult) => run.category === "ELECTRICITY" && !isContractual(run) ? run.normalizedValue : null },
  { label: "Consumo de agua", unit: "L", width: 19, value: (run: CalculationResult) => run.category === "WATER" ? run.normalizedValue * 1_000 : null },
  { label: "Residuos generados", unit: "kg", width: 20, value: (run: CalculationResult) => run.category === "WASTE" ? run.normalizedValue : null },
  { label: "Electricidad · factor contractual", unit: "kWh", width: 24, value: (run: CalculationResult) => isContractual(run) ? run.normalizedValue : null },
  contractualEmissions,
];

function sumRecorded(values: (number | null)[]) {
  return values.reduce<number | null>((total, value) => value == null ? total : (total ?? 0) + value, null);
}

function monthlyIndicators(runs: CalculationResult[]) {
  const monthly = months.map(() => trackedIndicators.map((): number | null => null));
  for (const run of runs) {
    if (run.dataQualityRating === "Insuficiente") continue;
    const month = Number(run.reportingPeriod.slice(5, 7)) - 1;
    trackedIndicators.forEach(({ value }, index) => {
      const measured = value(run);
      if (measured !== null && Number.isFinite(measured)) monthly[month][index] = (monthly[month][index] ?? 0) + measured;
    });
  }
  return monthly;
}

function emissionsSummary(exportData: MatrixData, monthly: ReturnType<typeof monthlyIndicators>, selectedMonth: number | undefined) {
  const year = exportData.period.slice(0, 4);
  const indexes = [trackedIndicators.indexOf(inventoryEmissions), trackedIndicators.indexOf(contractualEmissions)];
  const annual = indexes.map((index) => sumRecorded(monthly.map((values) => values[index])) ?? "Sin datos");
  const rows = months.flatMap((month, index): MatrixValue[][] =>
    selectedMonth === undefined || selectedMonth === index
      ? [[`${month} ${year}`, ...indexes.map((column) => monthly[index][column] ?? "Sin datos")]]
      : [],
  );
  const summary = tableSheet(emissionsSheetName, "Emisiones GEI por año y por mes",
    `${exportData.companyName} · ${exportData.periodLabel} · El total anual suma los meses registrados de ${year}, sin proyectar los meses faltantes.`,
    [{ label: "Período", width: 32 }, { label: "Total GEI · factor de red (tCO₂e)", width: 36, ...number },
      { label: "Electricidad · factor contractual (tCO₂e)", width: 40, ...number }],
    [[`Total anual registrado · ${year}`, ...annual], ...rows],
    [{ label: "PERÍODO", size: 1, color: evergreen }, { label: "EMISIONES EN TONELADAS DE CO₂ EQUIVALENTE", size: 2, color: slate }], false,
  );
  summary.data[5] = summary.data[5].map((cell) => cell && ({ ...cell, fontWeight: "bold", backgroundColor: "#dceee2" }));
  summary.data.push(band("El factor contractual se muestra aparte para no contar dos veces la electricidad. Se excluye el uso digital y los registros de calidad insuficiente.", 3,
    { height: 32, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }));
  return summary;
}

function trackingSheets(yearMonths: ReturnType<typeof monthlyIndicators>, selectedMonth: number | undefined, exportData?: MatrixData) {
  const monthly = yearMonths.map((values, index) => selectedMonth === undefined || selectedMonth === index
    ? values : trackedIndicators.map(() => null));
  const monthlyRows = months.flatMap((month, index): MatrixValue[][] => {
    if (selectedMonth !== undefined && selectedMonth !== index) return [];
    return [[month, ...monthly[index]]];
  });
  const series = tableSheet(monthlySheetName, "Indicadores ambientales por mes",
    exportData ? `${exportData.periodLabel} · Valores del período exportado. Una celda vacía indica que no hay datos; cero sí es un valor.`
      : "Registra un único total por mes e indicador, en la unidad indicada. Indicadores y metas toma sus cifras de esta hoja.",
    [{ label: "Mes", width: 19 }, ...trackedIndicators.map(({ label, unit, width }) => ({ label: `${label} (${unit})`, width, ...number })),
      { label: "Fuente o supuestos del mes", width: 36, editable: true }], monthlyRows,
    [{ label: "PERÍODO", size: 1, color: evergreen }, { label: "INDICADORES MENSUALES", size: trackedIndicators.length, color: exportData ? slate : entry },
      { label: "RESPALDO", size: 1, color: entry }], !exportData,
  );

  const groups = [{ label: "INDICADORES", size: 2, color: evergreen }, { label: "RESULTADOS DEL PERÍODO", size: 6, color: slate },
    { label: "LÍNEA BASE Y META", size: 3, color: entry }, { label: "COMPARACIÓN", size: 2, color: slate }, { label: "PLAN Y RESPALDO", size: 3, color: entry }];
  const goals = tableSheet(goalsSheetName, "Seguimiento de indicadores y metas",
    exportData ? `${exportData.periodLabel} · Los totales usan solo los meses exportados y excluyen registros con calidad insuficiente.`
      : "Completa Serie mensual y registra una línea base comparable. Las celdas azules calculan los totales, la meta y el ahorro.",
    [{ label: "Indicador ambiental", width: 34 }, { label: "Unidad", width: 11 },
      { label: selectedMonth !== undefined ? "Total del mes" : "Total anual registrado", width: 19, ...number },
      ...["Ene–Mar", "Abr–Jun", "Jul–Sep", "Oct–Dic"].map((label) => ({ label, width: 15, ...number })),
      { label: "Meses con datos", width: 16, ...integer, editable: false },
      { label: "Período de la línea base", width: 22, editable: true }, { label: "Valor de la línea base", width: 19, ...number, editable: true },
      { label: "Meta de ahorro (%)", width: 18, ...percent, editable: true },
      { label: "Valor objetivo", width: 17, ...number }, { label: "Ahorro alcanzado (%)", width: 18, ...percent },
      { label: "Acción de mejora", width: 36, editable: true }, { label: "Área o responsable", width: 24, editable: true },
      { label: "Fuente, método o supuestos", width: 38, editable: true }],
    trackedIndicators.map(({ label, unit }, index) => {
      const row = index + 6;
      const col = String.fromCharCode(66 + index);
      const range = (from: number, to: number) => `'${monthlySheetName}'!${col}${from}:${col}${to}`;
      const total = (from: number, to: number): MatrixValue => exportData
        ? sumRecorded(monthly.slice(from - 6, to - 5).map((month) => month[index]))
        : { formula: `=IF(COUNT(${range(from, to)})=0,"",SUM(${range(from, to)}))` };
      const quarters = Array.from({ length: 4 }, (_, quarter) => {
        if (selectedMonth !== undefined) return "—";
        return total(6 + quarter * 3, 8 + quarter * 3);
      });
      return [label, unit, total(6, 17), ...quarters,
        exportData ? monthly.filter((month) => month[index] !== null).length : { formula: `=COUNT(${range(6, 17)})` },
        undefined, undefined, undefined,
        { formula: `=IF(AND(I${row}<>"",ISNUMBER(J${row}),J${row}>0,ISNUMBER(K${row}),K${row}>=0,K${row}<=1),J${row}*(1-K${row}),"")` },
        { formula: `=IF(AND(I${row}<>"",ISNUMBER(J${row}),J${row}>0,ISNUMBER(C${row})),(J${row}-C${row})/J${row},"")` },
      ];
    }), groups, false,
  );
  return [goals, series];
}

function guideSheet(isTemplate: boolean) {
  const sections = [
    isTemplate
      ? ["Elige dónde registrar la medición", "Usa la pestaña de tu módulo si necesitas sus campos específicos, o Consolidado si solo necesitas campos comunes. No anotes el mismo dato dos veces: las hojas no se sincronizan."]
      : ["Consulta el consolidado o el detalle", "Consolidado reúne las mediciones de todos los módulos para la empresa y el período elegidos. Las pestañas por módulo muestran las mismas mediciones con sus campos específicos."],
    ...(isTemplate ? [["Registra una medición por fila", "Completa las celdas amarillas y duplica la fila si necesitas otro mes o sede. Verifica las unidades sugeridas con tu documento. Un guion indica que el campo no aplica."]] : []),
    ...(!isTemplate ? [["Consulta el resumen de emisiones", "La primera pestaña muestra el total registrado del año y el desglose del período exportado. El total anual incluye todos los meses registrados del año, incluso en una descarga mensual."]] : []),
    ["Lee el seguimiento mensual y trimestral", "Indicadores y metas consolida Serie mensual. En una descarga mensual no se muestran totales trimestrales. Los totales de un año parcial solo suman los meses con datos, no los proyectan."],
    ["Define una meta verificable", "Usa una línea base de la misma unidad, cobertura y período equivalente. Escribe la meta con el signo % (por ejemplo, 5%). Añade acciones, responsables, fuentes y supuestos; no se fijan metas automáticamente."],
    ["Documenta agua y residuos", "Distingue el punto de uso del agua o el tipo de residuo de su fuente o destino. El promedio diario divide la cantidad del registro entre los días cubiertos que indiques; no asume días laborables."],
    ["Identifica el respaldo", "En Tipo de fuente, indica si el dato viene de una factura comercial, una medición directa, un registro operativo o una estimación. Añade el nombre o referencia del documento."],
    ...(!isTemplate ? [["Interpreta los resultados", "Las columnas azules contienen resultados de Klimatka. tCO₂e significa toneladas de dióxido de carbono equivalente. Una celda sin resultado no equivale a cero."]] : []),
    ["Separa los factores eléctricos y el impacto digital", "El seguimiento muestra el factor de red y el contractual por separado para no sumar dos veces la electricidad. Las emisiones digitales informadas por el proveedor quedan fuera del inventario."],
  ];
  const data = [
    brandBand(4),
    band("Guía de uso de la matriz", 4, { height: 37, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band("Editar este archivo no modifica los registros de la plataforma ni calcula emisiones.", 4, { height: 28, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    ...sections.flatMap(([label, text], index) => [
      band(`${index + 1}  ·  ${label}`, 4, { height: 24, backgroundColor: evergreen, textColor: "#ffffff", fontWeight: "bold" }),
      band(text, 4, { height: 43, backgroundColor: "#f0f7f2", textColor: forest, wrap: true }),
    ]),
  ];
  return { sheet: "Guía de uso", data, columns: Array.from({ length: 4 }, () => ({ width: 27 })), showGridLines: false };
}

export function buildMeasurementWorkbook(catalog: MeasurementCatalog | null, exportData?: MatrixData | FilteredModuleData) {
  const options = getCatalog(catalog);
  const isTemplate = exportData === undefined;
  const matrix = exportData && "period" in exportData ? exportData : undefined;
  const filteredModule = exportData && "moduleLabel" in exportData ? exportData : undefined;
  const selectedMonth = matrix?.period.length === 7 ? Number(matrix.period.slice(5, 7)) - 1 : undefined;
  const annualRuns = matrix?.runs.filter((run) => run.reportingPeriod.startsWith(`${matrix.period.slice(0, 4)}-`)) ?? [];
  const periodRuns = filteredModule?.runs ?? (selectedMonth === undefined ? annualRuns : annualRuns.filter((run) => run.reportingPeriod === matrix?.period));
  const records = periodRuns.map((run) => {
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
  const main = filteredModule ? [] : [tableSheet("Consolidado", isTemplate ? "Plantilla de mediciones ambientales" : "Matriz de mediciones ambientales",
    exportData ? `${exportLabel}  ·  ${counts(records.length)}` : "Completa las celdas amarillas aquí o en la hoja de tu módulo. No registres la misma medición dos veces.",
    isTemplate ? mainColumns : [...mainColumns, ...resultColumns],
    isTemplate ? [...standard, "CUSTOM" as const].flatMap((category) =>
      category === "CUSTOM" && !options.CUSTOM?.length ? [] : templateOptions(category, options).map((option) => templateRow(category, option)),
    ) : records.map(({ row }) => row),
    isTemplate ? [{ label: "QUÉ MEDIR", size: 2, color: evergreen }, { label: "CANTIDAD Y RESPALDO DE LA MEDICIÓN", size: 7, color: entry }]
      : [{ label: "INDICADOR Y MEDICIÓN REGISTRADA", size: 9, color: evergreen }, { label: "RESULTADOS DE KLIMATKA", size: 3, color: slate }], isTemplate,
  )];

  const usedNames = new Set(["consolidado", "guía de uso", "history", goalsSheetName.toLowerCase(), monthlySheetName.toLowerCase(),
    ...(exportData ? [emissionsSheetName.toLowerCase()] : []),
    ...standard.map((category) => indicators[category].sheet.toLowerCase())]);
  const configuredModules = options.CUSTOM ?? [];
  const registered = new Map(configuredModules.map((option) => [`id:${option.code}`, option]));
  const customKey = (record: typeof records[number]) => {
    const module = record.run.snapshot.measurementModule as { moduleId?: string } | undefined;
    const code = module?.moduleId ?? record.activity?.subcategory ?? configuredModules.find(({ name }) => name === record.detail)?.code;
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

  const sheets = (filteredModule ? modules.filter(({ records }) => records.length > 0) : modules).map(({ category, sheet, title, options, records }) => {
    const fields = moduleFields[category] ?? [];
    const extraRows = records.map(({ activity, run }) => fields.map(({ read }) => read(activity, run.digitalUsage)));
    const displayed = fields.map((_, index) => index).filter((index) => isTemplate || !records.length ||
      extraRows.some((row) => row[index] != null && row[index] !== ""));
    const moduleColumns = mainColumns.slice(1, 6);
    const evidenceColumns = mainColumns.slice(6);
    const tracking = category === "WATER" || category === "WASTE" ? trackingDetails[category] : undefined;
    const trackingColumns: Column[] = tracking ? [
      { label: tracking.field, width: 25, editable: true }, { label: "Características o método de estimación", width: 33, editable: true },
      { label: "Días cubiertos", width: 16, ...integer, editable: true }, { label: "Promedio diario (unidad/día)", width: 22, ...number },
      { label: "Meta de ahorro (%)", width: 18, ...percent, editable: true }, { label: "Acción de mejora", width: 34, editable: true },
    ] : [];
    const columns = [...moduleColumns, ...displayed.map((index) => fields[index]), ...evidenceColumns, ...(isTemplate ? [] : resultColumns), ...(filteredModule ? traceabilityColumns : []), ...trackingColumns];
    const rows = isTemplate
      ? options.map((option) => [
        ...templateRow(category, option).slice(1), undefined, undefined,
        ...displayed.map((index) => fields[index].subcategory && fields[index].subcategory !== option?.code ? "—" : undefined),
      ])
      : records.map(({ row, activity, run }, rowIndex) => [
        ...row.slice(1, 6), ...displayed.map((index) => {
          const field = fields[index];
          return field.subcategory && field.subcategory !== activity?.subcategory ? "—" : extraRows[rowIndex][index] ?? "No informado";
        }), ...row.slice(6), ...(filteredModule ? [run.calculationId, run.scope, run.factorUsed] : []),
      ]);
    const groups = [{ label: "MEDICIÓN", size: moduleColumns.length, color: isTemplate ? entry : evergreen }];
    if (displayed.length) groups.push({ label: "CAMPOS DEL MÓDULO", size: displayed.length, color: isTemplate ? entry : evergreen });
    groups.push({ label: "RESPALDO DE LA MEDICIÓN", size: evidenceColumns.length, color: isTemplate ? entry : evergreen });
    if (!isTemplate) groups.push({ label: "RESULTADOS DE KLIMATKA", size: resultColumns.length, color: slate });
    if (filteredModule) groups.push({ label: "TRAZABILIDAD", size: traceabilityColumns.length, color: slate });
    if (tracking) groups.push({ label: "SEGUIMIENTO OPERATIVO", size: 3, color: entry }, { label: "PROMEDIO DIARIO", size: 1, color: slate }, { label: "MEJORA Y AHORRO", size: 2, color: entry });
    const rowsWithTracking = tracking ? rows.map((row, index) => {
      const excelRow = index + 6;
      const days = `${String.fromCharCode(65 + columns.length - trackingColumns.length + 2)}${excelRow}`;
      const quantity = `B${excelRow}`;
      return [...row, ...Array<undefined>(columns.length - trackingColumns.length - row.length + 3).fill(undefined),
        { formula: `=IF(AND(ISNUMBER(${quantity}),ISNUMBER(${days}),${days}>0),${quantity}/${days},"")` }];
    }) : rows;
    const subtitle = filteredModule ? `${exportLabel}  ·  Filtro: ${filteredModule.moduleLabel}  ·  ${counts(records.length)}`
      : exportData ? `${exportLabel}  ·  ${counts(records.length)}` : tracking
      ? `Ejemplos de ${tracking.field.toLowerCase()}: ${tracking.examples.join(", ")}. Completa solo los datos que apliquen.`
      : "Completa las celdas amarillas. Usa la unidad indicada en tu respaldo y completa solo los campos que correspondan.";
    return tableSheet(sheet, title, subtitle, columns, rowsWithTracking, groups, isTemplate);
  });

  const content = Uint8Array.from(atob(klimaWordmark.slice(klimaWordmark.indexOf(",") + 1)), (character) => character.charCodeAt(0)).buffer;
  const yearMonths = monthlyIndicators(annualRuns);
  const summary = matrix ? [emissionsSummary(matrix, yearMonths, selectedMonth)] : [];
  const workbook = filteredModule ? sheets : [...summary, ...main, ...trackingSheets(yearMonths, selectedMonth, matrix), ...sheets, guideSheet(isTemplate)];
  return writeXlsxFile(workbook.map((sheet) => ({
    ...sheet,
    images: [{ content, contentType: "image/png", anchor: { row: 1, column: 1 }, width: 135, height: 26, dpi: 96, offsetX: 10, offsetY: 9, title: "Klimatka", description: "Logo de Klimatka" }],
  })));
}

export function buildVolunteeringWorkbook(companyName: string, records: VolunteeringRecord[]) {
  return writeXlsxFile([tableSheet("Voluntariado", "Impacto social · Voluntariado", `${companyName} · ${records.length} actividades en la selección`, [
    { label: "Referencia", width: 48 },
    { label: "Fecha de la actividad", width: 20 },
    { label: "Nombre de la actividad", width: 40 },
    { label: "Horas por participante", width: 22, ...number },
    { label: "Participantes", width: 17, ...integer },
    { label: "Valor por hora por participante", width: 27, ...number },
    { label: "Moneda local", width: 14 },
    { label: "Personas impactadas", width: 20, ...integer },
    { label: "Horas totales aportadas", width: 23, ...number },
    { label: "Equivalente monetario total", width: 24, ...number },
  ], records.map((record) => [
    record.reference, record.date, record.name, record.hoursPerParticipant, record.participants,
    record.hourlyRate, record.currency, record.peopleReached, record.totalHours, record.totalValue,
  ]), [{ label: "ACTIVIDAD DE VOLUNTARIADO", size: 8, color: evergreen }, { label: "APORTE CALCULADO", size: 2, color: slate }], false)]);
}
