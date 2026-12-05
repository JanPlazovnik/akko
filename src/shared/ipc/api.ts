import type {
    ExtensionManifest,
    ExtensionSearchResult,
    InstalledExtension,
    SearchMethod,
    SearchParams,
    TorrentResult,
    UpdateInfo,
} from '../../main/extensions/types';
import type { SubtitleEvent } from '../subtitles';
import type { AniZipResponse, EpisodeNumbers } from '../anizip/types';
import type { WatchSelection } from '../media/types';

export type SubtitleTrack = {
    id: string;
    lang: string;
    label: string;
    header: string;
};

export const LOG_LEVELS = ['error', 'warn', 'info', 'verbose', 'debug', 'silly'] as const;
export const TITLE_LANGUAGES = ['ANILIST', 'ROMAJI', 'ENGLISH', 'NATIVE'] as const;

export type AppSettings = {
    logLevel: (typeof LOG_LEVELS)[number];
    logToFile: boolean;
    subtitleLanguage: string;
    downloadPath: string | null;
    keepFiles: boolean;
    downloadLimit: number;
    uploadLimit: number;
    maxConnections: number;
    onboarded: boolean;
    titleLanguage: (typeof TITLE_LANGUAGES)[number];
    syncProgress: boolean;
    autoPickRelease: boolean;
    autoplayNext: boolean;
    showStreamStats: boolean;
    discordPresence: boolean;
    discordShowDetails: boolean;
    holidayEffects: boolean;
    holidayCursor: boolean;
    devTools: boolean;
};

export type PresenceState = {
    anilistId: number;
    title: string;
    cover: string | null;
    isAdult: boolean;
    episode: number;
    episodeCount: number | null;
    episodeTitle: string | null;
    status: 'loading' | 'playing' | 'paused';
    position: number;
    duration: number;
};

// From TMDB, for the home banner: an English title logo and a wide backdrop
export type ShowArt = { logo: string | null; backdrop: string | null };

export type AppInfo = {
    version: string;
    commit: string;
    platform: string;
    arch: string;
    os: string;
    electron: string;
    chrome: string;
    packaged: boolean;
};

export type WatchProgress = {
    anilistId: number;
    episode: number;
    position: number;
    duration: number;
    finished: boolean;
    selection: WatchSelection;
    updatedAt: number;
};

export type SettingsPaths = {
    defaultDownloadPath: string;
    logFile: string;
};

export type FolderCheck =
    | { writable: true; freeBytes: number; inMemory: boolean }
    | { writable: false; error: string };

export const HEALTHY_DHT_NODES = 8;

export type NetworkCheck = { trackersReached: number; trackersTotal: number; dhtNodes: number };

export type AnilistAccount = {
    id: number;
    name: string;
    avatar: string | null;
    scoreFormat: string;
    titleLanguage: string;
    expiresAt: number;
};

export type Accounts = {
    anilist: AnilistAccount | null;
};

export type CachedResult<T> = {
    data: T;
    age: number;
    fromCache: boolean;
};

export type AudioSupport = 'native' | 'decoded' | 'none';

export type AudioTrack = {
    lang: string;
    label: string;
    codec: string;
    channels: number;
    support: AudioSupport;
};

export type Chapter = { start: number; end: number; title: string };

export type SubtitleBatch = Record<string, SubtitleEvent[]>;

export type StreamStats = {
    downloadSpeed: number;
    uploadSpeed: number;
    peers: number;
    progress: number;
    downloaded: number;
    size: number;
};

// What a stream start is waiting on, before the video has a stream of its own
export type StreamConnecting = {
    phase: 'metadata' | 'header';
    peers: number;
    downloadSpeed: number;
};

export type PeerFlag = 'utp' | 'incoming' | 'encrypted' | 'seeder';

export type PeerDetails = {
    address: string;
    client: string;
    progress: number;
    downloadSpeed: number;
    uploadSpeed: number;
    downloaded: number;
    uploaded: number;
    flags: PeerFlag[];
};

export type TorrentFileDetails = {
    path: string;
    size: number;
    progress: number;
    selected: boolean;
    streams: number;
};

export type TrackerDetails = {
    url: string;
    seeders: number | null;
    leechers: number | null;
    lastAnnounce: number | null;
};

export type TorrentDetails = {
    infoHash: string;
    name: string;
    size: number;
    progress: number;
    downloaded: number;
    uploaded: number;
    downloadSpeed: number;
    uploadSpeed: number;
    pieceCount: number;
    pieceSize: number;
    startedAt: number;
    video: { path: string; size: number; progress: number; downloaded: number };
    protocols: {
        dht: boolean;
        lsd: boolean;
        pex: boolean;
        utp: boolean;
        portMapping: boolean;
        incoming: boolean;
        keepFiles: boolean;
    };
    files: TorrentFileDetails[];
    peers: PeerDetails[];
    trackers: TrackerDetails[];
};

// single: the torrent has one video. fallback: none matched the episode, so the largest was used.
export type FileMatch = 'single' | 'episode' | 'fallback';

export type StreamStartResult = {
    streamId: string;
    match: FileMatch;
    streamUrl: string;
    tracks: SubtitleTrack[];
    audioTracks: AudioTrack[];
};

export type RendererEventMap = {
    'stream:subtitles': [streamId: string, batch: SubtitleBatch];
    'stream:fonts': [streamId: string, fonts: Uint8Array[]];
    'stream:chapters': [streamId: string, chapters: Chapter[]];
    'stream:stats': [streamId: string, stats: StreamStats];
    'stream:connecting': [connecting: StreamConnecting];
    'accounts:changed': [accounts: Accounts];
    'anilist:outage': [outage: string | null];
};

export type RendererEventListener<K extends keyof RendererEventMap> = (
    ...args: RendererEventMap[K]
) => void;

export type AppApi = {
    startStream: (magnet: string, episode?: EpisodeNumbers) => Promise<StreamStartResult>;
    stopStream: (streamId: string | null) => Promise<void>;
    checkNetwork: () => Promise<NetworkCheck>;
    torrentDetails: () => Promise<TorrentDetails | null>;
    on: <K extends keyof RendererEventMap>(
        channel: K,
        listener: RendererEventListener<K>
    ) => () => void;
    metadata: {
        anilist: (
            query: string,
            variables: unknown,
            maxAge: number
        ) => Promise<CachedResult<unknown>>;
        anilistUser: (
            query: string,
            variables: unknown,
            maxAge: number
        ) => Promise<CachedResult<unknown>>;
        anilistMutate: (query: string, variables: unknown) => Promise<unknown>;
        anilistOutage: () => Promise<string | null>;
        anizipEpisodes: (
            anilistId: number,
            maxAge: number
        ) => Promise<CachedResult<AniZipResponse | null>>;
        art: (anilistId: number) => Promise<ShowArt>;
        skipTimes: (anilistId: number, episode: number, duration: number) => Promise<Chapter[]>;
        cacheCount: () => Promise<number>;
        clearCache: () => Promise<void>;
    };
    accounts: {
        get: () => Promise<Accounts>;
        loginAnilist: () => Promise<AnilistAccount>;
        logoutAnilist: () => Promise<void>;
    };
    settings: {
        get: () => Promise<AppSettings>;
        update: (patch: Partial<AppSettings>) => Promise<AppSettings>;
        paths: () => Promise<SettingsPaths>;
        chooseFolder: (current: string) => Promise<string | null>;
        checkFolder: (folder: string) => Promise<FolderCheck>;
        openDownloads: () => Promise<void>;
        openLogs: () => Promise<void>;
    };
    minimizeWindow: () => void;
    maximizeWindow: () => void;
    closeWindow: () => void;
    cursorPosition: () => Promise<{ x: number; y: number } | null>;
    appInfo: () => Promise<AppInfo>;
    progress: {
        all: () => Promise<WatchProgress[]>;
        save: (progress: WatchProgress) => void;
    };
    setPresence: (state: PresenceState | null) => void;
    extensions: {
        list: () => Promise<InstalledExtension[]>;
        fetchRepository: (url: string) => Promise<ExtensionManifest[]>;
        install: (manifest: ExtensionManifest) => Promise<void>;
        uninstall: (id: string) => Promise<void>;
        toggle: (id: string, enabled: boolean) => Promise<void>;
        checkUpdates: () => Promise<UpdateInfo[]>;
        test: (id: string) => Promise<boolean>;
        update: (id: string, newVersion: string, codeUrl: string) => Promise<void>;
        search: (
            id: string,
            method: SearchMethod,
            params: SearchParams
        ) => Promise<TorrentResult[]>;
        searchAll: (method: SearchMethod, params: SearchParams) => Promise<ExtensionSearchResult[]>;
    };
};
