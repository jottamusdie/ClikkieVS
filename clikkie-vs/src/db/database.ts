import Dexie, { type EntityTable } from 'dexie'
import type { Section, Setlist, Track } from '../types/band'

export class ClikkieDatabase extends Dexie {
  tracks!: EntityTable<Track, 'id'>
  sections!: EntityTable<Section, 'id'>
  setlists!: EntityTable<Setlist, 'id'>

  constructor() {
    super('clikkie-vs')

    this.version(1).stores({
      tracks: 'id, name, updatedAt',
      sections: 'id, name, startBar',
      setlists: 'id, name, updatedAt',
    })

    this.tracks = this.table('tracks')
    this.sections = this.table('sections')
    this.setlists = this.table('setlists')
  }
}

export const database = new ClikkieDatabase()

export const trackRepository = {
  getAll: () => database.tracks.orderBy('name').toArray(),
  getById: (id: string) => database.tracks.get(id),
  put: (track: Track) =>
    database.transaction('rw', database.tracks, database.sections, async () => {
      const previousTrack = await database.tracks.get(track.id)
      const newSectionIds = new Set(track.sections.map((section) => section.id))
      const removedSectionIds = previousTrack?.sections
        .map((section) => section.id)
        .filter((id) => !newSectionIds.has(id)) ?? []
      await database.tracks.put(track)
      if (removedSectionIds.length > 0) await database.sections.bulkDelete(removedSectionIds)
      if (track.sections.length > 0) await database.sections.bulkPut(track.sections)
    }),
  delete: (id: string) =>
    database.transaction('rw', database.tracks, database.sections, async () => {
      const track = await database.tracks.get(id)
      if (track?.sections.length) {
        await database.sections.bulkDelete(track.sections.map((section) => section.id))
      }
      await database.tracks.delete(id)
    }),
}

export const sectionRepository = {
  getAll: () => database.sections.toArray(),
  getByTrackId: async (trackId: string) => {
    const track = await database.tracks.get(trackId)
    return track?.sections ?? []
  },
  put: (section: Section) => database.sections.put(section),
  delete: (id: string) => database.sections.delete(id),
}

export const setlistRepository = {
  getAll: () => database.setlists.orderBy('updatedAt').reverse().toArray(),
  getById: (id: string) => database.setlists.get(id),
  put: (setlist: Setlist) => database.setlists.put(setlist),
  delete: (id: string) => database.setlists.delete(id),
}
