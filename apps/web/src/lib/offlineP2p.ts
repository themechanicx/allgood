'use client';

export interface OfflinePeerMessage {
  id: string;
  from: 'me' | 'peer';
  text: string;
  createdAt: string;
}

function encodeSignal(desc: RTCSessionDescriptionInit): string {
  const json = JSON.stringify({ type: desc.type, sdp: desc.sdp });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeSignal(code: string, expectedType: 'offer' | 'answer'): RTCSessionDescriptionInit {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 64_000) {
    throw new Error(`Invalid P2P ${expectedType} code`);
  }
  const pad = '='.repeat((4 - (trimmed.length % 4)) % 4);
  const b64 = (trimmed + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as { type?: unknown }).type !== expectedType ||
    typeof (parsed as { sdp?: unknown }).sdp !== 'string' ||
    !(parsed as { sdp: string }).sdp
  ) {
    throw new Error(`Invalid P2P ${expectedType} code`);
  }
  return {
    type: expectedType,
    sdp: (parsed as { sdp: string }).sdp,
  };
}

async function waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

export class OfflineP2pSession {
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel | null = null;
  private onMessage: (text: string) => void;
  private onState: (state: 'idle' | 'waiting' | 'connected' | 'closed') => void;

  constructor(opts: {
    onMessage: (text: string) => void;
    onState: (state: 'idle' | 'waiting' | 'connected' | 'closed') => void;
  }) {
    this.onMessage = opts.onMessage;
    this.onState = opts.onState;
    // Zero STUN/TURN servers: connects strictly across same local Wi-Fi / Hotspot LAN!
    this.pc = new RTCPeerConnection({ iceServers: [] });
    this.pc.ondatachannel = (ev) => this.wireChannel(ev.channel);
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'connected') this.onState('connected');
      else if (this.pc.connectionState === 'closed' || this.pc.connectionState === 'failed') {
        this.onState('closed');
      }
    };
  }

  private wireChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => this.onState('connected');
    dc.onclose = () => this.onState('closed');
    dc.onmessage = (ev) => {
      this.onMessage(String(ev.data));
    };
  }

  async createHostOffer(): Promise<string> {
    this.onState('waiting');
    const dc = this.pc.createDataChannel('relay-offline-p2p');
    this.wireChannel(dc);
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceComplete(this.pc);
    return encodeSignal(this.pc.localDescription ?? offer);
  }

  async acceptPeerOffer(offerCode: string): Promise<string> {
    this.onState('waiting');
    const offer = decodeSignal(offerCode, 'offer');
    await this.pc.setRemoteDescription(offer);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceComplete(this.pc);
    return encodeSignal(this.pc.localDescription ?? answer);
  }

  async finalizeHostWithAnswer(answerCode: string): Promise<void> {
    const answer = decodeSignal(answerCode, 'answer');
    await this.pc.setRemoteDescription(answer);
  }

  sendText(text: string): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(text);
    return true;
  }

  close(): void {
    try {
      this.dc?.close();
    } catch {
      // Ignore close error.
    }
    try {
      this.pc.close();
    } catch {
      // Ignore close error.
    }
    this.onState('closed');
  }
}
