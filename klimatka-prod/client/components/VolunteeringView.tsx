import * as Dialog from "@radix-ui/react-dialog";
import { Download, HandHeart, LoaderCircle, Pencil, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { volunteeringCurrencies, volunteeringLimits, volunteeringSchema, volunteeringTotals, type VolunteeringRecord } from "@shared/volunteering";
import { appFetch } from "../lib/demo-api";

const endpoint = "/api/volunteering";
const quantities = new Intl.NumberFormat("es-VE", { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("es-VE", { month: "long", year: "numeric", timeZone: "UTC" });
const currencyNames = new Intl.DisplayNames("es-VE", { type: "currency" });
const currencies = volunteeringCurrencies.map((code) => ({ code, label: `${code} — ${currencyNames.of(code)}` }));

function money(amount: number, currency: string, rate = false) {
  return new Intl.NumberFormat("es-VE", {
    style: "currency", currency, currencyDisplay: "code",
    ...(rate ? { maximumFractionDigits: 4 } : {}),
  }).format(amount);
}

function searchKey(value: string) {
  return value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export default function VolunteeringView({ companyName, isAdmin, userId }: { companyName: string; isAdmin: boolean; userId: string }) {
  const [records, setRecords] = useState<VolunteeringRecord[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [selection, setSelection] = useState<VolunteeringRecord | null>();
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("");
  const [notice, setNotice] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    appFetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: VolunteeringRecord[] = await response.json();
        if (!controller.signal.aborted) {
          setRecords(data);
          setStatus("ready");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [loadAttempt]);

  const search = searchKey(query);
  const months = [...new Set([...records.map((record) => record.date.slice(0, 7)), ...(month ? [month] : [])])].sort().reverse();
  const filtered = records.filter((record) => (!month || record.date.startsWith(`${month}-`)) && searchKey(`${record.name} ${record.reference}`).includes(search));
  const totals = filtered.reduce((sum, record) => ({
    hundredths: sum.hundredths + Math.round(record.totalHours * 100),
    people: sum.people + record.peopleReached,
  }), { hundredths: 0, people: 0 });

  const openForm = (button: HTMLButtonElement, record: VolunteeringRecord | null) => {
    trigger.current = button;
    setNotice("");
    setSelection(record);
  };
  const onSaved = (record: VolunteeringRecord) => {
    setRecords((current) => [record, ...current.filter((entry) => entry.id !== record.id)].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)));
    setNotice(`${selection ? "Actividad actualizada" : "Actividad registrada"}. Referencia: ${record.reference}`);
    setSelection(undefined);
  };
  const download = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      const { buildVolunteeringWorkbook } = await import("../lib/measurement-matrix");
      await buildVolunteeringWorkbook(companyName, filtered).toFile(`registros-voluntariado${month ? `-${month}` : ""}.xlsx`);
    } catch {
      setDownloadError("No se pudo descargar el Excel. Inténtalo de nuevo.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section aria-labelledby="volunteering-heading" className="volunteering-view">
      <div className="page-heading page-heading-small">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> IMPACTO SOCIAL POSITIVO</div>
          <h1 id="volunteering-heading">Voluntariado empresarial</h1>
          <p>Registra las actividades de voluntariado de tu empresa, el tiempo aportado y las personas impactadas.</p>
        </div>
        <button type="button" className="button-primary" ref={newButton} disabled={status !== "ready"} onClick={(event) => openForm(event.currentTarget, null)}>
          <Plus size={17} aria-hidden="true" /> Registrar actividad
        </button>
      </div>
      {notice && <p className="notice-bar volunteering-notice" role="status">{notice}</p>}
      {status === "ready" && (
        <dl className="volunteering-stats" aria-label="Totales de los registros filtrados">
          <div className="panel"><dt>Actividades registradas</dt><dd>{quantities.format(filtered.length)}</dd></div>
          <div className="panel"><dt>Horas aportadas</dt><dd>{quantities.format(totals.hundredths / 100)} <small>h</small></dd></div>
          <div className="panel"><dt>Personas impactadas</dt><dd>{quantities.format(totals.people)}<small className="volunteering-stats-note">Suma por actividad, no de personas únicas</small></dd></div>
        </dl>
      )}
      <div className="panel records-panel volunteering-records">
        <div className="panel-heading"><h2>Registros de voluntariado</h2></div>
        {status === "loading" && <p className="volunteering-feedback" role="status">Cargando actividades de voluntariado…</p>}
        {status === "error" && <div className="volunteering-feedback"><p role="alert">No se pudieron cargar las actividades de voluntariado.</p><button type="button" className="button-secondary" onClick={() => { setStatus("loading"); setLoadAttempt((attempt) => attempt + 1); }}>Reintentar</button></div>}
        {status === "ready" && (
          <>
            <div className="records-toolbar">
              <div className="search-field">
                <Search size={16} aria-hidden="true" />
                <input aria-label="Buscar actividades de voluntariado" placeholder="Buscar por actividad o referencia…" value={query} onChange={(event) => setQuery(event.target.value)} />
              </div>
              <label className="record-module-filter">
                <span>Mes de la actividad</span>
                <select className="form-control" value={month} onChange={(event) => setMonth(event.target.value)}>
                  <option value="">Todos los meses</option>
                  {months.map((value) => <option key={value} value={value}>{monthFormat.format(new Date(`${value}-01T00:00:00Z`))}</option>)}
                </select>
              </label>
              <button type="button" className="button-secondary records-export" onClick={() => void download()} disabled={downloading || filtered.length === 0}>
                {downloading ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {downloading ? "Preparando Excel…" : "Descargar Excel"}
              </button>
            </div>
            {downloadError && <p className="form-error" role="alert">{downloadError}</p>}
            {filtered.length ? (
              <ul className="volunteering-list">
                {filtered.map((record) => (
                  <li key={record.id} className="volunteering-record">
                    <div className="volunteering-record-heading">
                      <span className="module-icon module-volunteering"><HandHeart size={16} aria-hidden="true" /></span>
                      <div>
                        <h3>{record.name}</h3>
                        <p><time dateTime={record.date}>{dateFormat.format(new Date(`${record.date}T00:00:00Z`))}</time> <span>· {record.reference}</span></p>
                      </div>
                      {(isAdmin || record.createdByUserId === userId) && (
                        <button type="button" className="button-secondary" aria-label={`Editar ${record.name}`} onClick={(event) => openForm(event.currentTarget, record)}>
                          <Pencil size={14} aria-hidden="true" /> Editar
                        </button>
                      )}
                    </div>
                    <dl className="volunteering-details">
                      <div><dt>Horas por participante</dt><dd>{quantities.format(record.hoursPerParticipant)} h</dd></div>
                      <div><dt>Participantes</dt><dd>{quantities.format(record.participants)}</dd></div>
                      <div><dt>Valor por hora</dt><dd>{money(record.hourlyRate, record.currency, true)}</dd></div>
                      <div><dt>Horas totales</dt><dd>{quantities.format(record.totalHours)} h</dd></div>
                      <div><dt>Equivalente monetario</dt><dd>{money(record.totalValue, record.currency)}</dd></div>
                      <div><dt>Personas impactadas</dt><dd>{quantities.format(record.peopleReached)}</dd></div>
                    </dl>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="volunteering-feedback">
                <p>{records.length ? "No hay actividades que coincidan con los filtros." : "Aún no hay actividades de voluntariado registradas."}</p>
                {records.length > 0 && <button type="button" className="button-secondary" onClick={() => { setQuery(""); setMonth(""); }}>Quitar filtros</button>}
              </div>
            )}
          </>
        )}
      </div>
      {selection !== undefined && <VolunteeringForm record={selection} onSaved={onSaved} onClose={() => setSelection(undefined)} restoreFocus={() => (trigger.current?.isConnected ? trigger.current : newButton.current)?.focus({ preventScroll: true })} />}
    </section>
  );
}

const numericFields = [
  { key: "hoursPerParticipant", label: "Horas por participante", min: 0.01, step: 0.01 },
  { key: "participants", label: "Número de participantes", min: 1, step: 1 },
  { key: "hourlyRate", label: "Valor por hora por participante", min: 0, step: 0.0001 },
  { key: "peopleReached", label: "Número de personas impactadas", min: 0, step: 1 },
] as const;

function VolunteeringForm({ record, onSaved, onClose, restoreFocus }: {
  record: VolunteeringRecord | null;
  onSaved: (record: VolunteeringRecord) => void;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const [draft, setDraft] = useState({
    name: record?.name ?? "", date: record?.date ?? "", currency: record?.currency ?? "VES",
    hoursPerParticipant: record?.hoursPerParticipant.toString() ?? "",
    participants: record?.participants.toString() ?? "",
    hourlyRate: record?.hourlyRate.toString() ?? "",
    peopleReached: record?.peopleReached.toString() ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const setValue = (key: keyof typeof draft, value: string) => {
    setError("");
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const readNumber = (value: string) => value === "" ? NaN : Number(value);
  const parsed = volunteeringSchema.safeParse({
    ...draft, hoursPerParticipant: readNumber(draft.hoursPerParticipant), participants: readNumber(draft.participants),
    hourlyRate: readNumber(draft.hourlyRate), peopleReached: readNumber(draft.peopleReached),
  });
  const totals = parsed.success ? volunteeringTotals(parsed.data) : null;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revisa los datos de la actividad.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await appFetch(record ? `${endpoint}/${encodeURIComponent(record.id)}` : endpoint, {
        method: record ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        const { message } = await response.json();
        setError(message ?? "No se pudo guardar la actividad.");
        return;
      }
      onSaved(await response.json() as VolunteeringRecord);
    } catch {
      setError("No se pudo guardar la actividad. Inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content className="capture-modal volunteering-modal" onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}>
            <div className="modal-header">
              <div>
                <span className="modal-kicker">IMPACTO SOCIAL POSITIVO</span>
                <Dialog.Title>{record ? "Editar actividad de voluntariado" : "Registrar actividad de voluntariado"}</Dialog.Title>
                <Dialog.Description>{record ? `Referencia: ${record.reference}` : "Klimatka asignará la referencia al guardar la actividad."}</Dialog.Description>
              </div>
              <Dialog.Close type="button" className="icon-button modal-close" aria-label="Cerrar" disabled={saving}><X size={17} /></Dialog.Close>
            </div>
            <form className="capture-form" onSubmit={submit}>
              <fieldset className="form-grid" disabled={saving}>
                <label className="field-wrap form-grid-span">
                  <span className="field-label">Nombre de la actividad</span>
                  <input className="form-control" required maxLength={volunteeringLimits.name} value={draft.name} onChange={(event) => setValue("name", event.target.value)} />
                </label>
                <label className="field-wrap">
                  <span className="field-label">Fecha de la actividad</span>
                  <input className="form-control" type="date" min="0001-01-01" max="9999-12-31" required value={draft.date} onChange={(event) => setValue("date", event.target.value)} />
                </label>
                <label className="field-wrap">
                  <span className="field-label">Moneda local</span>
                  <select className="form-control" value={draft.currency} onChange={(event) => setValue("currency", event.target.value)}>
                    {currencies.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </label>
                {numericFields.map(({ key, label, min, step }) => (
                  <label className="field-wrap" key={key}>
                    <span className="field-label">{label}</span>
                    <input className="form-control" type="number" min={min} max={volunteeringLimits[key]} step={step} required value={draft[key]} onChange={(event) => setValue(key, event.target.value)} />
                  </label>
                ))}
              </fieldset>
              <dl className="volunteering-totals" aria-live="polite">
                <div><dt>Horas totales aportadas</dt><dd>{totals ? `${quantities.format(totals.totalHours)} h` : "—"}</dd></div>
                <div><dt>Equivalente monetario total</dt><dd>{totals ? money(totals.totalValue, draft.currency) : "—"}</dd></div>
              </dl>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="form-submit-row">
                <Dialog.Close type="button" className="button-secondary" disabled={saving}>Cancelar</Dialog.Close>
                <button type="submit" className="button-primary" disabled={saving}>{saving ? "Guardando…" : record ? "Guardar cambios" : "Guardar actividad"}</button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
