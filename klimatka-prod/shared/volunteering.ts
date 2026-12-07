import { z } from "zod";

export const volunteeringLimits = {
  name: 160,
  hoursPerParticipant: 1000,
  participants: 1000000,
  hourlyRate: 1000000,
  peopleReached: 1000000000,
  totalValue: 1000000000000,
} as const;

export const volunteeringCurrencies = Intl.supportedValuesOf("currency");
const validCurrencies = new Set(volunteeringCurrencies);

const atMostDecimals = (digits: number) => (value: number) => Number(value.toFixed(digits)) === value;

const volunteeringFields = z.object({
  date: z.iso.date({ error: "Ingresa una fecha de actividad válida." }).refine((value) => !value.startsWith("0000"), "Ingresa una fecha de actividad válida."),
  name: z.string().trim().min(1, "Ingresa el nombre de la actividad.").max(volunteeringLimits.name, "El nombre puede tener hasta 160 caracteres."),
  hoursPerParticipant: z.number().positive().max(volunteeringLimits.hoursPerParticipant).refine(atMostDecimals(2), "Usa hasta dos decimales en las horas por participante."),
  participants: z.number().int().positive().max(volunteeringLimits.participants),
  hourlyRate: z.number().nonnegative().max(volunteeringLimits.hourlyRate).refine(atMostDecimals(4), "Usa hasta cuatro decimales en el valor por hora."),
  currency: z.string().refine((value) => validCurrencies.has(value), "Selecciona una moneda válida."),
  peopleReached: z.number().int().nonnegative().max(volunteeringLimits.peopleReached),
});

export type VolunteeringActivity = z.infer<typeof volunteeringFields>;

export const volunteeringSchema = volunteeringFields.refine((activity) => volunteeringTotals(activity).totalValue <= volunteeringLimits.totalValue, {
  message: "El equivalente monetario excede el máximo permitido.",
  path: ["hourlyRate"],
  when: ({ value }) => volunteeringFields.safeParse(value).success,
});

export type VolunteeringRecord = VolunteeringActivity & {
  id: string;
  reference: string;
  createdByUserId: string;
  totalHours: number;
  totalValue: number;
};

export function volunteeringReference(id: string) {
  return `VOL-${id.toUpperCase()}`;
}

export function volunteeringTotals(activity: VolunteeringActivity) {
  const hundredthsOfHour = BigInt(Math.round(activity.hoursPerParticipant * 100)) * BigInt(activity.participants);
  const rateInTenThousandths = BigInt(Math.round(activity.hourlyRate * 10000));
  const digits = new Intl.NumberFormat("es-VE", { style: "currency", currency: activity.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  // Round the exact decimal product once, to the currency's minor unit.
  const divisor = BigInt(10 ** (6 - digits));
  const minorUnits = (hundredthsOfHour * rateInTenThousandths + divisor / BigInt(2)) / divisor;
  return { totalHours: Number(hundredthsOfHour) / 100, totalValue: Number(minorUnits) / 10 ** digits };
}
