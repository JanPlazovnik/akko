import parsePeerId from 'bittorrent-peerid';
import type { Torrent, TorrentFile, TrackerUpdate, Wire } from 'webtorrent';
import type { PeerDetails, PeerFlag, TorrentDetails, TrackerDetails } from '../../shared/ipc/api';

export type TrackerLog = Map<string, TrackerDetails>;

// Announce replies carry each tracker's swarm counts, which webtorrent doesn't keep. Discovery
// starts right after the info hash is known, before any tracker has had time to reply.
export function watchTrackers(torrent: Torrent): TrackerLog {
    const log: TrackerLog = new Map();
    let attached = false;
    const attach = () => {
        const tracker = torrent.discovery?.tracker;
        if (attached || !tracker) return;
        attached = true;
        tracker.on('update', (update: TrackerUpdate) => {
            log.set(update.announce, {
                url: update.announce,
                seeders: update.complete,
                leechers: update.incomplete,
                lastAnnounce: Date.now(),
            });
        });
    };
    torrent.once('infoHash', () => setImmediate(attach));
    torrent.once('trackerAnnounce', attach);
    return log;
}

function clientName(peerId: string | undefined): string {
    if (!peerId) return '';
    try {
        const { client, version } = parsePeerId(peerId);
        if (client === 'unknown') return '';
        return version ? `${client} ${version}` : client;
    } catch {
        return '';
    }
}

function peerProgress(wire: Wire, pieces: number): number {
    if (wire.isSeeder) return 1;
    if (pieces === 0) return 0;
    let have = 0;
    for (let i = 0; i < pieces; i++) if (wire.peerPieces.get(i)) have++;
    return have / pieces;
}

function peerDetails(wire: Wire, pieces: number): PeerDetails {
    const flags: PeerFlag[] = [];
    if (wire.type.startsWith('utp')) flags.push('utp');
    if (wire.type.endsWith('Incoming')) flags.push('incoming');
    if (wire._cryptoHandshakeDone) flags.push('encrypted');
    if (wire.isSeeder) flags.push('seeder');
    const webSeed = wire.type === 'webSeed';
    const address = webSeed
        ? (wire.url ?? '')
        : `${wire.remoteAddress?.replace(/^::ffff:/, '')}:${wire.remotePort}`;
    return {
        address,
        client: webSeed ? 'Web seed' : clientName(wire.peerId),
        progress: peerProgress(wire, pieces),
        downloadSpeed: wire.downloadSpeed(),
        uploadSpeed: wire.uploadSpeed(),
        downloaded: wire.downloaded,
        uploaded: wire.uploaded,
        flags,
    };
}

export function describeTorrent(
    torrent: Torrent,
    video: TorrentFile,
    startedAt: number,
    trackers: TrackerLog,
    keepFiles: boolean
): TorrentDetails {
    const client = torrent.client;
    const pieces = torrent.pieces.length;
    return {
        infoHash: torrent.infoHash,
        name: torrent.name,
        size: torrent.length,
        progress: torrent.progress,
        downloaded: torrent.downloaded,
        uploaded: torrent.uploaded,
        downloadSpeed: torrent.downloadSpeed,
        uploadSpeed: torrent.uploadSpeed,
        pieceCount: pieces,
        pieceSize: torrent.pieceLength,
        startedAt,
        video: {
            path: video.path,
            size: video.length,
            progress: video.progress,
            downloaded: video.downloaded,
        },
        protocols: {
            dht: !torrent.private && !!client?.dht,
            lsd: !!torrent.discovery?.lsd,
            pex: !torrent.private,
            utp: !!client?.utp,
            portMapping: !!client?.natTraversal,
            incoming: torrent.wires.some((wire) => wire.type.endsWith('Incoming')),
            keepFiles,
        },
        files: torrent.files.map((file) => ({
            path: file.path,
            size: file.length,
            progress: file.progress,
            selected: file === video,
            streams: file._iterators.size,
        })),
        peers: torrent.wires
            .map((wire) => peerDetails(wire, pieces))
            .sort((a, b) => b.downloadSpeed - a.downloadSpeed || b.downloaded - a.downloaded),
        trackers: torrent.announce.map(
            (url) =>
                trackers.get(url.replace(/\/$/, '')) ?? {
                    url,
                    seeders: null,
                    leechers: null,
                    lastAnnounce: null,
                }
        ),
    };
}
