import { describe, expect, it, vi } from "vitest";
import writeXlsxFile, { type CellObject } from "write-excel-file/browser";
import type { CalculationResult } from "@shared/environment";
import {
  buildEnvironmentalReportPdf,
  buildMeasurementCsv,
  createEnvironmentalReport,
} from "./environment-report";
import { buildMeasurementWorkbook, buildVolunteeringWorkbook } from "./measurement-matrix";
import { emissionsByScope } from "./emissions-by-scope";

vi.mock("write-excel-file/browser", () => ({ default: vi.fn() }));

function makeRun(
  overrides: Partial<CalculationResult> = {},
): CalculationResult {
  return {
    calculationId: "run-1",
    category: "ELECTRICITY",
    scope: "Scope 2 location-based",
    activityValue: 1000,
    activityUnit: "kWh",
    normalizedValue: 1000,
    normalizedUnit: "kWh",
    geography: "VE",
    reportingPeriod: "2025-01",
    metricValue: 2,
    metricUnit: "tCO2e",
    co2eTotalTonnes: 2,
    factorUsed: "GRID-VE",
    factorValue: 0.45,
    factorUnit: "kgCO2e/kWh",
    factorStatus: "PENDIENTE_VALIDACION_OFICIAL",
    sourceReference: "Factura ene-2025",
    fallbackApplied: true,
    uncertaintyPct: 30,
    dataQualityScore: 8,
    dataQualityRating: "Media-alta",
    dataQualityTier: "Tier 2",
    thresholdStatus: "NORMAL",
    warnings: ["Factor nacional pendiente"],
    validation: [],
    breakdown: {},
    snapshot: {
      activity: {
        facilityName: "Sede principal",
        source: 2,
        quality: {
          source: 2,
          measurement: 2,
          temporalRepresentativeness: 1,
          operationalRepresentativeness: 1,
          traceability: 2,
        },
      },
      recommendations: [],
      factorSourceReference: "SRC-001",
    },
    createdAt: "2025-02-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("emissions by scope", () => {
  it("groups subcategories and keeps contractual electricity separate from the grid", () => {
    const totals = emissionsByScope([
      makeRun({ scope: "Scope 1", category: "FUEL", co2eTotalTonnes: 1 }),
      makeRun({ scope: "Scope 1 · Fugas fugitivas", category: "REFRIGERANT", co2eTotalTonnes: 2 }),
      makeRun(),
      makeRun({ scope: "Scope 2 · Market-based", co2eTotalTonnes: 5 }),
      makeRun({ scope: "Scope 2", snapshot: { activity: { subcategory: "MARKET_BASED" } }, co2eTotalTonnes: 3 }),
      makeRun({ scope: "Scope 3 · Residuos", category: "WASTE", co2eTotalTonnes: 4 }),
      makeRun({ scope: "Scope 3 · Materiales", category: "MATERIAL", co2eTotalTonnes: 6 }),
    ]);
    expect(totals).toEqual({ direct: 3, grid: 2, contractual: 8, indirect: 10 });
  });

  it("preserves measured zero and does not count excluded or unassigned emissions", () => {
    const totals = emissionsByScope([
      makeRun({ scope: "Scope 1", co2eTotalTonnes: 0 }),
      makeRun({ co2eTotalTonnes: null }),
      makeRun({ scope: "Scope 3", dataQualityRating: "Insuficiente" }),
      makeRun({ scope: "Scope 3", digitalUsage: { provider: "Proveedor de prueba" } }),
      makeRun({ scope: "Scope 3", category: "INTERNET" }),
      makeRun({ scope: "Scope 3", co2eTotalTonnes: Number.NaN }),
      makeRun({ scope: "Huella hídrica operacional", category: "WATER" }),
    ]);
    expect(totals).toEqual({ direct: 0, grid: null, contractual: null, indirect: null });
  });
});

describe("environmental executive PDF report", () => {
  it("excludes insufficient-quality runs from trusted totals", () => {
    const report = createEnvironmentalReport(
      null,
      [],
      [
        makeRun(),
        makeRun({
          calculationId: "run-2",
          dataQualityRating: "Insuficiente",
          co2eTotalTonnes: 100,
        }),
        makeRun({
          calculationId: "run-3",
          category: "AIR",
          scope: "No aplica",
          co2eTotalTonnes: null,
          metricValue: 12,
          metricUnit: "kg PM10",
          snapshot: {
            airClassification: "PM10",
            activity: {
              facilityName: "Sede principal",
              quality: {
                source: 2,
                measurement: 2,
                temporalRepresentativeness: 1,
                operationalRepresentativeness: 1,
                traceability: 2,
              },
            },
            recommendations: [],
          },
        }),
      ],
    );

    expect(report.runCount).toBe(2);
    expect(report.excludedUnreliableCount).toBe(1);
    expect(report.emissionsTonnes).toBe(2);
    expect(report.emissionsByScope).toEqual([
      { scope: "Scope 2 location-based", tonnes: 2 },
    ]);
    expect(report.dataQuality.meanScore).toBe(8);
  });

  it("summarizes digital usage and keeps provider-reported impacts separate", () => {
    const ai = makeRun({
      calculationId: "ai-1",
      category: "AI",
      scope: "Uso digital · GEI reportado fuera del inventario",
      activityValue: 125,
      activityUnit: "solicitudes",
      normalizedValue: 125,
      normalizedUnit: "solicitudes",
      co2eTotalTonnes: null,
      digitalUsage: {
        provider: "Proveedor IA",
        model: "Modelo A",
        inputTokens: 9000,
        outputTokens: 2500,
        reportedEnergyKwh: 4,
        reportedWaterM3: 0.5,
        reportedCo2eKg: 2.2,
      },
      snapshot: {
        activity: {
          facilityName: "Sede principal",
          subcategory: "GENERATIVE",
          sourceType: "REGISTRO_OPERATIVO",
          quality: {
            source: 2,
            measurement: 2,
            temporalRepresentativeness: 2,
            operationalRepresentativeness: 2,
            traceability: 2,
          },
        },
        recommendations: [],
      },
    });
    const internet = makeRun({
      calculationId: "internet-1",
      category: "INTERNET",
      scope: "Uso digital · impacto no cuantificado",
      activityValue: 15,
      activityUnit: "GB",
      normalizedValue: 15,
      normalizedUnit: "GB",
      co2eTotalTonnes: null,
      digitalUsage: {
        provider: "Proveedor internet",
        uploadGb: 3,
        downloadGb: 12,
      },
      snapshot: {
        activity: {
          facilityName: "Sede principal",
          subcategory: "FIXED",
          sourceType: "FACTURA_COMERCIAL",
          quality: {
            source: 2,
            measurement: 2,
            temporalRepresentativeness: 2,
            operationalRepresentativeness: 2,
            traceability: 2,
          },
        },
        recommendations: [],
      },
    });
    const report = createEnvironmentalReport(null, [], [ai, internet]);
    expect(report.emissionsTonnes).toBeNull();
    expect(report.electricityKwh).toBeNull();
    expect(report.waterM3).toBeNull();
    expect(report.wasteTonnes).toBeNull();
    expect(report.digitalUsage.ai.usageTotal).toBe(125);
    expect(report.digitalUsage.ai.inputTokens.value).toBe(9000);
    expect(report.digitalUsage.ai.reportedCo2eKg.value).toBe(2.2);
    expect(report.digitalUsage.internet.usageTotal).toBe(15);
    expect(report.digitalUsage.internet.uploadGb.value).toBe(3);

    const csv = buildMeasurementCsv([ai, internet]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("GEI digital reportado kgCO2e");
    expect(csv).toContain("Proveedor IA");
    expect(csv).toContain('"4","0.5","2.2",,"Uso digital');
  });

  it("keeps the Power BI CSV headers and measurement values consistent", () => {
    const template = buildMeasurementCsv([]);
    const [headers, row, ...extraRows] = buildMeasurementCsv([makeRun()]).split("\r\n");

    expect(template).toBe(headers);
    expect(template).toMatch(/^\uFEFF"Periodo","Instalacion","Modulo"/);
    expect(row).toContain('"2025-01","Sede principal"');
    expect(row).toContain('"1000","kWh"');
    expect(extraRows).toHaveLength(0);
  });

  it("escapes spreadsheet formulas in exported text values", () => {
    const run = makeRun({ digitalUsage: { provider: "=2+2" } });
    expect(buildMeasurementCsv([run])).toContain('"\'=2+2"');
  });

  it("generates a PDF document instead of a serialized data file", () => {
    const report = createEnvironmentalReport(null, [], [makeRun()]);
    const pdf = buildEnvironmentalReportPdf(report);
    const output = pdf.output("arraybuffer");
    const signature = String.fromCharCode(
      ...new Uint8Array(output).slice(0, 4),
    );

    expect(signature).toBe("%PDF");
    expect(output.byteLength).toBeGreaterThan(1000);
    expect(
      pdf.output().match(/\/Subtype \/Image/g)?.length,
    ).toBeGreaterThanOrEqual(2);
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(pdf.getNumberOfPages()).toBeLessThan(9);
  });
});

function writtenSheets() {
  return vi.mocked(writeXlsxFile).mock.lastCall?.[0] as { sheet: string; data: CellObject[][]; stickyRowsCount?: number }[];
}

const workbookCatalog = {
  fuels: [{ code: "DIESEL_GENERIC", name: "Diésel", unit: "liter" }, { code: "NATGAS_INDUSTRIAL", name: "Gas natural", unit: "m3" }],
  water: [{ code: "MUNICIPAL_SUPPLY", name: "Suministro municipal" }],
  wasteDestinations: [], materials: [], packaging: [], refrigerants: [],
  modules: [{ id: "DISTANCE", name: "Distancia recorrida", unit: "km" }],
};

function values(row: CellObject[]) {
  return row.map(({ value }) => value);
}

const workbookSheets = ["Consolidado", "Indicadores y metas", "Serie mensual", "Electricidad", "Combustibles", "Agua", "Residuos", "Materiales", "Empaques", "Refrigerantes", "Emisiones al aire", "Inteligencia artificial", "Internet", "Distancia recorrida", "Guía de uso"];

describe("volunteering workbook", () => {
  it("exports just the chosen activities with a currency and numeric totals, not environmental indicators", () => {
    const record = {
      id: "activity-1", reference: "VOL-ACTIVITY-1", createdByUserId: "member-1",
      date: "2026-06-14", name: "Jornada de lectura", hoursPerParticipant: 2.5,
      participants: 5, hourlyRate: 8.25, currency: "VES", peopleReached: 15, totalHours: 12.5, totalValue: 103.13,
    };
    buildVolunteeringWorkbook("Empresa de prueba", [record]);
    const sheets = writtenSheets();
    expect(sheets.map(({ sheet }) => sheet)).toEqual(["Voluntariado"]);
    expect(sheets[0].data).toHaveLength(6);
    expect(values(sheets[0].data[4])).toEqual([
      "Referencia", "Fecha de la actividad", "Nombre de la actividad", "Horas por participante", "Participantes",
      "Valor por hora por participante", "Moneda local", "Personas impactadas", "Horas totales aportadas", "Equivalente monetario total",
    ]);
    expect(values(sheets[0].data[5])).toEqual(["VOL-ACTIVITY-1", "2026-06-14", "Jornada de lectura", 2.5, 5, 8.25, "VES", 15, 12.5, 103.13]);
  });
});

describe("measurement workbook", () => {
  it("embeds the Klimatka wordmark in the top-left corner of every sheet", () => {
    buildMeasurementWorkbook(workbookCatalog);
    for (const sheet of writtenSheets()) {
      expect(sheet).toHaveProperty("images", [expect.objectContaining({
        anchor: { row: 1, column: 1 },
        content: expect.any(ArrayBuffer),
        contentType: "image/png",
        title: "Klimatka",
      })]);
      expect(sheet.data[0][2].value).toBe("Generado por Klimatka");
    }
  });

  it("opens each measurement sheet at 85% zoom", () => {
    buildMeasurementWorkbook(workbookCatalog);
    for (const sheet of writtenSheets().filter(({ sheet }) => sheet !== "Guía de uso")) {
      expect(sheet).toHaveProperty("zoomScale", 0.85);
    }
  });

  it("prefills indicators and suggested units, leaving only data-entry values blank", () => {
    buildMeasurementWorkbook(workbookCatalog);
    const [main, goals, monthly, electricity, , water, waste, , , , , ai, internet, , guide] = writtenSheets();

    expect(writtenSheets().map(({ sheet }) => sheet)).toEqual(workbookSheets);
    expect(main.stickyRowsCount).toBe(5);
    expect(values(main.data[4])).toEqual([
      "Indicador ambiental", "Tipo o detalle", "Cantidad medida", "Unidad", "Mes y año", "Sede o instalación", "País o región", "Tipo de fuente", "Documento de respaldo",
    ]);
    const rows = main.data.slice(5);
    expect(values(rows[0])).toEqual([
      "Consumo de electricidad", "Electricidad de la red", undefined, "kWh", undefined, undefined, undefined, undefined, undefined,
    ]);
    expect(rows.map((row) => values(row).slice(0, 4))).toEqual(expect.arrayContaining([
      ["Consumo de combustible", "Diésel", undefined, "Litros (L)"],
      ["Consumo de combustible", "Gas natural", undefined, "m³"],
      ["Consumo de agua", "Suministro municipal", undefined, "m³"],
      ["Indicador personalizado", "Distancia recorrida", undefined, "km"],
    ]));
    expect(rows.every((row) => row[0].value && !row[2].value && row.slice(4).every(({ value }) => value === undefined))).toBe(true);
    expect(rows[0][2].backgroundColor).not.toBe(rows[0][0].backgroundColor);
    expect(values(water.data[4]).slice(5, 7)).toEqual(["Agua descargada (m³)", "Agua reutilizada (m³)"]);
    expect(water.data[5][6].value).toBeUndefined();
    expect(values(water.data[4]).slice(-6)).toEqual(["Punto o uso del agua", "Características o método de estimación", "Días cubiertos", "Promedio diario (unidad/día)", "Meta de ahorro (%)", "Acción de mejora"]);
    expect(water.data[2][0].value).toContain("Recuperación de condensado");
    expect(water.data[5].slice(-3)[0]).toMatchObject({ type: "Formula", value: '=IF(AND(ISNUMBER(B6),ISNUMBER(O6),O6>0),B6/O6,"")' });
    expect(values(waste.data[4])).toContain("Tipo de residuo");
    expect(waste.data[2][0].value).toContain("Residuos electrónicos");
    expect(monthly.data.slice(5).map((row) => row[0].value)).toEqual(["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]);
    expect(monthly.data[5][1].value).toBeUndefined();
    expect(goals.data[5][2]).toMatchObject({ type: "Formula", value: '=IF(COUNT(\'Serie mensual\'!B6:B17)=0,"",SUM(\'Serie mensual\'!B6:B17))' });
    expect(goals.data[5][10]).toMatchObject({ value: undefined, format: "0.00%", backgroundColor: "#fff6df" });
    expect(goals.data[5][11]).toMatchObject({ type: "Formula" });
    expect(goals.data[5][12]).toMatchObject({ type: "Formula", format: "0.00%" });
    expect(values(electricity.data[5]).slice(5, 7)).toEqual(["—", "—"]);
    expect(values(electricity.data[6]).slice(5, 7)).toEqual([undefined, undefined]);
    expect(values(ai.data[5]).slice(0, 3)).toEqual(["IA generativa", undefined, "Solicitudes"]);
    expect(values(internet.data[5]).slice(0, 3)).toEqual(["Conexión fija", undefined, "GB"]);
    expect(rows.map((row) => row[0].value)).toEqual(expect.arrayContaining(["Uso de inteligencia artificial", "Tráfico de internet"]));
    expect(guide.data[2][0].value).toContain("no modifica los registros");
  });

  it("keeps the standard indicators when the activity catalog is unavailable", () => {
    buildMeasurementWorkbook(null);
    expect(writtenSheets()[0].data.slice(5).map((row) => row[0].value)).toContain("Consumo de agua");
  });

  it("exports labeled measurements, preserving actual zero values and only recorded digital fields", () => {
    const fuel = makeRun({
      category: "FUEL", activityUnit: "liter", activityValue: 125.75, co2eTotalTonnes: 0,
      snapshot: { activity: { subcategory: "DIESEL_GENERIC", facilityName: "Sede norte", sourceType: "MEDICION_DIRECTA", sourceReference: "Bitácora de combustible" } },
    });
    const digital = makeRun({
      category: "AI", activityUnit: "solicitudes", sourceReference: "Informe del proveedor", co2eTotalTonnes: null,
      digitalUsage: { provider: "=2+2", inputTokens: 1200, reportedCo2eKg: 2.2 },
      snapshot: { activity: { subcategory: "GENERATIVE", facilityName: "Sede norte" } },
    });
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "Enero 2025", period: "2025-01", runs: [fuel, digital] });
    const [, main, , , , fuels, , , , , , , usage] = writtenSheets();

    expect(writtenSheets().map(({ sheet }) => sheet)).toEqual(["Resumen de emisiones", ...workbookSheets]);
    expect(main.data[2][0].value).toContain("Mi empresa  ·  Período: Enero 2025  ·  2 mediciones");
    expect(values(main.data[5]).slice(0, 10)).toEqual([
      "Consumo de combustible", "Diésel", 125.75, "Litros (L)", new Date("2025-01-01T00:00:00.000Z"),
      "Sede norte", "Venezuela", "Medición directa", "Bitácora de combustible", 0,
    ]);
    expect(main.data[6][8].value).toBe("Informe del proveedor");
    expect(main.data[6][9].value).toBeUndefined();
    expect(usage.data.slice(5)).toHaveLength(1);
    expect(values(fuels.data[5]).slice(0, 3)).toEqual(["Diésel", 125.75, "Litros (L)"]);
    expect(values(usage.data[4]).slice(5, 8)).toEqual(["Proveedor", "Tokens de entrada", "Emisiones informadas (kgCO₂e)"]);
    expect(usage.data[5][5]).toMatchObject({ value: "=2+2", type: String });
    expect(usage.data[5][7]).toMatchObject({ type: Number, value: 2.2 });
  });

  it("shows recorded module fields and labels modules without measurements", () => {
    const water = makeRun({ category: "WATER", activityUnit: "m3", snapshot: { activity: { subcategory: "MUNICIPAL_SUPPLY", reusedM3: 0 } } });
    const waste = makeRun({ category: "WASTE", snapshot: { activity: { wasteHazardous: false } } });
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "2025", period: "2025", runs: [water, waste] });
    const [, main, , , , , waterSheet, wasteSheet, , , , , ai] = writtenSheets();

    expect(values(main.data[6]).slice(0, 2)).toEqual(["Residuos generados", "Destino no informado"]);
    expect(waterSheet.data[4][5].value).toBe("Agua reutilizada (m³)");
    expect(waterSheet.data[5][5].value).toBe(0);
    expect(wasteSheet.data[4][5].value).toBe("Clasificación del residuo");
    expect(wasteSheet.data[5][5].value).toBe("No peligroso");
    expect(ai.data.slice(5)).toHaveLength(1);
    expect(ai.data[5][0].value).toContain("Sin mediciones en este módulo");
  });

  it("summarizes recorded months without projecting them or mixing electrical methods", () => {
    const runs = [
      makeRun({ reportingPeriod: "2025-01", co2eTotalTonnes: 2, normalizedValue: 100 }),
      makeRun({ reportingPeriod: "2025-01", scope: "Scope 2 · Market-based", co2eTotalTonnes: 9, normalizedValue: 120 }),
      makeRun({ reportingPeriod: "2025-04", category: "WATER", normalizedValue: 1.5, co2eTotalTonnes: 0 }),
      makeRun({ reportingPeriod: "2025-04", category: "WASTE", normalizedValue: 0, co2eTotalTonnes: null }),
      makeRun({ reportingPeriod: "2025-04", category: "WASTE", normalizedValue: 200, dataQualityRating: "Insuficiente" }),
      makeRun({ reportingPeriod: "2025-04", category: "AI", co2eTotalTonnes: 40 }),
      makeRun({ reportingPeriod: "2025-12", category: "FUEL", co2eTotalTonnes: 3 }),
      makeRun({ reportingPeriod: "2024-12", category: "FUEL", co2eTotalTonnes: 100 }),
    ];
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "2025", period: "2025", runs });
    const [summary, main, goals, monthly] = writtenSheets();
    expect(summary.sheet).toBe("Resumen de emisiones");
    expect(main.data.slice(5)).toHaveLength(7);
    expect(values(summary.data[4])).toEqual(["Período", "Total GEI · factor de red (tCO₂e)", "Electricidad · factor contractual (tCO₂e)"]);
    expect(summary.data.slice(5, -1)).toHaveLength(13);
    expect(values(summary.data[5])).toEqual(["Total anual registrado · 2025", 5, 9]);
    expect(values(summary.data[6])).toEqual(["Enero 2025", 2, 9]);
    expect(values(summary.data[7])).toEqual(["Febrero 2025", "Sin datos", "Sin datos"]);
    expect(values(summary.data[9])).toEqual(["Abril 2025", 0, "Sin datos"]);
    expect(values(summary.data[17])).toEqual(["Diciembre 2025", 3, "Sin datos"]);
    expect(values(monthly.data[5]).slice(0, 7)).toEqual(["Enero", 2, 100, undefined, undefined, 120, 9]);
    expect(values(monthly.data[8]).slice(0, 7)).toEqual(["Abril", 0, undefined, 1500, 0, undefined, undefined]);
    expect(values(goals.data[5]).slice(2, 8)).toEqual([5, 2, 0, undefined, 3, 3]);
    expect(values(goals.data[7]).slice(2, 8)).toEqual([1500, undefined, 1500, undefined, undefined, 1]);
    expect(values(goals.data[8]).slice(2, 8)).toEqual([0, undefined, 0, undefined, undefined, 1]);
  });

  it("shows the annual total in a monthly download without adding other months to the detail or monthly KPIs", () => {
    const runs = [makeRun(), makeRun({ reportingPeriod: "2025-02", co2eTotalTonnes: 3 })];
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "Enero 2025", period: "2025-01", runs });
    const [summary, main, goals, monthly, electricity] = writtenSheets();
    expect(summary.data.slice(5, -1).map(values)).toEqual([
      ["Total anual registrado · 2025", 5, "Sin datos"],
      ["Enero 2025", 2, "Sin datos"],
    ]);
    expect(main.data.slice(5)).toHaveLength(1);
    expect(electricity.data.slice(5)).toHaveLength(1);
    expect(goals.data[4][2].value).toBe("Total del mes");
    expect(values(goals.data[5]).slice(2, 8)).toEqual([2, "—", "—", "—", "—", 1]);
    expect(monthly.data.slice(5).map((row) => row[0].value)).toEqual(["Enero"]);
  });

  it("exports only the filtered module sheets and preserves their exact rows across years", () => {
    const runs = [
      makeRun({ calculationId: "AGUA-2024", category: "WATER", scope: "Huella hídrica operacional", reportingPeriod: "2024-12", activityValue: 17, snapshot: { activity: { subcategory: "MUNICIPAL_SUPPLY", reusedM3: 3 } } }),
      makeRun({ calculationId: "AGUA-2025", category: "WATER", scope: "Huella hídrica operacional", reportingPeriod: "2025-01", activityValue: 23, snapshot: { activity: { subcategory: "MUNICIPAL_SUPPLY", reusedM3: 6 } } }),
    ];
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "Todos los períodos", moduleLabel: "Agua", runs });

    expect(writtenSheets().map(({ sheet }) => sheet)).toEqual(["Agua"]);
    const [water] = writtenSheets();
    expect(water.data[2][0].value).toContain("Filtro: Agua");
    const columns = values(water.data[4]);
    expect(columns).toContain("Agua reutilizada (m³)");
    expect(columns).toContain("Factor aplicado");
    expect(water.data.slice(5).map((row) => row[columns.indexOf("ID del cálculo")].value)).toEqual(["AGUA-2024", "AGUA-2025"]);
    expect(water.data[5][columns.indexOf("Agua reutilizada (m³)")].value).toBe(3);
    expect(water.data[5][columns.indexOf("Promedio diario (unidad/día)")]).toMatchObject({ type: "Formula", value: '=IF(AND(ISNUMBER(B6),ISNUMBER(R6),R6>0),B6/R6,"")' });
  });

  it("leaves unrelated custom modules out of a filtered download", () => {
    const runs = [makeRun({ category: "CUSTOM", scope: "Indicador ambiental · Proyectos históricos", snapshot: { measurementModule: { moduleId: "ARCHIVED" } } })];
    buildMeasurementWorkbook(workbookCatalog, { companyName: "Mi empresa", periodLabel: "2025", moduleLabel: "Proyectos históricos", runs });
    expect(writtenSheets().map(({ sheet }) => sheet)).toEqual(["Proyectos históricos"]);
    expect(writtenSheets()[0].data.slice(5)).toHaveLength(1);
  });

  it("includes individual custom modules and keeps Excel sheet names valid and unique", () => {
    const custom = makeRun({ category: "CUSTOM", activityUnit: "km", scope: "Indicador ambiental · Distancia 2025", snapshot: { activity: { subcategory: "DISTANCE" } } });
    const historical = makeRun({ category: "CUSTOM", scope: "Indicador ambiental · Proyectos históricos", snapshot: { activity: { subcategory: "ARCHIVED" } } });
    const longName = "Un módulo: con nombre largo / con signos []?*";
    const catalog = { ...workbookCatalog, modules: [...workbookCatalog.modules,
      { id: "OTHER", name: "agua", unit: "kg" }, { id: "LONG", name: longName, unit: "kg" }, { id: "LONG_2", name: longName, unit: "kg" },
      { id: "SUMMARY", name: "Resumen de emisiones", unit: "kg" },
    ] };
    buildMeasurementWorkbook(catalog, { companyName: "Mi empresa", periodLabel: "2025", period: "2025", runs: [custom, historical] });
    const names = writtenSheets().map(({ sheet }) => sheet);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    expect(names.every((name) => name.length <= 31 && !/[\\/:[\]?*]/.test(name))).toBe(true);
    expect(names).toContain("agua (2)");
    expect(names).toContain("Resumen de emisiones (2)");
    expect(writtenSheets().find(({ sheet }) => sheet === "Distancia recorrida")?.data[5][0].value).toBe("Distancia 2025");
    expect(writtenSheets().find(({ sheet }) => sheet === "Proyectos históricos")?.data[5][0].value).toBe("Proyectos históricos");
  });
});
