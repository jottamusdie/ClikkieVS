export type TransitionType = 'ATTACCA' | 'TIMER' | 'HOLD'

export type AudioRoutingMode = 'LIVE_SPLIT' | 'REHEARSAL_MIX'

export interface TempoMapItem {
  id: string
  startBar: number
  bpm: number
  beatsPerBar: number
}

export interface VoiceCue {
  id: string
  name: string
  audioBlob: Blob
  atBar: number
  offsetSeconds: number
}

export interface Section {
  id: string
  name: string
  startBar: number
  barCount: number
  endBar?: number
  highlightColor?: string
  voiceCueText?: string
  lyricsOrNotes?: string
  cueText?: string
  cueBlob?: Blob
}

export interface Track {
  id: string
  name: string
  artist?: string
  audioBlob: Blob
  durationSec?: number
  durationSeconds?: number
  key?: string
  bpm: number
  beatsPerBar: number
  timeSignature?: string
  tempoMap: TempoMapItem[]
  sections: Section[]
  voiceCues: VoiceCue[]
  createdAt: number
  updatedAt: number
}

export interface SetlistItem {
  id: string
  trackId: string
  order: number
  transition: TransitionType
  pauseDurationSec?: number
  timerSeconds?: number
  includeCountIn?: boolean
  transitionNote?: string
}

export interface Setlist {
  id: string
  name: string
  items: SetlistItem[]
  createdAt: number
  updatedAt: number
}
