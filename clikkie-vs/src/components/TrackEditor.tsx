import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { audioEngine } from '../audio/AudioEngine'
import { trackRepository } from '../db/database'
import type { Section, Track } from '../types/band'

interface TrackEditorProps {
  tracks: Track[]
  initialTrack?: Track | null
  onSaved: (track: Track) => void
}

type EditableSection = Omit<Section, 'barCount'> & { endBar: number }

const sectionNames = ['Intro', 'Verso', 'Refrão', 'Ponte', 'Solo', 'Outro']
const timeSignatures = ['4/4', '3/4', '6/8']

function createSection(name = 'Intro'): EditableSection {
  return {
    id: crypto.randomUUID(),
    name,
    startBar: 1,
    endBar: 8,
    highlightColor: '#f5b942',
    voiceCueText: '',
    lyricsOrNotes: '',
  }
}

function toEditableSections(sections: Section[]): EditableSection[] {
  return sections.map((section) => ({
    ...section,
    endBar: section.endBar ?? section.startBar + section.barCount - 1,
    highlightColor: section.highlightColor ?? '#f5b942',
    voiceCueText: section.voiceCueText ?? section.cueText ?? '',
  }))
}

export function TrackEditor({ tracks, initialTrack, onSaved }: TrackEditorProps) {
  const [title, setTitle] = useState(initialTrack?.name ?? '')
  const [artist, setArtist] = useState(initialTrack?.artist ?? '')
  const [trackKey, setTrackKey] = useState(initialTrack?.key ?? '')
  const [bpm, setBpm] = useState(initialTrack?.bpm ?? 120)
  const [timeSignature, setTimeSignature] = useState(initialTrack?.timeSignature ?? '4/4')
  const [audioBlob, setAudioBlob] = useState<Blob | null>(initialTrack?.audioBlob ?? null)
  const [audioFileName, setAudioFileName] = useState('')
  const [durationSec, setDurationSec] = useState(
    initialTrack?.durationSec ?? initialTrack?.durationSeconds ?? 0,
  )
  const [sections, setSections] = useState<EditableSection[]>(
    toEditableSections(initialTrack?.sections ?? []),
  )
  const [isSaving, setIsSaving] = useState(false)
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => audioEngine.subscribe((state) => {
    const previewId = initialTrack?.id ?? 'editor-preview'
    setIsPreviewing(state.isPlaying && state.activeTrack?.id === previewId)
  }), [initialTrack?.id])

  async function handleAudioChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    if (!file) return

    setMessage('')
    try {
      const context = new AudioContext()
      try {
        const decoded = await context.decodeAudioData(await file.arrayBuffer())
        audioEngine.invalidateTrackBuffer(initialTrack?.id ?? 'editor-preview')
        setAudioBlob(file)
        setAudioFileName(file.name)
        setDurationSec(decoded.duration)
      } finally {
        await context.close()
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Não foi possível ler o áudio: ${error.message}` : 'Não foi possível ler o arquivo de áudio.')
    }
  }

  function updateSection(id: string, changes: Partial<EditableSection>): void {
    setSections((current) =>
      current.map((section) => (section.id === id ? { ...section, ...changes } : section)),
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!audioBlob) {
      setMessage('Adicione um arquivo de áudio antes de salvar.')
      return
    }
    if (sections.some((section) => section.startBar < 1 || section.endBar < section.startBar)) {
      setMessage('Confira os compassos das seções: o compasso final deve ser igual ou maior que o inicial.')
      return
    }

    setIsSaving(true)
    setMessage('')
    try {
      const [beatsPerBar, denominator] = timeSignature.split('/').map(Number)
      const savedSections: Section[] = sections.map((section) => ({
        ...section,
        barCount: section.endBar - section.startBar + 1,
        cueText: section.voiceCueText,
      }))
      const now = Date.now()
      const track: Track = {
        id: initialTrack?.id ?? crypto.randomUUID(),
        name: title.trim(),
        artist: artist.trim() || undefined,
        key: trackKey.trim() || undefined,
        audioBlob,
        durationSec,
        durationSeconds: durationSec,
        bpm,
        beatsPerBar,
        timeSignature: `${beatsPerBar}/${denominator}`,
        tempoMap: initialTrack?.tempoMap ?? [],
        sections: savedSections,
        voiceCues: initialTrack?.voiceCues ?? [],
        createdAt: initialTrack?.createdAt ?? now,
        updatedAt: now,
      }
      await trackRepository.put(track)
      onSaved(track)
      setMessage('Música salva no repertório.')
    } catch (error) {
      setMessage(error instanceof Error ? `Erro ao salvar: ${error.message}` : 'Erro ao salvar a música.')
    } finally {
      setIsSaving(false)
    }
  }

  async function togglePreview(): Promise<void> {
    if (isPreviewing) {
      await audioEngine.stop()
      setIsPreviewing(false)
      return
    }
    if (!audioBlob) {
      setMessage('Adicione um arquivo de áudio para testar.')
      return
    }

    const previewSections: Section[] = sections.map((section) => ({
      ...section,
      barCount: section.endBar - section.startBar + 1,
      cueText: section.voiceCueText,
    }))
    const previewTrack: Track = {
      id: initialTrack?.id ?? 'editor-preview',
      name: title || 'Prévia',
      audioBlob,
      durationSec,
      bpm,
      beatsPerBar: Number(timeSignature.split('/')[0]),
      timeSignature,
      tempoMap: [],
      sections: previewSections,
      voiceCues: [],
      createdAt: initialTrack?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    }
    try {
      await audioEngine.play(previewTrack)
      setIsPreviewing(true)
    } catch (error) {
      setMessage(error instanceof Error ? `Erro na prévia: ${error.message}` : 'Não foi possível iniciar a prévia.')
    }
  }

  return (
    <form className="editor-panel" onSubmit={(event) => void handleSubmit(event)}>
      <div className="panel-heading">
        <div>
          <p className="eyebrow">REPERTÓRIO</p>
          <h2>{initialTrack ? 'Editar música' : 'Nova música'}</h2>
        </div>
        {tracks.length > 0 && !initialTrack && (
          <span className="subtle-text">{tracks.length} {tracks.length === 1 ? 'música salva' : 'músicas salvas'}</span>
        )}
      </div>

      <div className="form-grid">
        <label className="field field-wide">
          <span>Título</span>
          <input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Nome da música" />
        </label>
        <label className="field">
          <span>Artista</span>
          <input value={artist} onChange={(event) => setArtist(event.target.value)} placeholder="Artista ou banda" />
        </label>
        <label className="field">
          <span>Tom</span>
          <input value={trackKey} onChange={(event) => setTrackKey(event.target.value)} placeholder="Ex.: Am" />
        </label>
        <label className="field">
          <span>BPM base</span>
          <input required min="20" max="300" type="number" value={bpm} onChange={(event) => setBpm(Number(event.target.value))} />
        </label>
        <label className="field">
          <span>Fórmula de compasso</span>
          <select value={timeSignature} onChange={(event) => setTimeSignature(event.target.value)}>
            {timeSignatures.map((signature) => <option key={signature}>{signature}</option>)}
          </select>
        </label>
      </div>

      <div className="audio-upload">
        <label className="file-picker">
          <input type="file" accept="audio/*" onChange={(event) => void handleAudioChange(event)} />
          <span>{audioFileName || (audioBlob ? 'Áudio atual carregado' : 'Selecionar áudio local')}</span>
          <small>{durationSec > 0 ? `${Math.floor(durationSec / 60)}:${String(Math.floor(durationSec % 60)).padStart(2, '0')}` : 'MP3, WAV, OGG e formatos compatíveis'}</small>
        </label>
        <button className="button button-secondary" type="button" onClick={() => void togglePreview()}>
          {isPreviewing ? 'Parar prévia' : 'Testar áudio + metrônomo'}
        </button>
      </div>

      <div className="section-heading">
        <div>
          <p className="eyebrow">ESTRUTURA</p>
          <h3>Seções da música</h3>
        </div>
        <button className="button button-secondary" type="button" onClick={() => setSections((current) => [...current, createSection()])}>+ Adicionar seção</button>
      </div>

      {sections.length === 0 && <p className="empty-inline">Adicione seções para mapear a estrutura e as guias.</p>}
      <div className="sections-list">
        {sections.map((section) => (
          <fieldset className="section-card" key={section.id} style={{ borderLeftColor: section.highlightColor }}>
            <div className="section-card-top">
              <label className="field">
                <span>Bloco</span>
                <select value={section.name} onChange={(event) => updateSection(section.id, { name: event.target.value })}>
                  {[...new Set([...sectionNames, section.name])].map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Compasso inicial</span>
                <input min="1" type="number" value={section.startBar} onChange={(event) => updateSection(section.id, { startBar: Number(event.target.value) })} />
              </label>
              <label className="field">
                <span>Compasso final</span>
                <input min={section.startBar} type="number" value={section.endBar} onChange={(event) => updateSection(section.id, { endBar: Number(event.target.value) })} />
              </label>
              <label className="field color-field">
                <span>Cor</span>
                <input aria-label="Cor de destaque da seção" type="color" value={section.highlightColor} onChange={(event) => updateSection(section.id, { highlightColor: event.target.value })} />
              </label>
              <button className="icon-button danger-text" type="button" aria-label={`Remover ${section.name}`} onClick={() => setSections((current) => current.filter((item) => item.id !== section.id))}>Remover</button>
            </div>
            <label className="field">
              <span>Texto da guia de voz</span>
              <input value={section.voiceCueText ?? ''} onChange={(event) => updateSection(section.id, { voiceCueText: event.target.value })} placeholder="Ex.: Refrão, 2, 3, 4" />
            </label>
            <label className="field">
              <span>Letra / notas</span>
              <textarea rows={2} value={section.lyricsOrNotes ?? ''} onChange={(event) => updateSection(section.id, { lyricsOrNotes: event.target.value })} placeholder="Anotações para esta seção" />
            </label>
          </fieldset>
        ))}
      </div>

      <div className="form-footer">
        <p className="form-message" role="status">{message}</p>
        <button className="button button-primary" disabled={isSaving} type="submit">{isSaving ? 'Salvando...' : 'Salvar música'}</button>
      </div>
    </form>
  )
}
