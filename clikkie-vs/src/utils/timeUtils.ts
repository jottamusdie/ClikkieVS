import type { TempoMapItem, Track } from '../types/band'

type TempoSettings = Pick<Track, 'bpm' | 'beatsPerBar'> & {
  tempoMap?: TempoMapItem[]
}

function tempoAtBar(settings: TempoSettings, bar: number): TempoMapItem | undefined {
  return settings.tempoMap
    ?.filter((item) => item.startBar <= bar)
    .sort((a, b) => b.startBar - a.startBar)[0]
}

function validateTempoSettings(settings: TempoSettings): void {
  if (!Number.isFinite(settings.bpm) || settings.bpm <= 0) {
    throw new RangeError('O BPM deve ser um número finito maior que zero.')
  }
  if (!Number.isFinite(settings.beatsPerBar) || settings.beatsPerBar <= 0) {
    throw new RangeError('A fórmula de compasso deve ter tempos por compasso maiores que zero.')
  }
  if (settings.tempoMap?.some((item) =>
    !Number.isFinite(item.startBar) || item.startBar < 1 ||
    !Number.isFinite(item.bpm) || item.bpm <= 0 ||
    !Number.isFinite(item.beatsPerBar) || item.beatsPerBar <= 0,
  )) {
    throw new RangeError('O mapa de tempo contém valores inválidos.')
  }
}

function secondsPerBar(settings: TempoSettings, bar: number): number {
  const tempo = tempoAtBar(settings, bar)
  return (60 / (tempo?.bpm ?? settings.bpm)) * (tempo?.beatsPerBar ?? settings.beatsPerBar)
}

export function barToSeconds(bar: number, settings: TempoSettings): number {
  validateTempoSettings(settings)
  if (!Number.isFinite(bar) || bar < 1) {
    throw new RangeError('O compasso deve ser um número finito maior ou igual a 1.')
  }

  let total = 0
  for (let currentBar = 1; currentBar < bar; currentBar += 1) {
    total += secondsPerBar(settings, currentBar)
  }
  return total + (bar % 1) * secondsPerBar(settings, Math.floor(bar))
}

export function secondsToBar(seconds: number, settings: TempoSettings): number {
  validateTempoSettings(settings)
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError('A duração deve ser um número finito não negativo.')
  }

  let elapsed = 0
  let bar = 1
  while (elapsed + secondsPerBar(settings, bar) <= seconds) {
    elapsed += secondsPerBar(settings, bar)
    bar += 1
  }
  return bar + (seconds - elapsed) / secondsPerBar(settings, bar)
}

export function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const minutes = Math.floor(safeSeconds / 60)
  const remainingSeconds = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}
