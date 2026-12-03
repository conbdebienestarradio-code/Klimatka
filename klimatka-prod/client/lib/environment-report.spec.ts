import { describe, expect, it, vi } from "vitest";
import writeXlsxFile, { type CellObject } from "write-excel-file/browser";
import type { CalculationResult } from "@shared/environment";
import {
  buildEnvironmentalReportPdf,
  buildMeasurementCsv,
  createEnvironmentalReport,
} from "./environment-report";
import { buildMeasurementWorkbook } from "./measurement-matrix";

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

describe("measurement workbook", () => {
  it("provides styled blank rows and a separate guide without sample measurements", () => {
    buildMeasurementWorkbook();
    const sheets = writtenSheets();

    expect(sheets.map(({ sheet }) => sheet)).toEqual(["Mediciones", "Uso digital", "Guía de uso"]);
    expect(sheets[0].stickyRowsCount).toBe(5);
    expect(sheets[0].data[4].map(({ value }) => value)).toContain("Documento de respaldo");
    expect(sheets[0].data[4][0].backgroundColor).not.toBe(sheets[0].data[4][9].backgroundColor);
    expect(sheets.slice(0, 2).every(({ data }) => data.slice(5).flat().every(({ value }) => value === undefined))).toBe(true);
    expect(sheets[2].data[2][0].value).toContain("no modifica los registros");
  });

  it("labels measurements in Spanish and preserves typed values and digital impact separately", () => {
    const fuel = makeRun({
      category: "FUEL", activityUnit: "liter", activityValue: 125.75, co2eTotalTonnes: 0,
      snapshot: { activity: { subcategory: "DIESEL_GENERIC", facilityName: "Sede norte", sourceType: "MEDICION_DIRECTA", sourceReference: "Bitácora de combustible" } },
    });
    const digital = makeRun({
      category: "AI", co2eTotalTonnes: null,
      digitalUsage: { provider: "=2+2", inputTokens: 1200, reportedCo2eKg: 2.2 },
      snapshot: { activity: { subcategory: "GENERATIVE", facilityName: "Sede norte" } },
    });
    buildMeasurementWorkbook({
      companyName: "Mi empresa", periodLabel: "Enero 2025", runs: [fuel, digital],
      catalog: { fuels: [{ code: "DIESEL_GENERIC", name: "Diésel" }], water: [], wasteDestinations: [], materials: [], packaging: [], refrigerants: [], modules: [] },
    });
    const [main, usage] = writtenSheets();

    expect(main.data[2][0].value).toContain("Mi empresa  ·  Período: Enero 2025  ·  2 mediciones");
    expect(main.data[5].slice(0, 10).map(({ value }) => value)).toEqual([
      new Date("2025-01-01T00:00:00.000Z"), "Sede norte", "Combustible", "Diésel", 125.75, "Litros (L)", "Venezuela", "Medición directa", "Bitácora de combustible", 0,
    ]);
    expect(main.data[6][9].value).toBeUndefined();
    expect(usage.data.slice(5)).toHaveLength(1);
    expect(usage.data[5][3]).toMatchObject({ value: "=2+2", type: undefined });
    expect(usage.data[5][11]).toMatchObject({ type: Number, value: 2.2 });
  });
});
