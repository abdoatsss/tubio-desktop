import type { AppLocale } from './types'

export interface LocaleStrings {
  search: string
  home: string
  subscriptions: string
  history: string
  playlists: string
  downloads: string
  music: string
  libraryGroup: string
  exploreGroup: string
  live: string
  gaming: string
  news: string
  sports: string
  settings: string
  play: string
  download: string
  continueWatching: string
  signInWithGoogle: string
  switchProfile: string
  songMode: string
  videoMode: string
  offlineNotice: string
}

const STRINGS: Record<AppLocale, LocaleStrings> = {
  en: {
    search: 'Search',
    home: 'Home',
    subscriptions: 'Subscriptions',
    history: 'History',
    playlists: 'Playlists',
    downloads: 'Downloads',
    music: 'Music',
    libraryGroup: 'Library',
    exploreGroup: 'Explore',
    live: 'Live',
    gaming: 'Gaming',
    news: 'News',
    sports: 'Sports',
    settings: 'Settings',
    play: 'Play',
    download: 'Download',
    continueWatching: 'Continue Watching',
    signInWithGoogle: 'Sign in with Google',
    switchProfile: 'Switch profile',
    songMode: 'Song',
    videoMode: 'Video',
    offlineNotice: 'You are offline — showing downloaded media.'
  },
  de: {
    search: 'Suche',
    home: 'Startseite',
    subscriptions: 'Abos',
    history: 'Verlauf',
    playlists: 'Playlists',
    downloads: 'Downloads',
    music: 'Musik',
    libraryGroup: 'Mediathek',
    exploreGroup: 'Entdecken',
    live: 'Live',
    gaming: 'Gaming',
    news: 'Nachrichten',
    sports: 'Sport',
    settings: 'Einstellungen',
    play: 'Abspielen',
    download: 'Herunterladen',
    continueWatching: 'Weiterschauen',
    signInWithGoogle: 'Mit Google anmelden',
    switchProfile: 'Profil wechseln',
    songMode: 'Titel',
    videoMode: 'Video',
    offlineNotice: 'Offline-Modus — gespeicherte Inhalte werden angezeigt.'
  }
}

export function getStrings(locale: AppLocale): LocaleStrings {
  return STRINGS[locale] ?? STRINGS.en
}
