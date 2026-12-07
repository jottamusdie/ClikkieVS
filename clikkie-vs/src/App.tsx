import { useEffect, useState } from 'react'
import { audioEngine } from './audio/AudioEngine'
import { SetlistBuilder } from './components/SetlistBuilder'
import { TrackEditor } from './components/TrackEditor'
import { trackRepository } from './db/database'
import type { AudioRoutingMode, Track } from './types/band'
import { formatDuration } from './utils/timeUtils'
import './App.css'

type AppTab = 'tracks' | 'setlists' | 'stage'

function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('tracks')
  const [tracks, setTracks] = useState<Track[]>([])
  const [editingTrackId, setEditingTrackId] = useState<string | null | undefined>(undefined)
  const [pendingDeleteTrackId, setPendingDeleteTrackId] = useState<string | null>(null)
  const [routingMode, setRoutingMode] = useState<AudioRoutingMode>('REHEARSAL_MIX')
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    void trackRepository.getAll().then((items) => {
      if (active) setTracks(items)
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar o repertório.')
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    audioEngine.setRoutingMode(routingMode)
  }, [routingMode])

  const editingTrack = editingTrackId ? tracks.find((track) => track.id === editingTrackId) ?? null : null

  function handleTrackSaved(track: Track): void {
    setTracks((current) => {
      const exists = current.some((item) => item.id === track.id)
      return exists
        ? current.map((item) => item.id === track.id ? track : item).sort((a, b) => a.name.localeCompare(b.name))
        : [...current, track].sort((a, b) => a.name.localeCompare(b.name))
    })
    setEditingTrackId(track.id)
  }

  async function deleteTrack(track: Track): Promise<void> {
    try {
      await trackRepository.delete(track.id)
      setTracks((current) => current.filter((item) => item.id !== track.id))
      if (editingTrackId === track.id) setEditingTrackId(undefined)
      setPendingDeleteTrackId(null)
    } catch (error) {
      setLoadError(error instanceof Error ? `Não foi possível excluir a música: ${error.message}` : 'Não foi possível excluir a música.')
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setActiveTab('tracks') }}>
          <span className="brand-mark">C</span>
          <span><strong>ClikkieVS</strong><small>STAGEPLAYBACK</small></span>
        </a>
        <nav className="main-nav" aria-label="Navegação principal">
          <button className={activeTab === 'tracks' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('tracks')} type="button">Repertório</button>
          <button className={activeTab === 'setlists' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('setlists')} type="button">Setlists</button>
          <button className={activeTab === 'stage' ? 'nav-tab active' : 'nav-tab'} onClick={() => setActiveTab('stage')} type="button">Palco</button>
        </nav>
        <label className="output-select">
          <span>SAÍDA</span>
          <select value={routingMode} onChange={(event) => setRoutingMode(event.currentTarget.value === 'LIVE_SPLIT' ? 'LIVE_SPLIT' : 'REHEARSAL_MIX')}>
            <option value="REHEARSAL_MIX">Ensaio · L+R</option>
            <option value="LIVE_SPLIT">Palco · Split L/R</option>
          </select>
        </label>
      </header>

      <div className="page-content">
        {loadError && <p className="form-message error-message" role="alert">{loadError}</p>}
        {activeTab === 'tracks' && (
          <section className="page-section">
            <div className="page-heading">
              <div><p className="eyebrow">BIBLIOTECA LOCAL · OFFLINE</p><h1>Repertório</h1><p>Gerencie suas faixas, andamento e estrutura musical.</p></div>
              <button className="button button-primary" type="button" onClick={() => setEditingTrackId(null)}>+ Nova música</button>
            </div>
            <div className="library-layout">
              <aside className="track-library">
                <div className="library-heading"><strong>Suas músicas</strong><span>{tracks.length}</span></div>
                {tracks.length === 0 ? (
                  <div className="empty-state"><strong>Seu repertório começa aqui</strong><span>Cadastre uma música e adicione o áudio local.</span></div>
                ) : (
                  <ul className="track-list">
                    {tracks.map((track) => (
                      <li className={editingTrackId === track.id ? 'track-row selected' : 'track-row'} key={track.id}>
                        <button className="track-select" type="button" onClick={() => setEditingTrackId(track.id)}>
                          <strong>{track.name}</strong>
                          <span>{track.artist || 'Artista não informado'}</span>
                          <small>{track.bpm} BPM · {formatDuration(track.durationSec ?? track.durationSeconds ?? 0)}</small>
                        </button>
                        {pendingDeleteTrackId === track.id ? (
                          <div className="delete-confirm">
                            <button className="button button-danger" type="button" onClick={() => void deleteTrack(track)}>Confirmar</button>
                            <button className="icon-button" type="button" aria-label="Cancelar exclusão" onClick={() => setPendingDeleteTrackId(null)}>×</button>
                          </div>
                        ) : (
                          <button className="icon-button danger-text" type="button" aria-label={`Excluir ${track.name}`} onClick={() => setPendingDeleteTrackId(track.id)}>×</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </aside>
              <div className="editor-container">
                {editingTrackId !== undefined ? (
                  <TrackEditor
                    key={editingTrack?.id ?? 'new-track'}
                    tracks={tracks}
                    initialTrack={editingTrack}
                    onSaved={handleTrackSaved}
                  />
                ) : (
                  <div className="empty-state editor-empty"><strong>Selecione uma música para editar</strong><span>Ou crie uma nova faixa para montar seu repertório.</span><button className="button button-secondary" type="button" onClick={() => setEditingTrackId(null)}>Criar música</button></div>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'setlists' && (
          <section className="page-section">
            <div className="page-heading">
              <div><p className="eyebrow">REPERTÓRIO EM ORDEM</p><h1>Setlists</h1><p>Organize a sequência e configure como cada faixa se conecta.</p></div>
            </div>
            <SetlistBuilder tracks={tracks} />
          </section>
        )}

        {activeTab === 'stage' && (
          <section className="page-section">
            <div className="page-heading">
              <div><p className="eyebrow">MODO DE EXECUÇÃO</p><h1>Palco</h1><p>Controles de performance e visão de palco chegam na Fase 3.</p></div>
            </div>
            <div className="stage-placeholder">
              <span className="stage-indicator" />
              <div><strong>Stage View em preparação</strong><p>As setlists e o roteamento de áudio já podem ser configurados. Os controles visuais de palco serão implementados na próxima fase.</p></div>
              <button className="button button-secondary" type="button" onClick={() => setActiveTab('setlists')}>Abrir setlists</button>
            </div>
          </section>
        )}
      </div>
      <footer className="app-footer"><span>ClikkieVS · áudio e dados armazenados neste dispositivo</span><span>{tracks.length} faixas no repertório</span></footer>
    </main>
  )
}

export default App
