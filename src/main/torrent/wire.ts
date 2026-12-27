import type { Torrent, Wire } from 'webtorrent';
import { createLogger } from '../logger';

const log = createLogger('torrent');

// Extension handlers throw on messages that break protocol, e.g. a metadata request from a peer
// that never advertised ut_metadata, and nothing between them and the socket catches it
export function guardWires(torrent: Torrent) {
    torrent.on('wire', (wire: Wire) => {
        const onExtended = wire._onExtended;
        wire._onExtended = (ext, buf) => {
            try {
                onExtended.call(wire, ext, buf);
            } catch (err) {
                log.debug('Ignoring bad extension message from peer:', err);
            }
        };
    });
}
