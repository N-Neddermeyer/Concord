// Opções de validade e de limite de usos dos convites (as mesmas do Discord).
export const INVITE_AGES = [
  [1800, '30 minutos'],
  [3600, '1 hora'],
  [21600, '6 horas'],
  [43200, '12 horas'],
  [86400, '1 dia'],
  [604800, '7 dias'],
  [0, 'Nunca'],
];
export const DEFAULT_INVITE_AGE = 604800;

export const INVITE_USES = [
  [0, 'Sem limite'],
  [1, '1 uso'],
  [5, '5 usos'],
  [10, '10 usos'],
  [25, '25 usos'],
  [50, '50 usos'],
  [100, '100 usos'],
];

export const inviteAgeLabel = (seconds) => INVITE_AGES.find(([v]) => v === seconds)?.[1] ?? `${Math.round(seconds / 60)} minutos`;

// "6 dias", "3 horas", "12 minutos" até expirar; null se não expira.
export function timeLeft(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return null;
  const s = Math.max(0, (Date.parse(expiresAt) - nowMs) / 1000);
  if (s >= 86400) return plural(Math.floor(s / 86400), 'dia', 'dias');
  if (s >= 3600) return plural(Math.floor(s / 3600), 'hora', 'horas');
  return plural(Math.max(1, Math.ceil(s / 60)), 'minuto', 'minutos');
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
