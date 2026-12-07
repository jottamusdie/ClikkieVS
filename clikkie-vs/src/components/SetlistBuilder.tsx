import { useEffect, useMemo, useState } from 'react'
import { audioEngine, type AudioEngineState } from '../audio/AudioEngine'
import { setlistRepository } from '../db/database'
import type { Setlist, SetlistItem, Track, TransitionType } from '../types/band'
import { barToSeconds, formatDuration } from '../utils/timeUtils'

interface SetlistBuilderProps {
  tracks: Track[]
}

function createSetlist(): Setlist {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    name: 'Nova setlist',
    items: [],
    createdAt: now,
    updatedAt: now,
  }
}

function touchSetlist(setlist: Setlist): Setlist {
  return { ...setlist, updatedAt: Date.now() }
}

function trackDuration(track: Track): number {
  return track.durationSec ?? track.durationSeconds ?? 0
}

function countInDuration(track: Track): number {
  const barLength = barToSeconds(2, track) - barToSeconds(1, track)
  return barLength
}

export function SetlistBuilder({ tracks }: SetlistBuilderProps) {
  const [setlists, setSetlists] = useState<Setlist[]>([])
  const [activeSetlistId, setActiveSetlistId] = useState('')
  const [selectedTrackId, setSelectedTrackId] = useState('')
  const [message, setMessage] = useState('')
  const [engineState, setEngineState] = useState<AudioEngineState>(() => audioEngine.getState())

  const activeSetlist = setlists.find((setlist) => setlist.id === activeSetlistId) ?? null
  const orderedItems = useMemo(
    () => [...(activeSetlist?.items ?? [])].sort((a, b) => a.order - b.order),
    [activeSetlist],
  )

  useEffect(() => {
    let active = true
    void setlistRepository.getAll().then((items) => {
      if (!active) return
      setSetlists(items)
      setActiveSetlistId(items[0]?.id ?? '')
    }).catch((error: unknown) => {
      setMessage(error instanceof Error ? `Erro ao carregar setlists: ${error.message}` : 'Erro ao carregar setlists.')
    })
    return () => { active = false }
  }, [])

  useEffect(() => audioEngine.subscribe(setEngineState), [])

  async function persist(setlist: Setlist): Promise<void> {
    const updated = touchSetlist(setlist)
    try {
      await setlistRepository.put(updated)
      setSetlists((current) => {
        const found = current.some((item) => item.id === updated.id)
        return found
          ? current.map((item) => item.id === updated.id ? updated : item)
          : [updated, ...current]
      })
      setMessage('Setlist salva.')
    } catch (error) {
      setMessage(error instanceof Error ? `Erro ao salvar setlist: ${error.message}` : 'Erro ao salvar a setlist.')
    }
  }

  function reorder(items: SetlistItem[], from: number, to: number): SetlistItem[] {
    const next = [...items]
    const [item] = next.splice(from, 1)
    if (item) next.splice(to, 0, item)
    return next.map((entry, order) => ({ ...entry, order }))
  }

  async function updateItems(items: SetlistItem[]): Promise<void> {
    if (activeSetlist) await persist({ ...activeSetlist, items })
  }

  async function addSetlist(): Promise<void> {
    const setlist = createSetlist()
    await persist(setlist)
    setActiveSetlistId(setlist.id)
  }

  async function addTrack(): Promise<void> {
    if (!activeSetlist || !selectedTrackId) return
    const newItem: SetlistItem = {
      id: crypto.randomUUID(),
      trackId: selectedTrackId,
      order: orderedItems.length,
      transition: 'HOLD',
      pauseDurationSec: 15,
      includeCountIn: true,
    }
    await updateItems([...orderedItems, newItem])
    setSelectedTrackId('')
  }

  function updateItem(itemId: string, changes: Partial<SetlistItem>): void {
    void updateItems(orderedItems.map((item) => item.id === itemId ? { ...item, ...changes } : item))
  }

  async function removeSetlist(): Promise<void> {
    if (!activeSetlist) return
    try {
      await setlistRepository.delete(activeSetlist.id)
      const remaining = setlists.filter((item) => item.id !== activeSetlist.id)
      setSetlists(remaining)
      setActiveSetlistId(remaining[0]?.id ?? '')
      setMessage('Setlist removida.')
    } catch (error) {
      setMessage(error instanceof Error ? `Erro ao remover setlist: ${error.message}` : 'Erro ao remover a setlist.')
    }
  }

  const totalSeconds = orderedItems.reduce((total, item, index) => {
    const track = tracks.find((candidate) => candidate.id === item.trackId)
    if (!track) return total
    const transitionSeconds = index < orderedItems.length - 1 && item.transition === 'TIMER'
      ? item.pauseDurationSec ?? item.timerSeconds ?? 0
      : 0
    const countInSeconds = item.includeCountIn ? countInDuration(track) : 0
    return total + trackDuration(track) + transitionSeconds + countInSeconds
  }, 0)

  return (
    <section className="builder-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ORDEM DO SHOW</p>
          <h2>Construtor de setlists</h2>
        </div>
        <button className="button button-primary" type="button" onClick={() => void addSetlist()}>+ Nova setlist</button>
      </div>

      <div className="setlist-toolbar">
        <label className="field">
          <span>Setlist salva</span>
          <select value={activeSetlistId} onChange={(event) => setActiveSetlistId(event.target.value)}>
            {setlists.length === 0 && <option value="">Nenhuma setlist</option>}
            {setlists.map((setlist) => <option key={setlist.id} value={setlist.id}>{setlist.name}</option>)}
          </select>
        </label>
        {activeSetlist && <label className="field setlist-name">
          <span>Nome</span>
          <input key={activeSetlist.id} defaultValue={activeSetlist.name} onBlur={(event) => {
            const name = event.target.value.trim()
            if (name && name !== activeSetlist.name) void persist({ ...activeSetlist, name })
          }} />
        </label>}
        {activeSetlist && <button className="button button-danger" type="button" onClick={() => void removeSetlist()}>Excluir</button>}
      </div>

      {activeSetlist && (
        <>
          <div className="add-track-row">
            <label className="field">
              <span>Adicionar música do repertório</span>
              <select value={selectedTrackId} onChange={(event) => setSelectedTrackId(event.target.value)}>
                <option value="">Selecione uma música</option>
                {tracks.map((track) => <option key={track.id} value={track.id}>{track.name}{track.artist ? ` — ${track.artist}` : ''}</option>)}
              </select>
            </label>
            <button className="button button-secondary" disabled={!selectedTrackId} type="button" onClick={() => void addTrack()}>Adicionar à fila</button>
          </div>

          <div className="setlist-summary">
            <span>{orderedItems.length} {orderedItems.length === 1 ? 'música' : 'músicas'}</span>
            <strong>Duração estimada <span>{formatDuration(totalSeconds)}</span></strong>
            <div className="playback-actions">
              {!engineState.isPlaying && !engineState.pendingTrack && <button className="button button-primary" disabled={orderedItems.length === 0} type="button" onClick={() => {
                void audioEngine.playSetlist(activeSetlist, tracks).then(() => setMessage('Setlist iniciada.')).catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Não foi possível iniciar a setlist.'))
              }}>Iniciar show</button>}
              {engineState.isPlaying && <button className="button button-danger" type="button" onClick={() => void audioEngine.stop()}>Parar</button>}
              {engineState.pendingTrack && <button className="button button-primary" type="button" onClick={() => {
                void audioEngine.startNextQueuedTrack().then((started) => setMessage(started ? 'Próxima música iniciada.' : 'Não há próxima música aguardando.'))
              }}>Avançar para {engineState.pendingTrack.name}</button>}
            </div>
          </div>

          {orderedItems.length === 0 ? (
            <div className="empty-state compact"><strong>Fila vazia</strong><span>Adicione músicas do repertório para montar o show.</span></div>
          ) : (
            <ol className="setlist-items">
              {orderedItems.map((item, index) => {
                const track = tracks.find((candidate) => candidate.id === item.trackId)
                if (!track) return (
                  <li className="setlist-item missing-item" key={item.id}>
                    <span>Esta música não está mais no repertório.</span>
                    <button className="button button-danger" type="button" onClick={() => void updateItems(orderedItems.filter((entry) => entry.id !== item.id))}>Remover</button>
                  </li>
                )
                return (
                  <li className="setlist-item" key={item.id}>
                    <div className="queue-number">{String(index + 1).padStart(2, '0')}</div>
                    <div className="setlist-track">
                      <strong>{track.name}</strong>
                      <span>{track.artist || 'Artista não informado'} · {formatDuration(trackDuration(track))}</span>
                    </div>
                    <div className="transition-fields">
                      <label className="field">
                        <span>Transição</span>
                        <select value={item.transition} onChange={(event) => updateItem(item.id, { transition: event.target.value as TransitionType })}>
                          <option value="ATTACCA">ATTACCA · direto</option>
                          <option value="TIMER">TIMER · pausa</option>
                          <option value="HOLD">HOLD · manual</option>
                        </select>
                      </label>
                      {item.transition === 'TIMER' && <label className="field small-field">
                        <span>Pausa (s)</span>
                        <input min="0" type="number" value={item.pauseDurationSec ?? item.timerSeconds ?? 15} onChange={(event) => updateItem(item.id, { pauseDurationSec: Number(event.target.value) })} />
                      </label>}
                      <label className="checkbox-field">
                        <input type="checkbox" checked={item.includeCountIn ?? false} onChange={(event) => updateItem(item.id, { includeCountIn: event.target.checked })} />
                        Count-in
                      </label>
                    </div>
                    <label className="field note-field">
                      <span>Nota</span>
                      <input value={item.transitionNote ?? ''} onChange={(event) => updateItem(item.id, { transitionNote: event.target.value })} placeholder="Nota da transição" />
                    </label>
                    <div className="queue-actions">
                      <button className="icon-button" disabled={index === 0} type="button" aria-label="Mover para cima" onClick={() => void updateItems(reorder(orderedItems, index, index - 1))}>↑</button>
                      <button className="icon-button" disabled={index === orderedItems.length - 1} type="button" aria-label="Mover para baixo" onClick={() => void updateItems(reorder(orderedItems, index, index + 1))}>↓</button>
                      <button className="icon-button danger-text" type="button" aria-label={`Remover ${track.name}`} onClick={() => void updateItems(orderedItems.filter((entry) => entry.id !== item.id).map((entry, order) => ({ ...entry, order })))}>×</button>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </>
      )}
      {!activeSetlist && <div className="empty-state"><strong>Comece uma setlist</strong><span>Crie uma fila de músicas e configure as transições do show.</span></div>}
      <p className="form-message" role="status">{message}</p>
      {engineState.error && <p className="form-message error-message" role="alert">Motor de áudio: {engineState.error}</p>}
    </section>
  )
}
