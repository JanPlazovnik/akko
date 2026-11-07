declare module 'bittorrent-peerid' {
    export default function parsePeerId(peerId: string | Buffer): {
        client: string;
        version?: string;
    };
}
