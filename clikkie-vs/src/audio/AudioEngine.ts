import type { AudioRoutingMode, Setlist, SetlistItem, TempoMapItem, Track } from '../types/band'

interface SchedulerState {
  nextBeatTime: number
  beatIndex: number
  barIndex: number
  bpm: number
  beatsPerBar: number
}

interface QueuedTrack {
  track: Track
  item: SetlistItem
}

export interface AudioEngineState {
  isPlaying: boolean
  activeTrack: Track | null
  pendingTrack: Track | null
  error: string | null
}

export class AudioEngine {
  private context: AudioContext | null = null
  private clickGain: GainNode | null = null
  private cueGain: GainNode | null = null
  private vsGain: GainNode | null = null
  private clickPan: StereoPannerNode | null = null
  private cuePan: StereoPannerNode | null = null
  private vsPan: StereoPannerNode | null = null

  private vsSource: AudioBufferSourceNode | null = null
  private cueSources = new Set<AudioBufferSourceNode>()
  private clickSources = new Set<OscillatorNode>()
  private bufferCache = new Map<string, { updatedAt: number; buffer: AudioBuffer }>()

  private routingMode: AudioRoutingMode = 'REHEARSAL_MIX'
  private schedulerFrame = 0
  private schedulerState: SchedulerState | null = null
  private isPlaying = false
  private activeTrack: Track | null = null
  private playbackStartTime = 0
  private scheduledSectionCues = new Set<string>()
  private queue: QueuedTrack[] = []
  private queueIndex = -1
  private pendingQueueIndex: number | null = null
  private lastError: string | null = null
  private playbackGeneration = 0
  private listeners = new Set<(state: AudioEngineState) => void>()

  subscribe(listener: (state: AudioEngineState) => void): () => void {
    this.listeners.add(listener)
    listener(this.getState())
    return () => this.listeners.delete(listener)
  }

  private notifyState(): void {
    const state = this.getState()
    this.listeners.forEach((listener) => listener(state))
  }

  getState(): AudioEngineState {
    return {
      isPlaying: this.isPlaying,
      activeTrack: this.activeTrack,
      pendingTrack: this.getPendingTrack(),
      error: this.lastError,
    }
  }

  async ensureContext(): Promise<AudioContext> {
    if (!this.context) {
      const context = new AudioContext()
      this.context = context
      this.createGraph(context)
    }
    if (this.context.state === 'suspended') {
      await this.context.resume()
    }
    return this.context
  }

  private createGraph(context: AudioContext): void {
    this.clickGain = context.createGain()
    this.cueGain = context.createGain()
    this.vsGain = context.createGain()
    this.clickPan = context.createStereoPanner()
    this.cuePan = context.createStereoPanner()
    this.vsPan = context.createStereoPanner()

    this.clickGain.connect(this.clickPan)
    this.cueGain.connect(this.cuePan)
    this.vsGain.connect(this.vsPan)
    this.clickPan.connect(context.destination)
    this.cuePan.connect(context.destination)
    this.vsPan.connect(context.destination)

    this.setRoutingMode(this.routingMode)
  }

  setRoutingMode(mode: AudioRoutingMode): void {
    this.routingMode = mode
    if (!this.clickPan || !this.cuePan || !this.vsPan) return

    if (mode === 'LIVE_SPLIT') {
      this.clickPan.pan.value = -1
      this.cuePan.pan.value = -1
      this.vsPan.pan.value = 1
    } else {
      this.clickPan.pan.value = 0
      this.cuePan.pan.value = 0
      this.vsPan.pan.value = 0
    }
  }

  setClickGain(gain: number): void {
    this.clickGain?.gain.setValueAtTime(this.normalizeGain(gain), this.currentTime())
  }

  setCueGain(gain: number): void {
    this.cueGain?.gain.setValueAtTime(this.normalizeGain(gain), this.currentTime())
  }

  setVsGain(gain: number): void {
    this.vsGain?.gain.setValueAtTime(this.normalizeGain(gain), this.currentTime())
  }

  private normalizeGain(gain: number): number {
    return Math.min(1, Math.max(0, gain))
  }

  private currentTime(): number {
    return this.context?.currentTime ?? 0
  }

  async decodeTrack(track: Track): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(track.id)
    if (cached?.updatedAt === track.updatedAt) return cached.buffer

    const context = await this.ensureContext()
    const bytes = await track.audioBlob.arrayBuffer()
    const buffer = await context.decodeAudioData(bytes)
    this.bufferCache.set(track.id, { updatedAt: track.updatedAt, buffer })
    return buffer
  }

  invalidateTrackBuffer(trackId: string): void {
    this.bufferCache.delete(trackId)
  }

  async prefetchNext(track: Track | null): Promise<void> {
    if (track) await this.decodeTrack(track)
  }

  async playSetlist(setlist: Setlist, tracks: Track[]): Promise<void> {
    await this.ensureContext()
    await this.stop()
    const tracksById = new Map(tracks.map((track) => [track.id, track]))
    this.queue = [...setlist.items]
      .sort((a, b) => a.order - b.order)
      .flatMap((item) => {
        const track = tracksById.get(item.trackId)
        return track ? [{ track, item }] : []
      })
    this.queueIndex = -1
    this.pendingQueueIndex = null

    if (this.queue.length === 0) {
      throw new Error('A setlist não contém músicas disponíveis no repertório.')
    }

    await this.startQueuedTrack(0, this.context?.currentTime ?? 0, this.queue[0]?.item.includeCountIn ? 1 : 0)
  }

  async startNextQueuedTrack(): Promise<boolean> {
    const nextIndex = this.pendingQueueIndex
    if (nextIndex === null || nextIndex >= this.queue.length) return false
    const next = this.queue[nextIndex]
    if (!next) return false
    await this.startQueuedTrack(
      nextIndex,
      (this.context?.currentTime ?? 0) + 0.08,
      next.item.includeCountIn ? 1 : 0,
    )
    return true
  }

  getPendingTrack(): Track | null {
    return this.pendingQueueIndex === null ? null : this.queue[this.pendingQueueIndex]?.track ?? null
  }

  getLastError(): string | null {
    return this.lastError
  }

  private async startQueuedTrack(
    index: number,
    requestedStartTime: number,
    countInBars: number,
  ): Promise<void> {
    const entry = this.queue[index]
    if (!entry || !this.context || !this.vsGain) return

    const generation = this.playbackGeneration
    this.queueIndex = index
    this.pendingQueueIndex = null
    this.activeTrack = entry.track
    this.scheduledSectionCues.clear()
    const buffer = await this.decodeTrack(entry.track)
    if (generation !== this.playbackGeneration || !this.context || !this.vsGain) return

    const tempo = this.getTempoAtBar(entry.track, 1)
    const bpm = tempo?.bpm ?? entry.track.bpm
    const beatsPerBar = tempo?.beatsPerBar ?? entry.track.beatsPerBar
    const countInDuration = countInBars * beatsPerBar * (60 / bpm)
    const startTime = Math.max(requestedStartTime, this.context.currentTime + 0.02)
    const audioStartTime = startTime + countInDuration
    this.vsSource = this.context.createBufferSource()
    this.vsSource.buffer = buffer
    const source = this.vsSource
    source.connect(this.vsGain)
    source.onended = () => {
      if (this.vsSource !== source) return
      this.vsSource = null
      void this.handleQueuedTrackEnded().catch((error: unknown) => {
        this.lastError = error instanceof Error ? error.message : 'Falha ao avançar a setlist.'
        this.isPlaying = false
        this.activeTrack = null
        this.notifyState()
      })
    }
    source.start(audioStartTime)
    this.playbackStartTime = audioStartTime
    this.schedulerState = {
      nextBeatTime: audioStartTime,
      beatIndex: 0,
      barIndex: 0,
      bpm,
      beatsPerBar,
    }
    this.isPlaying = true
    if (countInBars > 0) this.scheduleCountIn(startTime, countInBars, bpm, beatsPerBar)
    if (this.schedulerFrame === 0) {
      this.schedulerFrame = requestAnimationFrame(() => this.schedulerTick())
    }
    this.notifyState()

    const next = this.queue[index + 1]
    if (next) {
      void this.prefetchNext(next.track).catch((error: unknown) => {
        this.lastError = error instanceof Error ? error.message : 'Falha ao pré-carregar a próxima faixa.'
        this.notifyState()
      })
    }
  }

  private async handleQueuedTrackEnded(): Promise<void> {
    if (!this.context || this.queueIndex < 0) {
      this.isPlaying = false
      this.activeTrack = null
      this.notifyState()
      return
    }

    const current = this.queue[this.queueIndex]
    const nextIndex = this.queueIndex + 1
    const next = this.queue[nextIndex]
    if (!current || !next) {
      this.isPlaying = false
      this.activeTrack = null
      this.schedulerState = null
      this.notifyState()
      return
    }

    if (current.item.transition === 'HOLD') {
      this.isPlaying = false
      this.activeTrack = null
      this.pendingQueueIndex = nextIndex
      this.notifyState()
      return
    }

    if (current.item.transition === 'TIMER') {
      const pauseSeconds = Math.max(0, current.item.pauseDurationSec ?? current.item.timerSeconds ?? 0)
      const nextTempo = this.getTempoAtBar(next.track, 1)
      const bpm = nextTempo?.bpm ?? next.track.bpm
      const beatsPerBar = nextTempo?.beatsPerBar ?? next.track.beatsPerBar
      const availableBeats = Math.min(4, Math.floor((pauseSeconds * bpm) / 60))
      const startTime = this.context.currentTime + pauseSeconds
      const countInStart = startTime - availableBeats * (60 / bpm)
      for (let beat = 0; beat < availableBeats; beat += 1) {
        this.scheduleClick(countInStart + beat * (60 / bpm), beat % beatsPerBar === 0)
      }
      await this.startQueuedTrack(nextIndex, startTime, 0)
      if (availableBeats === 0) {
        const state = this.schedulerState
        if (state) state.nextBeatTime = startTime
      }
      return
    }

    await this.startQueuedTrack(
      nextIndex,
      this.context.currentTime + 0.02,
      next.item.includeCountIn ? 1 : 0,
    )
  }

  private scheduleClick(time: number, accent: boolean): void {
    if (!this.context || !this.clickGain) return

    const oscillator = this.context.createOscillator()
    const envelope = this.context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(accent ? 1500 : 900, time)
    envelope.gain.setValueAtTime(accent ? 0.9 : 0.55, time)
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.045)
    oscillator.connect(envelope)
    envelope.connect(this.clickGain)
    oscillator.start(time)
    oscillator.stop(time + 0.05)
    this.clickSources.add(oscillator)
    oscillator.onended = () => this.clickSources.delete(oscillator)
  }

  private scheduleVoiceCue(buffer: AudioBuffer, time: number): void {
    if (!this.context || !this.cueGain) return

    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.cueGain)
    this.cueSources.add(source)
    source.onended = () => this.cueSources.delete(source)
    source.start(time)
  }

  async loadVoiceCueBlob(blob: Blob, time: number): Promise<void> {
    const context = await this.ensureContext()
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    this.scheduleVoiceCue(buffer, time)
  }

  async play(track: Track, countInBars = 0): Promise<void> {
    await this.ensureContext()
    await this.stop()
    const generation = this.playbackGeneration
    this.queue = []
    this.queueIndex = -1
    this.activeTrack = track

    const buffer = await this.decodeTrack(track)
    if (generation !== this.playbackGeneration) return
    if (!this.context || !this.vsGain) return

    const firstTempo = track.tempoMap
      .filter((item) => item.startBar <= 1)
      .sort((a, b) => b.startBar - a.startBar)[0]
    const bpm = firstTempo?.bpm ?? track.bpm
    const beatsPerBar = firstTempo?.beatsPerBar ?? track.beatsPerBar
    const countInDuration = countInBars * beatsPerBar * (60 / bpm)
    const startTime = this.context.currentTime + 0.08
    this.playbackStartTime = startTime + countInDuration
    this.vsSource = this.context.createBufferSource()
    const source = this.vsSource
    source.buffer = buffer
    source.connect(this.vsGain)
    source.onended = () => {
      if (this.vsSource !== source) return
      this.isPlaying = false
      this.activeTrack = null
      this.vsSource = null
      this.notifyState()
    }
    source.start(this.playbackStartTime)
    this.isPlaying = true

    this.schedulerState = {
      nextBeatTime: this.playbackStartTime,
      beatIndex: 0,
      barIndex: 0,
      bpm,
      beatsPerBar,
    }

    if (countInBars > 0) {
      this.scheduleCountIn(startTime, countInBars, bpm, beatsPerBar)
    }

    this.scheduledSectionCues.clear()
    this.schedulerFrame = requestAnimationFrame(() => this.schedulerTick())
    this.notifyState()
  }

  private scheduleCountIn(
    startTime: number,
    bars: number,
    bpm: number,
    beatsPerBar: number,
  ): void {
    const secondsPerBeat = 60 / bpm
    for (let beat = 0; beat < bars * beatsPerBar; beat += 1) {
      this.scheduleClick(startTime + beat * secondsPerBeat, beat % beatsPerBar === 0)
    }
  }

  private getTempoAtBar(track: Track, bar: number): TempoMapItem | null {
    const matches = track.tempoMap
      .filter((item) => item.startBar <= bar)
      .sort((a, b) => b.startBar - a.startBar)
    return matches[0] ?? null
  }

  private getBarTime(track: Track, bar: number, startTime: number): number {
    let time = startTime
    let currentBar = 1
    let tempo = this.getTempoAtBar(track, currentBar)
    let bpm = tempo?.bpm ?? track.bpm
    let beatsPerBar = tempo?.beatsPerBar ?? track.beatsPerBar

    while (currentBar < bar) {
      time += beatsPerBar * (60 / bpm)
      currentBar += 1
      tempo = this.getTempoAtBar(track, currentBar)
      bpm = tempo?.bpm ?? bpm
      beatsPerBar = tempo?.beatsPerBar ?? beatsPerBar
    }
    return time
  }

  private schedulerTick(): void {
    this.schedulerFrame = 0
    if (!this.isPlaying || !this.context || !this.activeTrack || !this.schedulerState) return

    const state = this.schedulerState
    const lookahead = 0.1
    const track = this.activeTrack

    while (state.nextBeatTime < this.context.currentTime + lookahead) {
      const tempo = this.getTempoAtBar(track, state.barIndex + 1)
      state.bpm = tempo?.bpm ?? track.bpm
      state.beatsPerBar = tempo?.beatsPerBar ?? track.beatsPerBar

      const beatInBar = state.beatIndex % state.beatsPerBar
      this.scheduleClick(state.nextBeatTime, beatInBar === 0)

      state.nextBeatTime += 60 / state.bpm
      state.beatIndex += 1
      if (beatInBar + 1 >= state.beatsPerBar) {
        state.beatIndex = 0
        state.barIndex += 1
      }
    }

    this.schedulePreCueSections(track)
    this.schedulerFrame = requestAnimationFrame(() => this.schedulerTick())
  }

  private schedulePreCueSections(track: Track): void {
    if (!this.context || !this.schedulerState) return

    for (const section of track.sections) {
      if (this.scheduledSectionCues.has(section.id)) continue
      const preCueBar = Math.max(1, section.startBar - 1)
      const cueTime = this.getBarTime(track, preCueBar, this.playbackStartTime)
      if (cueTime < this.context.currentTime + 0.1) {
        const cue = section.cueBlob ?? track.voiceCues.find((item) => item.atBar === preCueBar)?.audioBlob
        if (cue) void this.loadVoiceCueBlob(cue, cueTime)
        this.scheduledSectionCues.add(section.id)
      }
    }
  }

  async stop(): Promise<void> {
    this.playbackGeneration += 1
    cancelAnimationFrame(this.schedulerFrame)
    this.schedulerFrame = 0
    this.isPlaying = false

    if (this.vsSource) {
      try {
        this.vsSource.stop()
      } catch {
        // The source may already have finished.
      }
      this.vsSource.disconnect()
      this.vsSource = null
    }

    for (const source of this.cueSources) {
      try {
        source.stop()
      } catch {
        // The source may already have finished.
      }
      source.disconnect()
    }
    this.cueSources.clear()
    for (const source of this.clickSources) {
      try {
        source.stop()
      } catch {
        // The oscillator may already have finished.
      }
      source.disconnect()
    }
    this.clickSources.clear()
    this.schedulerState = null
    this.activeTrack = null
    this.queue = []
    this.queueIndex = -1
    this.pendingQueueIndex = null
    this.notifyState()
  }

  getPlayingState(): boolean {
    return this.isPlaying
  }

  getActiveTrack(): Track | null {
    return this.activeTrack
  }

  getRoutingMode(): AudioRoutingMode {
    return this.routingMode
  }
}

export const audioEngine = new AudioEngine()
