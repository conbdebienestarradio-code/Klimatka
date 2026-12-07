import { useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Plus, X } from "lucide-react";
import type { MeasurementModule } from "@shared/auth";
import {
  companyModuleSchema,
  companyModuleTemplates,
  type CompanyModuleDraft,
} from "@shared/company-modules";
import { appFetch } from "../lib/demo-api";

type Props = {
  modules: MeasurementModule[];
  isAdmin: boolean;
  onCreated: (module: MeasurementModule) => void;
  onCapture: (module: MeasurementModule) => void;
  onBrowse: (module: MeasurementModule) => void;
};

type Template = (typeof companyModuleTemplates)[number];
const factorFormat = new Intl.NumberFormat("es-VE", {
  maximumSignificantDigits: 15,
});
const monthFormat = new Intl.DateTimeFormat("es-VE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const validationMessages: Record<string, string> = {
  name: "Escribe un nombre de 2 a 120 caracteres.",
  metricName: "Indica qué quieres medir (hasta 80 caracteres).",
  unit: "Indica la unidad de medida (hasta 40 caracteres).",
  description: "La descripción no puede superar los 500 caracteres.",
  "emission.scope": "Selecciona un alcance compatible con el módulo.",
  "emission.factorValue":
    "Ingresa un valor de factor válido, entre 0 y 1 billón.",
  "emission.sourceReference":
    "Indica el documento, el año y la geografía del factor (de 5 a 500 caracteres).",
  "emission.validFrom": "Selecciona un mes de inicio válido.",
};

function ActiveModule({
  module,
  onCapture,
  onBrowse,
}: { module: MeasurementModule } & Pick<Props, "onCapture" | "onBrowse">) {
  const version = module.currentVersion;
  const hasFactor = version?.factorValue != null;
  const validFrom = hasFactor ? new Date(version.validFrom) : null;

  return (
    <li className="company-modules-card">
      <div className="company-modules-card-heading">
        <h3>{module.name}</h3>
        <span
          className={`company-modules-badge${hasFactor && version.sourceReference ? " company-modules-badge-factor" : ""}`}
        >
          {!hasFactor
            ? "Sin factor de GEI"
            : version.sourceReference
              ? "Factor documentado"
              : "Factor sin fuente documentada"}
        </span>
      </div>
      <p>
        <strong>Indicador:</strong> {module.metricName} · {module.unit}
      </p>
      {module.description && <p>{module.description}</p>}
      {hasFactor && (
        <div className="company-modules-factor">
          <p>
            <strong>
              {factorFormat.format(version.factorValue)} {version.factorUnit}
            </strong>
            {version.emissionScope && ` · Alcance ${version.emissionScope}`}
          </p>
          {version.sourceReference && (
            <p>
              <strong>Fuente:</strong> {version.sourceReference}
            </p>
          )}
          {validFrom && !Number.isNaN(validFrom.getTime()) && (
            <p>
              <strong>Aplica desde:</strong> {monthFormat.format(validFrom)}
            </p>
          )}
          {version.status === "PENDIENTE_VALIDACION_OFICIAL" && (
            <p>Pendiente de validación oficial</p>
          )}
        </div>
      )}
      <div className="company-modules-actions">
        <button
          type="button"
          className="button-primary"
          onClick={() => onCapture(module)}
          aria-label={`Registrar medición: ${module.name}`}
        >
          Registrar medición
        </button>
        <button
          type="button"
          className="button-secondary"
          onClick={() => onBrowse(module)}
          aria-label={`Ver registros: ${module.name}`}
        >
          Ver registros
        </button>
      </div>
    </li>
  );
}

export default function CompanyModulesView({
  modules,
  isAdmin,
  onCreated,
  onCapture,
  onBrowse,
}: Props) {
  const [selection, setSelection] = useState<Template | "custom" | null>(null);
  const [unit, setUnit] = useState("");
  const [scope, setScope] = useState<1 | 3 | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const template = selection === "custom" ? null : selection;
  const companyModules = modules.filter(
    (module) => module.active && module.companyTemplateId !== undefined,
  );
  const globalModules = modules.filter(
    (module) => module.active && module.companyTemplateId === undefined,
  );

  function openForm(choice: Template | "custom", button: HTMLButtonElement) {
    trigger.current = button;
    setUnit(choice === "custom" ? "" : choice.unit);
    setScope(null);
    setError("");
    setNotice("");
    setSelection(choice);
  }

  async function createModule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin || selection === null || saving) return;
    setError("");
    const fields = new FormData(event.currentTarget);
    const text = (name: string) => String(fields.get(name) ?? "").trim();
    const factor = text("factorValue");
    const month = text("month");
    const draft: CompanyModuleDraft = {
      templateId: selection === "custom" ? "custom" : selection.id,
      name: text("name"),
      metricName: text("metricName"),
      unit: text("unit"),
      description: text("description"),
      emission:
        scope === null
          ? null
          : {
              scope,
              factorValue: factor === "" ? NaN : Number(factor),
              sourceReference: text("sourceReference"),
              validFrom: month === "" ? "" : `${month}-01`,
            },
    };
    const parsed = companyModuleSchema.safeParse(draft);
    if (!parsed.success) {
      const path = parsed.error.issues[0]?.path.join(".") ?? "";
      setError(
        validationMessages[path] ??
          "Revisa los datos del módulo antes de activarlo.",
      );
      return;
    }

    setSaving(true);
    let created: MeasurementModule;
    try {
      const response = await appFetch("/api/environment/company-modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.id !== "string") {
        setError(
          typeof result?.message === "string" && result.message.trim()
            ? result.message
            : "No se pudo activar el módulo. Intenta de nuevo.",
        );
        return;
      }
      created = result;
    } catch {
      setError(
        "No se pudo conectar para activar el módulo. Revisa tu conexión e intenta de nuevo.",
      );
      return;
    } finally {
      setSaving(false);
    }
    setSelection(null);
    setNotice(`Se activó «${created.name}».`);
    onCreated(created);
  }

  return (
    <div className="company-modules-view">
      <div className="page-heading page-heading-small">
        <div>
          <span className="eyebrow">
            <span className="eyebrow-line" /> MEDICIÓN AMBIENTAL
          </span>
          <h1>Módulos adicionales</h1>
          <p>
            Consulta los módulos activos y registra las mediciones de tu
            empresa.
          </p>
        </div>
      </div>

      <section className="panel company-modules-panel" aria-labelledby="company-modules-active">
        <div className="company-modules-section-heading">
          <div>
            <h2 id="company-modules-active">Módulos activos de tu empresa</h2>
            <p>Estos módulos son exclusivos de tu empresa.</p>
          </div>
        </div>
        <p className={notice ? "auth-success" : "sr-only"} role="status">{notice}</p>
        {companyModules.length ? (
          <ul className="company-modules-grid">
            {companyModules.map((module) => <ActiveModule key={module.id} module={module} onCapture={onCapture} onBrowse={onBrowse} />)}
          </ul>
        ) : <p className="company-modules-empty">Aún no hay módulos adicionales activos para tu empresa.</p>}
      </section>

      {isAdmin && (
        <section
          className="panel company-modules-panel"
          aria-labelledby="company-modules-catalog"
        >
          <div className="company-modules-section-heading">
            <div>
              <h2 id="company-modules-catalog">Catálogo de plantillas</h2>
              <p>
                Adapta una plantilla a tu operación o define tu propio módulo.
              </p>
            </div>
            <button
              type="button"
              className="button-secondary"
              onClick={(event) => openForm("custom", event.currentTarget)}
            >
              <Plus size={15} aria-hidden="true" /> Crear desde cero
            </button>
          </div>
          <p className="company-modules-warning">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              Antes de activar un módulo, revisa los que ya existen. Registra
              cada actividad una sola vez para evitar duplicar consumos o
              emisiones.
            </span>
          </p>
          <ul className="company-modules-grid">
            {companyModuleTemplates.map((choice) => (
              <li key={choice.id} className="company-modules-card">
                <div className="company-modules-card-heading">
                  <h3>{choice.name}</h3>
                  <span className="company-modules-badge">
                    {choice.suggestedScope === 3
                      ? "Alcance 3 opcional"
                      : "Solo operativo"}
                  </span>
                </div>
                <p>{choice.description}</p>
                <p>
                  <strong>Unidad sugerida:</strong> {choice.unit}
                </p>
                <div className="company-modules-actions">
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={(event) => openForm(choice, event.currentTarget)}
                    aria-label={`Usar plantilla: ${choice.name}`}
                  >
                    Usar plantilla
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {globalModules.length > 0 && (
        <section
          className="panel company-modules-panel"
          aria-labelledby="company-modules-global"
        >
          <div className="company-modules-section-heading">
            <div>
              <h2 id="company-modules-global">Módulos generales activos</h2>
              <p>Definidos por Klimatka y disponibles para tu empresa.</p>
            </div>
          </div>
          <ul className="company-modules-grid">
            {globalModules.map((module) => (
              <ActiveModule
                key={module.id}
                module={module}
                onCapture={onCapture}
                onBrowse={onBrowse}
              />
            ))}
          </ul>
        </section>
      )}

      {isAdmin && (
        <Dialog.Root
          open={selection !== null}
          onOpenChange={(open) => {
            if (!open && !saving) setSelection(null);
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="modal-backdrop" />
            <Dialog.Content
              className="company-modules-dialog"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                trigger.current?.focus();
              }}
              onInteractOutside={(event) => event.preventDefault()}
            >
              <div className="modal-header">
                <div>
                  <Dialog.Title>
                    {template
                      ? `Activar: ${template.name}`
                      : "Crear módulo desde cero"}
                  </Dialog.Title>
                  <Dialog.Description>
                    Define qué vas a medir. Si no tienes un factor documentado,
                    registra solo el dato operativo.
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="icon-button modal-close"
                    disabled={saving}
                    aria-label="Cerrar"
                  >
                    <X size={17} aria-hidden="true" />
                  </button>
                </Dialog.Close>
              </div>
              <form
                className="capture-form"
                onSubmit={createModule}
                aria-busy={saving}
              >
                <fieldset className="company-modules-fields" disabled={saving}>
                  <div className="form-grid">
                    <label className="auth-field form-grid-span">
                      Nombre del módulo
                      <input
                        name="name"
                        defaultValue={template?.name ?? ""}
                        required
                        minLength={2}
                        maxLength={120}
                      />
                    </label>
                    <label className="auth-field">
                      Qué vas a medir
                      <input
                        name="metricName"
                        defaultValue={template?.metricName ?? ""}
                        required
                        maxLength={80}
                      />
                    </label>
                    <label className="auth-field">
                      Unidad de medida
                      <input
                        name="unit"
                        value={unit}
                        onChange={(event) => setUnit(event.target.value)}
                        required
                        maxLength={40}
                      />
                    </label>
                    <label className="auth-field form-grid-span">
                      Descripción (opcional)
                      <textarea
                        name="description"
                        rows={3}
                        defaultValue={template?.description ?? ""}
                        maxLength={500}
                      />
                    </label>
                  </div>
                  {template && (
                    <p className="company-modules-hint">
                      Al registrar, incluye:{" "}
                      {template.detailLabel.toLocaleLowerCase("es-VE")}.
                    </p>
                  )}
                  {selection === "custom" || template?.suggestedScope === 3 ? (
                    <div className="company-modules-emission form-grid">
                      <label className="auth-field form-grid-span">
                        Factor de gases de efecto invernadero (GEI)
                        <select
                          value={scope ?? ""}
                          onChange={(event) =>
                            setScope(
                              event.target.value === "1"
                                ? 1
                                : event.target.value === "3"
                                  ? 3
                                  : null,
                            )
                          }
                        >
                          <option value="">
                            Sin factor (solo dato operativo)
                          </option>
                          {selection === "custom" && (
                            <option value="1">
                              Factor documentado · Alcance 1
                            </option>
                          )}
                          <option value="3">
                            Factor documentado · Alcance 3
                          </option>
                        </select>
                      </label>
                      {scope !== null && (
                        <>
                          <label className="auth-field">
                            Valor del factor
                            <input
                              name="factorValue"
                              type="number"
                              min="0"
                              max="1000000000000"
                              step="any"
                              required
                              aria-describedby="company-module-factor-unit"
                            />
                            <small id="company-module-factor-unit">
                              kg CO₂e por {unit.trim() || "unidad de medida"}
                            </small>
                          </label>
                          <label className="auth-field">
                            Mes desde el que aplica
                            <input
                              name="month"
                              type="month"
                              required
                              aria-describedby="company-module-month-hint"
                            />
                            <small id="company-module-month-hint">
                              Formato AAAA-MM.
                            </small>
                          </label>
                          <label className="auth-field form-grid-span">
                            Fuente del factor
                            <textarea
                              name="sourceReference"
                              rows={2}
                              required
                              minLength={5}
                              maxLength={500}
                              aria-describedby="company-module-source-hint"
                            />
                            <small id="company-module-source-hint">
                              Incluye el documento o la tabla, el año y el país
                              o región donde aplica el factor.
                            </small>
                          </label>
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="company-modules-hint">
                      Esta plantilla es solo operativa: no calcula emisiones de
                      GEI.
                    </p>
                  )}
                </fieldset>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="form-submit-row">
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={saving}
                    >
                      Cancelar
                    </button>
                  </Dialog.Close>
                  <button
                    type="submit"
                    className="button-primary"
                    disabled={saving}
                  >
                    {saving ? "Activando…" : "Activar módulo"}
                  </button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
