import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  volunteeringReference,
  volunteeringSchema,
  volunteeringTotals,
  type VolunteeringActivity,
  type VolunteeringRecord,
} from "../../shared/volunteering.js";
import { sha256 } from "../supabase.js";

const table = "volunteering_activities";
const columns = "id,created_by,date,name,hours_per_participant,participants,hourly_rate,currency,people_reached";
const pageSize = 1000;
const activityId = z.uuid();
const notFound = "No se encontró la actividad de voluntariado.";
const forbidden = "No tienes permiso para editar esta actividad de voluntariado.";
const unavailable = "No se pudieron guardar los datos de voluntariado.";

type ActivityRow = {
  id: string;
  created_by: string;
  date: string;
  name: string;
  hours_per_participant: number;
  participants: number;
  hourly_rate: number;
  currency: string;
  people_reached: number;
};

function toActivity(row: ActivityRow): VolunteeringActivity {
  return {
    date: row.date,
    name: row.name,
    hoursPerParticipant: row.hours_per_participant,
    participants: row.participants,
    hourlyRate: row.hourly_rate,
    currency: row.currency,
    peopleReached: row.people_reached,
  };
}

function toRecord(row: ActivityRow): VolunteeringRecord {
  const activity = toActivity(row);
  return {
    ...activity,
    id: row.id,
    reference: volunteeringReference(row.id),
    createdByUserId: row.created_by,
    ...volunteeringTotals(activity),
  };
}

async function saveActivity(req: Request, res: Response, input: unknown, id?: string) {
  const parsed = volunteeringSchema.safeParse(input);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Actividad de voluntariado inválida." });
  }

  const secret = process.env.KLIMATKA_ENVIRONMENT_WRITE_SECRET;
  if (!secret) return res.status(503).json({ message: unavailable });

  const activity = parsed.data;
  const { data, error } = await req.supabaseClient!.rpc("klimatka_save_volunteering_activity", {
    p_secret_hash: sha256(secret),
    p_company_id: req.auth!.company!.id,
    p_date: activity.date,
    p_name: activity.name,
    p_hours_per_participant: activity.hoursPerParticipant,
    p_participants: activity.participants,
    p_hourly_rate: activity.hourlyRate,
    p_currency: activity.currency,
    p_people_reached: activity.peopleReached,
    ...(id === undefined ? {} : { p_id: id }),
  });
  if (error?.code === "P0002") return res.status(404).json({ message: notFound });
  if (error?.code === "42501") return res.status(403).json({ message: id === undefined ? "No tienes permiso para registrar actividades en esta empresa." : forbidden });
  if (error?.code === "23514" || error?.code.startsWith("22")) {
    return res.status(400).json({ message: "Actividad de voluntariado inválida." });
  }
  if (error || !data) return res.status(503).json({ message: unavailable });
  return res.status(id === undefined ? 201 : 200).json(toRecord(data as ActivityRow));
}

export const volunteeringRouter = Router();

volunteeringRouter.get("/", async (req, res) => {
  const client = req.supabaseClient!;
  const companyId = req.auth!.company!.id;
  try {
    const records: VolunteeringRecord[] = [];
    for (let from = 0; ; ) {
      const { data, error } = await client.from(table).select(columns)
        .eq("company_id", companyId)
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      for (const row of data) records.push(toRecord(row));
      if (data.length === 0) break;
      from += data.length;
    }
    res.json(records);
  } catch {
    res.status(503).json({ message: "No se pudieron cargar las actividades de voluntariado." });
  }
});

volunteeringRouter.post("/", async (req, res) => {
  try {
    await saveActivity(req, res, req.body);
  } catch {
    res.status(503).json({ message: unavailable });
  }
});

volunteeringRouter.patch("/:id", async (req, res) => {
  const id = activityId.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: "Identificador de actividad inválido." });

  try {
    const { data, error } = await req.supabaseClient!.from(table).select(columns)
      .eq("company_id", req.auth!.company!.id)
      .eq("id", id.data)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ message: notFound });
    if (req.auth!.role !== "admin" && req.auth!.id !== data.created_by) {
      return res.status(403).json({ message: forbidden });
    }
    const patch = req.body;
    if (!patch || typeof patch !== "object" || !Object.keys(volunteeringSchema.shape).some((key) => Object.prototype.hasOwnProperty.call(patch, key))) {
      return res.status(400).json({ message: "Indica al menos un campo de la actividad para editar." });
    }
    return await saveActivity(req, res, { ...toActivity(data), ...patch }, id.data);
  } catch {
    return res.status(503).json({ message: unavailable });
  }
});
