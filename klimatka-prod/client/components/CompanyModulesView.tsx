import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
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
  demoMode: boolean;
  onModuleChange: (id: string, module: MeasurementModule | null) => void;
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

function ModuleCard({
  module,
  onCapture,
  onBrowse,
  management,
}: { module: MeasurementModule; management?: ReactNode } & Pick<Props, "onCapture" | "onBrowse">) {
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
        {module.active && (
          <button
            type="button"
            className="button-primary"
            onClick={() => onCapture(module)}
            aria-label={`Registrar medición: ${module.name}`}
          >
            Registrar medición
          </button>
        )}
        <button
          type="button"
          className="button-secondary"
          onClick={() => onBrowse(module)}
          aria-label={`Ver registros: ${module.name}`}
        >
          Ver registros
        </button>
        {management}
      </div>
    </li>
  );
}

export default function CompanyModulesView({
  modules,
  isAdmin,
  demoMode,
  onModuleChange,
  onCapture,
  onBrowse,
}: Props) {
  const [selection, setSelection] = useState<Template | "custom" | null>(null);
  const [unit, setUnit] = useState("");
  const [scope, setScope] = useState<1 | 3 | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingModuleId, setPendingModuleId] = useState<string | null>(null);
  const [moduleToDelete, setModuleToDelete] = useState<MeasurementModule | null>(null);
  const [manageError, setManageError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const activeHeading = useRef<HTMLHeadingElement>(null);
  const inactiveHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterToggle = useRef<boolean | null>(null);
  const template = selection === "custom" ? null : selection;
  const canManage = demoMode && isAdmin;
  const companyModules = modules.filter((module) => module.companyTemplateId !== undefined);
  const activeModules = companyModules.filter((module) => module.active);
  const inactiveModules = companyModules.filter((module) => !module.active);
  const globalModules = modules.filter(
    (module) => module.active && module.companyTemplateId === undefined,
  );

  useLayoutEffect(() => {
    if (focusAfterToggle.current === null) return;
    (focusAfterToggle.current ? activeHeading : inactiveHeading).current?.focus();
    focusAfterToggle.current = null;
  }, [modules]);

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
    onModuleChange(created.id, created);
  }

  async function manageModule(module: MeasurementModule, action: "toggle" | "delete") {
    if (!canManage || pendingModuleId) return;
    const deleting = action === "delete";
    setPendingModuleId(module.id);
    setManageError("");
    setNotice("");
    try {
      const response = await appFetch(`/api/environment/company-modules/${encodeURIComponent(module.id)}`, deleting ? {
        method: "DELETE",
      } : {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !module.active }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.message || "No se pudo actualizar el módulo. Intenta de nuevo.");
      }
      const updated: MeasurementModule | null = deleting ? null : await response.json();
      if (updated) focusAfterToggle.current = updated.active;
      onModuleChange(module.id, updated);
      if (deleting) {
        setModuleToDelete(null);
        setNotice(`Se eliminó «${module.name}».`);
      } else {
        setNotice(`Se ${updated?.active ? "reactivó" : "desactivó"} «${module.name}».`);
      }
    } catch (error) {
      setManageError(error instanceof Error ? error.message : "No se pudo actualizar el módulo.");
    } finally {
      setPendingModuleId(null);
    }
  }

  function renderCompanyModule(module: MeasurementModule) {
    return (
      <ModuleCard
        key={module.id}
        module={module}
        onCapture={onCapture}
        onBrowse={onBrowse}
        management={canManage && (
          <>
            <button
              type="button"
              className="button-secondary"
              disabled={pendingModuleId !== null}
              onClick={() => void manageModule(module, "toggle")}
              aria-label={`${module.active ? "Desactivar" : "Reactivar"}: ${module.name}`}
            >
              {module.active ? "Desactivar" : "Reactivar"}
            </button>
            <button
              type="button"
              className="button-secondary company-modules-delete"
              disabled={pendingModuleId !== null}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setManageError("");
                setModuleToDelete(module);
              }}
              aria-label={`Eliminar: ${module.name}`}
            >
              Eliminar
            </button>
          </>
        )}
      />
    );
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
            <h2 id="company-modules-active" ref={activeHeading} tabIndex={-1}>Módulos activos de tu empresa</h2>
            <p>Estos módulos son exclusivos de tu empresa.</p>
            {canManage && <p>En la demo puedes desactivar o reactivar módulos. Solo puedes eliminar los que no tienen registros. Los cambios se guardan en este navegador.</p>}
          </div>
        </div>
        <p className={notice ? "auth-success" : "sr-only"} role="status">{notice}</p>
        {manageError && !moduleToDelete && <p className="form-error" role="alert">{manageError}</p>}
        {activeModules.length ? (
          <ul className="company-modules-grid">{activeModules.map(renderCompanyModule)}</ul>
        ) : <p className="company-modules-empty">Aún no hay módulos adicionales activos para tu empresa.</p>}
      </section>

      {canManage && (
        <section className="panel company-modules-panel" aria-labelledby="company-modules-inactive" hidden={!inactiveModules.length}>
          <div className="company-modules-section-heading">
            <div>
              <h2 id="company-modules-inactive" ref={inactiveHeading} tabIndex={-1}>Módulos inactivos</h2>
              <p>No admiten nuevas mediciones. Los registros existentes se conservan.</p>
            </div>
          </div>
          <ul className="company-modules-grid">{inactiveModules.map(renderCompanyModule)}</ul>
        </section>
      )}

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
              <ModuleCard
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

      {canManage && (
        <AlertDialog.Root open={moduleToDelete !== null} onOpenChange={(open) => {
          if (!open && !pendingModuleId) {
            setModuleToDelete(null);
            setManageError("");
          }
        }}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="modal-backdrop" />
            <AlertDialog.Content className="company-modules-dialog company-modules-delete-dialog" onCloseAutoFocus={(event) => {
              event.preventDefault();
              (trigger.current?.isConnected ? trigger.current : activeHeading.current)?.focus();
            }}>
              <div className="modal-header">
                <div>
                  <AlertDialog.Title>Eliminar módulo</AlertDialog.Title>
                  <AlertDialog.Description>
                    Se eliminará «{moduleToDelete?.name}» de la demo en este navegador. Solo puedes eliminar módulos sin registros. Esta acción no se puede deshacer.
                  </AlertDialog.Description>
                </div>
              </div>
              {manageError && <p className="form-error" role="alert">{manageError}</p>}
              <div className="form-submit-row">
                <AlertDialog.Cancel asChild>
                  <button type="button" className="button-secondary" disabled={pendingModuleId !== null}>Cancelar</button>
                </AlertDialog.Cancel>
                <button
                  type="button"
                  className="button-secondary company-modules-delete"
                  disabled={pendingModuleId !== null}
                  onClick={() => { if (moduleToDelete) void manageModule(moduleToDelete, "delete"); }}
                >
                  {pendingModuleId ? "Eliminando…" : "Eliminar módulo"}
                </button>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}
    </div>
  );
}
