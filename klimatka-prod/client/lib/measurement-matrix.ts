import writeXlsxFile, { type CellObject, type Row } from "write-excel-file/browser";
import type { ActivityCategory, CalculationResult, EnvironmentalInput } from "@shared/environment";

type CatalogEntry = { code: string; name: string };
type MeasurementCatalog = {
  fuels: CatalogEntry[];
  water: CatalogEntry[];
  wasteDestinations: CatalogEntry[];
  materials: CatalogEntry[];
  packaging: CatalogEntry[];
  refrigerants: CatalogEntry[];
  modules: { id: string; name: string }[];
};
type MatrixData = {
  companyName: string;
  periodLabel: string;
  runs: CalculationResult[];
  catalog: MeasurementCatalog | null;
};
type MatrixValue = string | number | Date | null | undefined;
type Column = { label: string; width: number; type?: DateConstructor | NumberConstructor; format?: string };

const categories = {
  ELECTRICITY: "Electricidad",
  FUEL: "Combustible",
  WATER: "Agua",
  WASTE: "Residuos",
  MATERIAL: "Materiales",
  PACKAGING: "Empaques",
  REFRIGERANT: "Refrigerantes",
  AIR: "Emisiones al aire",
  AI: "Uso de inteligencia artificial",
  INTERNET: "Uso de internet",
  CUSTOM: "Módulo adicional",
} satisfies Record<ActivityCategory, string>;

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
const number = { type: Number, format: "#,##0.00####" } as const;
const integer = { type: Number, format: "#,##0" } as const;
const periodColumn = { label: "Período", width: 21, type: Date, format: "[$-es-VE]mmmm yyyy" } as const;
const baseStyle = { fontFamily: "Calibri", fontSize: 11, alignVertical: "center" } as const;
const forest = "#183f34";
const evergreen = "#2d7459";
const slate = "#355569";

function band(value: string, size: number, style: Omit<CellObject, "value" | "columnSpan">): Row {
  return [{ ...baseStyle, indent: 1, value, columnSpan: size, ...style }, ...Array<null>(size - 1).fill(null)];
}

function tableSheet(name: string, title: string, subtitle: string, columns: Column[], rows: MatrixValue[][], groups: { label: string; size: number; color: string }[]) {
  const width = columns.length;
  const accent = groups.flatMap(({ size, color }) => Array<string>(size).fill(color));
  const data: Row[] = [
    band("KLIMATKA  /  INTELIGENCIA AMBIENTAL", width, { height: 23, backgroundColor: forest, textColor: "#d3e79e", fontWeight: "bold" }),
    band(title, width, { height: 36, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band(subtitle, width, { height: 25, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    groups.flatMap(({ label, size, color }) => band(label, size, { height: 23, backgroundColor: color, textColor: "#ffffff", fontWeight: "bold" })),
    columns.map(({ label }, index) => ({ ...baseStyle, value: label, height: 30, wrap: true, indent: 1, backgroundColor: accent[index] === slate ? "#e5edf3" : "#dceee2", textColor: forest, fontWeight: "bold" })),
  ];

  const entryRows = rows.length ? rows : Array<MatrixValue[]>(16).fill([]);
  entryRows.forEach((row, rowIndex) => {
    data.push(columns.map(({ type, format }, index) => ({
      ...baseStyle,
      value: row[index] ?? undefined,
      type,
      format: type === Number && Number.isInteger(row[index]) ? integer.format : format,
      backgroundColor: accent[index] === slate
        ? (rowIndex % 2 ? "#eaf0f5" : "#f5f8fa")
        : (rowIndex % 2 ? "#f0f7f2" : "#ffffff"),
      textColor: "#20392d",
      align: type === Number ? "right" : "left",
      indent: 1,
      bottomBorderStyle: "hair",
      bottomBorderColor: "#d1ded6",
      height: rows.length ? 31 : 23,
      wrap: true,
    })));
  });

  return { sheet: name, data, columns: columns.map(({ width }) => ({ width })), stickyRowsCount: 5, showGridLines: false, orientation: "landscape" as const, zoomScale: 90 };
}

function detailLabel(run: CalculationResult, code: string | undefined, catalog: MeasurementCatalog | null) {
  if (run.category === "CUSTOM" && run.scope.startsWith("Indicador ambiental · ")) return run.scope.slice("Indicador ambiental · ".length);
  if (!code) return run.category === "WASTE" ? "Destino no informado" : undefined;
  const options: Partial<Record<ActivityCategory, CatalogEntry[]>> = {
    FUEL: catalog?.fuels,
    WATER: catalog?.water,
    WASTE: catalog?.wasteDestinations,
    MATERIAL: catalog?.materials,
    PACKAGING: catalog?.packaging,
    REFRIGERANT: catalog?.refrigerants,
    CUSTOM: catalog?.modules.map(({ id, name }) => ({ code: id, name })),
  };
  const labels = details[run.category];
  return (labels && Object.prototype.hasOwnProperty.call(labels, code) ? labels[code] : undefined)
    ?? options[run.category]?.find((entry) => entry.code === code)?.name
    ?? "Detalle sin nombre disponible";
}

function emissionsStatus(run: CalculationResult) {
  if (run.digitalUsage) return "Uso digital: ver pestaña separada";
  if (run.co2eTotalTonnes === null) return "Sin emisiones calculadas";
  if (run.fallbackApplied || run.factorStatus.includes("FALLBACK")) return "Estimado con un factor de referencia";
  if (run.factorStatus.includes("PENDIENTE")) return "Factor pendiente de validación";
  return "Emisiones calculadas";
}

function guideSheet() {
  const sections = [
    ["1  ·  Registra una medición por fila", "En Mediciones, indica el mes, la sede, la categoría y lo que mediste. Usa nombres descriptivos, como «Consumo eléctrico» o «Agua de red»."],
    ["2  ·  Separa la cantidad de su unidad", "Por ejemplo, escribe la cantidad en una celda y kWh en la columna Unidad. No sumes cantidades expresadas en unidades distintas."],
    ["3  ·  Anota el respaldo", "Indica si el dato viene de una factura, una medición directa, un registro operativo o una estimación. En Documento de respaldo puedes anotar su nombre o referencia."],
    ["4  ·  Lee los resultados de Klimatka", "Las columnas azules son resultados de la plataforma. tCO₂e significa toneladas de dióxido de carbono equivalente. Una celda vacía significa que no hay un resultado; cero sí es un valor."],
    ["5  ·  Consulta el uso digital por separado", "Los datos de IA e internet pueden incluir solicitudes, tráfico o impacto informado por el proveedor. Esas emisiones se muestran en kgCO₂e y no se suman al inventario de la empresa."],
  ];
  const data = [
    band("KLIMATKA  /  INTELIGENCIA AMBIENTAL", 4, { height: 23, backgroundColor: forest, textColor: "#d3e79e", fontWeight: "bold" }),
    band("Guía de uso de la matriz", 4, { height: 37, backgroundColor: forest, textColor: "#ffffff", fontSize: 21, fontWeight: "bold" }),
    band("Usa este archivo para organizar o revisar tus mediciones. Editarlo no modifica los registros de la plataforma.", 4, { height: 28, backgroundColor: "#e9f3ec", textColor: forest, wrap: true }),
    ...sections.flatMap(([label, text]) => [
      band(label, 4, { height: 24, backgroundColor: evergreen, textColor: "#ffffff", fontWeight: "bold" }),
      band(text, 4, { height: 40, backgroundColor: "#f0f7f2", textColor: forest, wrap: true }),
    ]),
  ];
  return { sheet: "Guía de uso", data, columns: Array.from({ length: 4 }, () => ({ width: 27 })), showGridLines: false };
}

export function buildMeasurementWorkbook(exportData?: MatrixData) {
  const runs = exportData?.runs ?? [];
  const subtitle = exportData
    ? `${exportData.companyName}  ·  Período: ${exportData.periodLabel}  ·  ${runs.length} ${runs.length === 1 ? "medición" : "mediciones"}`
    : "Completa una fila por medición. Consulta la pestaña Guía de uso si tienes dudas.";
  const mainRows: MatrixValue[][] = [];
  const digitalRows: MatrixValue[][] = [];
  runs.forEach((run) => {
    const activity = run.snapshot.activity as Partial<EnvironmentalInput> | undefined;
    const [year, month] = run.reportingPeriod.split("-").map(Number);
    const period = new Date(Date.UTC(year, month - 1, 1));
    const category = categories[run.category];
    const place = places.get(run.geography) ?? run.geography;
    const sourceType = activity?.sourceType ? sources[activity.sourceType] : undefined;
    mainRows.push([
      period, activity?.facilityName, category,
      detailLabel(run, activity?.subcategory, exportData?.catalog ?? null),
      run.activityValue, units.get(run.activityUnit) ?? run.activityUnit, place, sourceType,
      activity?.sourceReference, run.co2eTotalTonnes, run.dataQualityRating, emissionsStatus(run),
    ]);
    if (run.digitalUsage) {
      const usage = run.digitalUsage;
      digitalRows.push([
        period, activity?.facilityName, category, usage.provider, usage.model,
        usage.inputTokens, usage.outputTokens, usage.uploadGb, usage.downloadGb,
        usage.reportedEnergyKwh, usage.reportedWaterM3, usage.reportedCo2eKg,
      ]);
    }
  });

  return writeXlsxFile([
    tableSheet("Mediciones", exportData ? "Matriz de mediciones ambientales" : "Plantilla de mediciones ambientales", subtitle, [
      periodColumn, { label: "Sede o instalación", width: 25 }, { label: "Categoría", width: 25 }, { label: "Detalle de la medición", width: 27 },
      { label: "Cantidad", width: 15, ...number }, { label: "Unidad", width: 14 }, { label: "País o región", width: 20 },
      { label: "Tipo de fuente", width: 21 }, { label: "Documento de respaldo", width: 31 },
      { label: "Emisiones (tCO₂e)", width: 19, ...number }, { label: "Calidad del dato", width: 18 }, { label: "Estado de las emisiones", width: 26 },
    ], mainRows, [
      { label: "DATOS DE LA MEDICIÓN", size: 9, color: evergreen }, { label: "RESULTADOS DE KLIMATKA", size: 3, color: slate },
    ]),
    tableSheet("Uso digital", "Detalle de inteligencia artificial e internet", exportData && !digitalRows.length ? "No hay mediciones digitales en el período seleccionado." : "Datos opcionales del proveedor. Las emisiones informadas no forman parte del inventario de la empresa.", [
      periodColumn, { label: "Sede o instalación", width: 25 }, { label: "Categoría", width: 25 },
      { label: "Proveedor", width: 23 }, { label: "Modelo de IA", width: 23 },
      { label: "Tokens de entrada", width: 19, ...integer }, { label: "Tokens de salida", width: 19, ...integer },
      { label: "Datos subidos (GB)", width: 18, ...number }, { label: "Datos descargados (GB)", width: 20, ...number },
      { label: "Energía informada (kWh)", width: 21, ...number }, { label: "Agua informada (m³)", width: 20, ...number },
      { label: "Emisiones informadas (kgCO₂e)", width: 23, ...number },
    ], digitalRows, [
      { label: "IDENTIFICACIÓN DEL SERVICIO", size: 5, color: evergreen },
      { label: "USO DEL SERVICIO", size: 4, color: evergreen },
      { label: "IMPACTO INFORMADO POR EL PROVEEDOR", size: 3, color: slate },
    ]),
    guideSheet(),
  ]);
}
